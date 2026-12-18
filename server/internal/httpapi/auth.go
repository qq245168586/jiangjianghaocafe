package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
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
	user      commerce.User
	expiresAt time.Time
}

type sessions struct {
	mu     sync.Mutex
	active map[[sha256.Size]byte]grant
	// Local, ephemeral secrets only. No password database and no public registration.
	credentials map[string][sha256.Size]byte
}

func (c Credentials) Ready() bool {
	return strings.TrimSpace(c.AdminPassword) != "" && strings.TrimSpace(c.SalesPassword) != "" && strings.TrimSpace(c.BuyerCode) != ""
}

func newSessions(c Credentials) (*sessions, error) {
	if !c.Ready() {
		return nil, commerce.InvalidInput
	}
	return &sessions{
		active: make(map[[sha256.Size]byte]grant),
		credentials: map[string][sha256.Size]byte{
			commerce.AdminID: sha256.Sum256([]byte(c.AdminPassword)),
			commerce.SalesID: sha256.Sum256([]byte(c.SalesPassword)),
			commerce.BuyerID: sha256.Sum256([]byte(c.BuyerCode)),
		},
	}, nil
}

func (api *api) login(account, secret string, allowed audience) (session, error) {
	if strings.TrimSpace(account) == "" || strings.TrimSpace(secret) == "" {
		return session{}, commerce.InvalidInput
	}
	user, ok := api.service.User(account)
	expected := api.auth.credentials[account]
	actual := sha256.Sum256([]byte(secret))
	if subtle.ConstantTimeCompare(actual[:], expected[:]) != 1 || !ok || !allowed(user.Role) {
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
	api.auth.active[sha256.Sum256([]byte(token))] = grant{user: user, expiresAt: now.Add(sessionTTL)}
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
	if !ok || !time.Now().Before(g.expiresAt) {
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
	if !ok || !time.Now().Before(grant.expiresAt) {
		return revocation{}, commerce.Unauthorized
	}
	return revocation{ID: grant.user.ID, State: revoked, Version: initialVersion}, nil
}
