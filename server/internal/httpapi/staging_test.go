package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"yuroast.local/server/internal/commerce"
)

func staticFixture(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"index.html", "assets/app-test.js", "assets/app-test.css", "assets/app-test.svg", "assets/app-test.js.map", "assets/.secret.js", "assets/code.go", "config.json"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(name), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink("app-test.js", filepath.Join(dir, "assets", "link.js")); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestStagingReadsOnlyWebBundle(t *testing.T) {
	dir := staticFixture(t)
	t.Setenv(platformPublicPath, "never-open-dev-callback-key")
	t.Setenv("CAFE_GUEST_CODE", temporarySecret())
	s, err := commerce.OpenDemo("")
	if err != nil {
		t.Fatal(err)
	}
	cfg := Credentials{temporarySecret(), temporarySecret(), temporarySecret()}
	h, err := NewStaging(s, cfg, "8000", dir)
	if err != nil {
		t.Fatal(err)
	}
	const base = "http://127.0.0.1:8000"
	check := func(method, host, path, origin, data string, code int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, host+path, strings.NewReader(data))
		r.Header.Set(contentType, jsonType)
		if origin != "" {
			r.Header.Set(originHeader, origin)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != code {
			t.Fatalf("%s %s from %s: got %d, want %d", method, path, origin, w.Code, code)
		}
		return w
	}
	for _, path := range []string{"/admin/", "/admin/index.html", "/admin/assets/app-test.js", "/admin/assets/app-test.css", "/admin/assets/app-test.svg"} {
		w := check(http.MethodGet, base, path, base, "", http.StatusOK)
		if !strings.Contains(w.Header().Get("Content-Security-Policy"), "img-src 'self' data: blob:") || w.Header().Get("X-Content-Type-Options") != "nosniff" || w.Body.Len() == 0 {
			t.Fatal("missing management content or policy")
		}
	}
	for _, path := range []string{"/.git/config", "/admin/config.json", "/admin/.git/config", "/admin/assets/", "/admin/assets/app-test.js.map", "/admin/assets/link.js", "/admin/assets/.secret.js", "/admin/assets/code.go", "/admin/assets/../index.html", "/admin/assets/%2e%2e/index.html", "/admin//index.html", "/docs", "/openapi.json", "/checks", "/_lab/otp", "/_lab/session/admin", "/api/v1/hooks/wechat/transactions", "/api/v1/hooks/wechat/refunds"} {
		check(http.MethodGet, base, path, "", "", http.StatusNotFound)
	}
	check(http.MethodPost, base, "/api/v1/hooks/wechat/transactions", "", "", http.StatusNotFound)
	check(http.MethodPost, base, "/_lab/session/admin", "", "", http.StatusNotFound)
	check(http.MethodPost, base, "/admin/", "", "", http.StatusMethodNotAllowed)
	check(http.MethodGet, base, healthPath, "", "", http.StatusOK)
	const localhost = "http://localhost:8000"
	check(http.MethodGet, localhost, healthPath, localhost, "", http.StatusOK)
	for _, origin := range []string{localhost, "http://127.0.0.1:5173", "https://example.invalid", "null"} {
		check(http.MethodGet, base, healthPath, origin, "", http.StatusForbidden)
	}
	check(http.MethodGet, "http://localhost:8181", healthPath, "", "", http.StatusForbidden)
	check(http.MethodGet, "http://example.invalid:8000", healthPath, "", "", http.StatusForbidden)
	check(http.MethodPost, base, mini+sessionsPath, "", `{"code":"`+os.Getenv("CAFE_GUEST_CODE")+`"}`, http.StatusUnauthorized)
	for _, tc := range []struct {
		origin string
		login  staffLogin
	}{
		{base, staffLogin{commerce.AdminID, cfg.AdminPassword}},
		{"", staffLogin{commerce.SalesID, cfg.SalesPassword}},
	} {
		w := check(http.MethodGet, base, challengeRoute, tc.origin, "", http.StatusOK)
		var ch challengeReply
		if w.Header().Get("Cache-Control") != "no-store" || json.Unmarshal(w.Body.Bytes(), &ch) != nil {
			t.Fatal("challenge response")
		}
		plain := testJSON(t, tc.login)
		check(http.MethodPost, base, staff+sessionsPath, tc.origin, string(plain), http.StatusBadRequest)
		encrypted := testJSON(t, ch.seal(t, ch.header(loginPurpose), plain))
		check(http.MethodPost, base, staff+sessionsPath, tc.origin, string(encrypted), http.StatusOK)
	}
	check(http.MethodGet, base, staff+ordersPath, "", "", http.StatusUnauthorized)
}
