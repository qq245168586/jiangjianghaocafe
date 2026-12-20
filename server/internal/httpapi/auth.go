package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	jose "github.com/go-jose/go-jose/v4"
	"yuroast.local/server/internal/commerce"
)

const (
	sessionTTL  = 8 * time.Hour
	tokenSize   = 32
	maxSessions = 512
	bearer      = "Bearer "
)

type Credentials struct {
	AdminPassword string
	SalesPassword string
	BuyerCode     string
}

type staffLogin struct {
	Account  string `json:"account"`
	Password string `json:"password"`
}
type miniLogin struct {
	Code string `json:"code"`
}
type session struct {
	Token string        `json:"token"`
	User  commerce.User `json:"user"`
}

type sessions struct {
	service   *commerce.Service
	mu        sync.Mutex
	active    map[string]grant
	now       func() time.Time
	enc       jose.Encrypter
	key       []byte
	path      string
	passwords map[string]commerce.PasswordVerifier
	// Only high-entropy mini-program test codes use a fast token digest.
	credentials map[string][sha256.Size]byte
}

func (c Credentials) Ready() bool {
	return strings.TrimSpace(c.AdminPassword) != "" && strings.TrimSpace(c.SalesPassword) != "" && strings.TrimSpace(c.BuyerCode) != ""
}

func newSessions(c Credentials) (*sessions, error) {
	if !c.Ready() {
		return nil, commerce.InvalidInput
	}
	out := &sessions{
		active:    make(map[string]grant),
		passwords: make(map[string]commerce.PasswordVerifier),
		credentials: map[string][sha256.Size]byte{
			commerce.BuyerID: sha256.Sum256([]byte(c.BuyerCode)),
		},
	}
	for id, secret := range map[string]string{
		commerce.AdminID:        c.AdminPassword,
		commerce.SalesID:        c.SalesPassword,
		commerce.OrderManagerID: os.Getenv("CAFE_ORDER_PASSWORD"),
	} {
		if strings.TrimSpace(secret) == "" {
			continue
		}
		verifier, err := commerce.NewPasswordVerifier(secret)
		if err != nil {
			return nil, err
		}
		out.passwords[id] = verifier
	}
	return out, out.setup()
}

func (s *sessions) enableDevelopmentGuest(c Credentials) {
	if code := os.Getenv("CAFE_GUEST_CODE"); code != "" && code != c.BuyerCode {
		s.credentials[commerce.GuestID] = sha256.Sum256([]byte(code))
	}
}

func (api *api) login(r *http.Request, account, secret string, allowed audience) (any, error) {
	if strings.TrimSpace(account) == "" || strings.TrimSpace(secret) == "" {
		return session{}, commerce.InvalidInput
	}

	bootstrap := false
	if verifier, exists := api.auth.passwords[account]; exists {
		bootstrap = verifier.Matches(secret)
	} else if expected, exists := api.auth.credentials[account]; exists {
		actual := sha256.Sum256([]byte(secret))
		bootstrap = subtle.ConstantTimeCompare(actual[:], expected[:]) == 1
	}
	user, epoch, ok := api.service.LoginUser(account, secret, bootstrap)
	if !ok || !allowed(user.Role) {
		return session{}, commerce.Unauthorized
	}
	mode := r.Header.Get(sessionMode)
	if len(r.Header.Values(sessionMode)) > 1 || (mode != "" && ((user.Role == commerce.Buyer && mode != miniMode) || (user.Role != commerce.Buyer && mode != webMode && mode != nativeMode))) {
		return nil, commerce.InvalidInput
	}
	api.auth.mu.Lock()
	defer api.auth.mu.Unlock()
	for key, entry := range api.auth.active {
		if !api.auth.now().Before(entry.ExpiresAt) {
			delete(api.auth.active, key)
		}
	}
	if len(api.auth.active) >= maxSessions {
		return nil, commerce.InternalError
	}
	return api.auth.issue(grant{ID: rand.Text(), User: user, Epoch: epoch, Mode: mode, LoginID: recordActor(r, user, "")})
}

func (s *sessions) authenticate(r *http.Request, allowed audience) (commerce.User, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	g, ok := s.authorizeLocked(r.Header.Get(authorizationHeader), false)
	if !ok {
		return commerce.User{}, commerce.Unauthorized
	}
	recordActor(r, g.User, g.LoginID)
	if !allowed(g.User.Role) {
		return commerce.User{}, commerce.Forbidden
	}
	return g.User, nil
}

type revocation struct {
	Web     bool   `json:"-"`
	ID      string `json:"id"`
	State   string `json:"state"`
	Version int    `json:"version"`
}

// Authenticate and remove the exact grant under the same lock. No client can
// supply a different session identifier or target another device.
func (s *sessions) revoke(r *http.Request) (revocation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	g, ok := s.authorizeLocked(r.Header.Get(authorizationHeader), true)
	if !ok {
		return revocation{}, commerce.Unauthorized
	}
	delete(s.active, g.ID)
	if g.Mode != "" && s.persist() != nil {
		s.active[g.ID] = g
		return revocation{}, commerce.InternalError
	}
	recordActor(r, g.User, g.LoginID)
	if err := s.service.UnlinkSession(g.User, g.ID); err != nil {
		return revocation{}, err
	}
	cookie, err := r.Cookie(cookieName)
	clearWeb := g.Mode == webMode && err == nil && sha256.Sum256([]byte(cookie.Value)) == g.Refresh
	return revocation{ID: g.User.ID, State: "REVOKED", Version: 1, Web: clearWeb}, nil
}
