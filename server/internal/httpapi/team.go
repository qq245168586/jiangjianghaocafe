package httpapi

import (
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
	"net/url"
	"os"
	"strings"
	"yuroast.local/server/internal/commerce"
)

const (
	commonPrefix = version + "/common"
	devicePath   = version + "/app/devices/{id}"
	staffList    = staff + "/employees"
)

type preference struct {
	PushEnabled bool `json:"pushEnabled"`
}
type device struct {
	Platform string `json:"platform"`
	Token    string `json:"token"`
}
type challenge struct {
	Mobile  string `json:"mobile"`
	Purpose string `json:"purpose"`
}
type verify struct {
	ID   string `json:"challengeId"`
	Code string `json:"code"`
}
type passwordChange struct {
	Proof    string `json:"proof"`
	Password string `json:"newPassword"`
}

func (a *api) localURL(r *http.Request, path string) string {
	if base := os.Getenv("CAFE_MOCK_BASE"); !a.sameOrigin && base != "" {
		u, err := url.Parse(base)
		if err == nil && localHost(u.Hostname()) && (u.Scheme == "http" || u.Scheme == "https") && u.User == nil && u.Path == "" && u.RawQuery == "" && u.Fragment == "" {
			return base + path
		}
	}
	proto := "http://"
	if r.TLS != nil {
		proto = "https://"
	}
	return proto + r.Host + path
}
func (s *sessions) buyerID(secret string) string {
	if digest, ok := s.credentials[commerce.GuestID]; ok {
		actual := sha256.Sum256([]byte(secret))
		if subtle.ConstantTimeCompare(actual[:], digest[:]) == 1 {
			return commerce.GuestID
		}
	}
	return commerce.BuyerID
}
func (a *api) optionalActor(r *http.Request) (commerce.User, error) {
	h := r.Header.Get(authorizationHeader)
	if strings.TrimSpace(h) == "" || h == bearer {
		return commerce.User{}, nil
	}
	return a.auth.authenticate(h, func(commerce.Role) bool { return true })
}
func (a *api) registerTeam() {
	a.route(get+staffList, adminOnly, func(u commerce.User, _ *http.Request) (any, error) { return a.service.Employees(u) })
	a.route(post+staffList, adminOnly, withBody(func(u commerce.User, _ *http.Request, b commerce.StaffInvite) (any, error) {
		return a.service.InviteStaff(u, b)
	}))
	a.route(put+staffList+"/{id}/status", adminOnly, withBody(func(u commerce.User, r *http.Request, b commerce.StaffChange) (any, error) {
		return a.service.ChangeStaff(u, r.PathValue(resourceID), b)
	}))
	a.route(get+staff+"/profile", staffOnly, func(u commerce.User, _ *http.Request) (any, error) { return u, nil })
	a.route(put+staff+"/preferences", sellerOnly, withBody(func(u commerce.User, _ *http.Request, b preference) (any, error) {
		return a.service.Preference(u, b.PushEnabled)
	}))
	a.route(put+staff+messagesPath+"/{id}/read", sellerOnly, func(u commerce.User, r *http.Request) (any, error) {
		if r.ContentLength != 0 || len(r.TransferEncoding) > 0 {
			return nil, commerce.InvalidInput
		}
		return a.service.MarkRead(u, r.PathValue(resourceID))
	})
	a.route(get+staff+"/audit", adminOnly, func(u commerce.User, _ *http.Request) (any, error) { return a.service.Audit(u) })
	a.route(put+devicePath, sellerOnly, withBody(func(u commerce.User, r *http.Request, b device) (any, error) {
		return a.service.Device(u, r.Header.Get(authorizationHeader), r.PathValue(resourceID), b.Platform, b.Token, false)
	}))
	a.route(remove+devicePath, sellerOnly, func(u commerce.User, r *http.Request) (any, error) {
		return a.service.Device(u, r.Header.Get(authorizationHeader), r.PathValue(resourceID), "", "", true)
	})
	a.route(post+commonPrefix+"/challenges", nil, withBody(func(_ commerce.User, r *http.Request, b challenge) (any, error) {
		u, err := a.optionalActor(r)
		if err != nil {
			return nil, err
		}
		return a.service.Challenge(u, b.Mobile, b.Purpose)
	}))
	a.route(post+commonPrefix+"/verifications", nil, withBody(func(_ commerce.User, r *http.Request, b verify) (any, error) {
		u, err := a.optionalActor(r)
		if err != nil {
			return nil, err
		}
		return a.service.Verify(u, b.ID, b.Code)
	}))
	a.route(post+staff+"/password", nil, withCredential(a.credentials, resetPurpose, func(b passwordChange) (any, error) {
		return a.service.ResetPassword(b.Proof, b.Password)
	}))
}
