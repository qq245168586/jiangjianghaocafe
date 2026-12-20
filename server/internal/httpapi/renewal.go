package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	jose "github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
	"yuroast.local/server/internal/commerce"
)

const (
	sessionMode    = "X-Session-Mode"
	sessionLabel   = "X-Session-ID"
	refreshHeader  = "X-Refresh-Token"
	refreshPath    = commonPrefix + "/sessions/refresh"
	cookieName     = "__Secure-CafeRefresh"
	webMode        = "web"
	nativeMode     = "app"
	miniMode       = "mini"
	webLifetime    = 7 * 24 * time.Hour
	mobileLifetime = 30 * 24 * time.Hour
	accessLifetime = 15 * time.Minute
	issuer         = "cafe"
	accessAudience = "cafe-api"
	maxAccessBytes = 2048
)

type grant struct {
	ID        string
	User      commerce.User
	Epoch     int
	LoginID   string
	Mode      string
	Refresh   [sha256.Size]byte
	ExpiresAt time.Time
}

func (g grant) lifetime() time.Duration {
	switch g.Mode {
	case nativeMode, miniMode:
		return mobileLifetime
	case webMode:
		return webLifetime
	default:
		return sessionTTL
	}
}

type sessionResponse struct {
	User                      commerce.User `json:"user"`
	Access, Refresh, Mode, ID string        `json:"-"`
}

func setCookie(w http.ResponseWriter, val string, lifetime int) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: val, Path: commonPrefix + "/sessions", HttpOnly: true, Secure: true, SameSite: http.SameSiteStrictMode, MaxAge: lifetime})
}
func (out sessionResponse) writeHeaders(w http.ResponseWriter) {
	h := w.Header()
	h.Set(authorizationHeader, bearer+out.Access)
	h.Set(sessionLabel, out.ID)
	h.Set("Access-Control-Expose-Headers", authorizationHeader+","+sessionLabel+","+refreshHeader)
	if out.Mode == webMode {
		setCookie(w, out.Refresh, int(webLifetime.Seconds()))
	} else {
		h.Set(refreshHeader, out.Refresh)
	}
}
func (s *sessions) setup() error {
	s.now = time.Now
	s.key = make([]byte, 32)
	if _, err := rand.Read(s.key); err != nil {
		return err
	}
	e, err := jose.NewEncrypter(jose.A256GCM, jose.Recipient{Algorithm: jose.DIRECT, Key: s.key}, (&jose.EncrypterOptions{}).WithType("JWT"))
	if err != nil {
		return err
	}
	s.enc = e
	return nil
}

// Only renewable grants survive a restart. The file contains identifiers and
// digests, never credentials, bearer tokens or clear refresh tokens.
type savedGrant struct {
	ID, UserID, LoginID, Mode string
	Epoch                     int
	Refresh                   [sha256.Size]byte
	ExpiresAt                 time.Time
}

func (s *sessions) restore(service *commerce.Service) error {
	s.service = service
	path := os.Getenv("CAFE_STATE")
	if path == "" {
		return nil
	}
	s.path = path + ".sessions"
	data, err := os.ReadFile(s.path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	var records []savedGrant
	if err = json.Unmarshal(data, &records); err != nil {
		return err
	}
	for _, r := range records {
		user, ok := service.User(r.UserID)
		if !ok || !service.SessionValid(user, r.Epoch) || !s.now().Before(r.ExpiresAt) || r.Mode == "" {
			continue
		}
		s.active[r.ID] = grant{ID: r.ID, User: user, Epoch: r.Epoch, LoginID: r.LoginID, Mode: r.Mode, Refresh: r.Refresh, ExpiresAt: r.ExpiresAt}
	}
	return nil
}
func (s *sessions) persist() error {
	if s.path == "" {
		return nil
	}
	rows := make([]savedGrant, 0, len(s.active))
	for _, g := range s.active {
		if g.Mode != "" {
			rows = append(rows, savedGrant{g.ID, g.User.ID, g.LoginID, g.Mode, g.Epoch, g.Refresh, g.ExpiresAt})
		}
	}
	f, err := os.CreateTemp(filepath.Dir(s.path), ".sessions-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(rows)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), s.path)
}

func randomRefresh() string {
	raw := make([]byte, tokenSize)
	rand.Read(raw)
	return base64.RawURLEncoding.EncodeToString(raw)
}

// Called with the session lock held. A refresh rotates only this login's
// credential. Its stable, random ID also scopes the device's push binding.
func (s *sessions) issue(g grant) (any, error) {
	now := s.now()
	g.ExpiresAt = now.Add(g.lifetime())
	expiry := now.Add(accessLifetime)
	if g.Mode == "" {
		expiry = g.ExpiresAt
	}
	claims := jwt.Claims{Issuer: issuer, Subject: g.User.ID, ID: g.ID, Audience: jwt.Audience{accessAudience}, IssuedAt: jwt.NewNumericDate(now), Expiry: jwt.NewNumericDate(expiry)}
	token, err := jwt.Encrypted(s.enc).Claims(claims).Serialize()
	if err != nil {
		return nil, commerce.InternalError
	}
	if g.Mode == "" {
		s.active[g.ID] = g
		return session{Token: token, User: g.User}, nil
	}
	refresh := randomRefresh()
	g.Refresh = sha256.Sum256([]byte(refresh))
	old, existed := s.active[g.ID]
	s.active[g.ID] = g
	if s.persist() != nil {
		if existed {
			s.active[g.ID] = old
		} else {
			delete(s.active, g.ID)
		}
		return nil, commerce.InternalError
	}
	return sessionResponse{User: g.User, Access: token, Refresh: refresh, Mode: g.Mode, ID: g.ID}, nil
}

func (s *sessions) authorizeLocked(header string, revoke bool) (grant, bool) {
	raw, ok := strings.CutPrefix(header, bearer)
	if !ok || len(raw) > maxAccessBytes || strings.Count(raw, ".") != 4 {
		return grant{}, false
	}
	parsed, err := jwt.ParseEncrypted(raw, []jose.KeyAlgorithm{jose.DIRECT}, []jose.ContentEncryption{jose.A256GCM})
	if err != nil {
		return grant{}, false
	}
	var claims jwt.Claims
	if parsed.Claims(s.key, &claims) != nil || claims.Expiry == nil || claims.IssuedAt == nil || claims.ID == "" {
		return grant{}, false
	}
	g, ok := s.active[claims.ID]
	now := s.now()
	if !ok || !now.Before(g.ExpiresAt) || !s.service.SessionValid(g.User, g.Epoch) {
		return grant{}, false
	}
	// An expired access token can revoke its own still-live session only.
	if revoke {
		claims.Expiry = nil
	}
	if claims.ValidateWithLeeway(jwt.Expected{Issuer: issuer, Subject: g.User.ID, AnyAudience: jwt.Audience{accessAudience}, Time: now}, 0) != nil {
		return grant{}, false
	}
	return g, true
}
func (s *sessions) refresh(_ commerce.User, r *http.Request) (any, error) {
	if r.ContentLength != 0 || len(r.TransferEncoding) > 0 || len(r.Header.Values(authorizationHeader)) != 0 ||
		len(r.Header.Values(sessionMode)) > 1 || len(r.Header.Values(sessionLabel)) > 1 || len(r.Header.Values(refreshHeader)) > 1 {
		return nil, commerce.InvalidInput
	}
	mode := r.Header.Get(sessionMode)
	refresh := r.Header.Get(refreshHeader)
	switch mode {
	case webMode:
		cookies := r.CookiesNamed(cookieName)
		if refresh != "" || len(cookies) != 1 || r.Header.Get(originHeader) == "" {
			return nil, commerce.Unauthorized
		}
		refresh = cookies[0].Value
	case nativeMode, miniMode:
		if len(r.CookiesNamed(cookieName)) > 0 {
			return nil, commerce.Unauthorized
		}
	default:
		return nil, commerce.Unauthorized
	}
	if len(refresh) != base64.RawURLEncoding.EncodedLen(tokenSize) {
		return nil, commerce.Unauthorized
	}
	key := sha256.Sum256([]byte(refresh))
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, g := range s.active {
		if g.Mode != mode || key != g.Refresh {
			continue
		}
		if label := r.Header.Get(sessionLabel); (label != "" && g.ID != label) || !s.now().Before(g.ExpiresAt) || !s.service.SessionValid(g.User, g.Epoch) {
			return nil, commerce.Unauthorized
		}
		recordActor(r, g.User, g.LoginID)
		return s.issue(g)
	}
	return nil, commerce.Unauthorized
}
