package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"os"
	"strings"
	"sync"
	"time"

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

type grant struct {
	epoch     int
	user      commerce.User
	expiresAt time.Time
}

type sessions struct {
	service   *commerce.Service
	mu        sync.Mutex
	active    map[[sha256.Size]byte]grant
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
		active:    make(map[[sha256.Size]byte]grant),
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
	return out, nil
}

func (s *sessions) enableDevelopmentGuest(c Credentials) {
	if code := os.Getenv("CAFE_GUEST_CODE"); code != "" && code != c.BuyerCode {
		s.credentials[commerce.GuestID] = sha256.Sum256([]byte(code))
	}
}

func (api *api) login(account, secret string, allowed audience) (session, error) {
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
	var bytes [tokenSize]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return session{}, commerce.InternalError
	}
	token := base64.RawURLEncoding.EncodeToString(bytes[:])
	api.auth.mu.Lock()
	defer api.auth.mu.Unlock()
	now := time.Now()
	for key, entry := range api.auth.active {
		if !now.Before(entry.expiresAt) {
			delete(api.auth.active, key)
		}
	}
	if len(api.auth.active) >= maxSessions {
		return session{}, commerce.InternalError
	}
	api.auth.active[sha256.Sum256([]byte(token))] = grant{user: user, epoch: epoch, expiresAt: now.Add(sessionTTL)}
	return session{Token: token, User: user}, nil
}

func (s *sessions) authenticate(header string, allowed audience) (commerce.User, error) {
	token, found := strings.CutPrefix(header, bearer)
	if !found {
		return commerce.User{}, commerce.Unauthorized
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	key := sha256.Sum256([]byte(token))
	g, ok := s.active[key]
	if !ok || !time.Now().Before(g.expiresAt) || !s.service.SessionValid(g.user, g.epoch) {
		delete(s.active, key)
		return commerce.User{}, commerce.Unauthorized
	}
	if !allowed(g.user.Role) {
		return commerce.User{}, commerce.Forbidden
	}
	return g.user, nil
}

type revocation struct {
	ID      string `json:"id"`
	State   string `json:"state"`
	Version int    `json:"version"`
}

// Authenticate and remove the exact grant under the same lock. No client can
// supply a different session identifier or target another device.
func (s *sessions) revoke(header string) (revocation, error) {
	const revoked = "REVOKED"
	const initialVersion = 1
	token, ok := strings.CutPrefix(header, bearer)
	if !ok {
		return revocation{}, commerce.Unauthorized
	}
	digest := sha256.Sum256([]byte(token))
	s.mu.Lock()
	defer s.mu.Unlock()
	grant, ok := s.active[digest]
	delete(s.active, digest)
	if !ok || !time.Now().Before(grant.expiresAt) || !s.service.SessionValid(grant.user, grant.epoch) {
		return revocation{}, commerce.Unauthorized
	}
	if err := s.service.UnlinkSession(grant.user, header); err != nil {
		return revocation{}, err
	}
	return revocation{ID: grant.user.ID, State: revoked, Version: initialVersion}, nil
}
