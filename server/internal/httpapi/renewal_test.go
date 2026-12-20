package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"yuroast.local/server/internal/commerce"
)

func TestRotatingSessionHeaders(t *testing.T) {
	cfg := Credentials{AdminPassword: temporarySecret(), SalesPassword: temporarySecret(), BuyerCode: temporarySecret()}
	service, err := commerce.OpenDemo("")
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("CAFE_STATE", filepath.Join(t.TempDir(), "demo.enc"))
	now := time.Now().UTC().Truncate(time.Second)
	build := func() *api {
		a, err := newAPI(service, cfg)
		if err != nil {
			t.Fatal(err)
		}
		a.auth.now = func() time.Time { return now }
		return a
	}
	a := build()
	type headers map[string]string
	send := func(method, path string, h headers, body any, expected int) *httptest.ResponseRecorder {
		t.Helper()
		var b bytes.Buffer
		if body != nil {
			if err := json.NewEncoder(&b).Encode(body); err != nil {
				t.Fatal(err)
			}
		}
		r := httptest.NewRequest(method, "http://localhost"+path, &b)
		for k, v := range h {
			r.Header.Set(k, v)
		}
		r.Header.Set(contentType, jsonType)
		r.Header.Set(originHeader, "http://localhost")
		w := httptest.NewRecorder()
		a.mux.ServeHTTP(w, r)
		if w.Code != expected {
			t.Fatalf("%s got %d want %d", path, w.Code, expected)
		}
		return w
	}
	login := func(mode string) *httptest.ResponseRecorder {
		c := client{handler: a.mux, t: t}
		w := send("POST", signInRoute, headers{sessionMode: mode}, c.sealed(loginPurpose, staffLogin{commerce.AdminID, cfg.AdminPassword}), 200)
		if strings.Contains(w.Body.String(), "token") || !strings.Contains(w.Body.String(), "user") || strings.Count(w.Header().Get(authorizationHeader), ".") != 4 {
			t.Fatal("header-only token expected")
		}
		return w
	}
	mobile := login("app")
	web := login("web")
	cookie := web.Result().Cookies()[0]
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteStrictMode || cookie.MaxAge != 7*86400 || web.Header().Get(refreshHeader) != "" {
		t.Fatal("browser refresh transport")
	}
	wh := headers{sessionMode: "web", "Cookie": cookie.String(), sessionLabel: web.Header().Get(sessionLabel)}
	mh := headers{sessionMode: "app", refreshHeader: mobile.Header().Get(refreshHeader)}
	user := headers{authorizationHeader: mobile.Header().Get(authorizationHeader)}
	send("GET", staff+"/profile", user, nil, 200)
	send("GET", staff+"/profile", headers{authorizationHeader: user[authorizationHeader] + "xx"}, nil, 401)
	send("POST", refreshPath, headers{sessionMode: "web", "Cookie": cookie.String(), sessionLabel: "other"}, nil, 401)
	send("POST", refreshPath, mh, map[string]string{}, 400)
	now = now.Add(16 * time.Minute)
	send("GET", staff+"/profile", user, nil, 401)
	fresh := send("POST", refreshPath, mh, nil, 200)
	if fresh.Header().Get(refreshHeader) == mh[refreshHeader] {
		t.Fatal("refresh was reused")
	}
	send("POST", refreshPath, mh, nil, 401)
	mh[refreshHeader] = fresh.Header().Get(refreshHeader)
	now = now.Add(6 * 24 * time.Hour)
	a = build()
	next := send("POST", refreshPath, wh, nil, 200)
	wh["Cookie"] = next.Result().Cookies()[0].String()
	now = now.Add(6 * 24 * time.Hour)
	next = send("POST", refreshPath, wh, nil, 200)
	wh["Cookie"] = next.Result().Cookies()[0].String()
	now = now.Add(7 * 24 * time.Hour)
	send("POST", refreshPath, wh, nil, 401)
	now = now.Add(10 * 24 * time.Hour)
	fresh = send("POST", refreshPath, mh, nil, 200)
	mh[refreshHeader] = fresh.Header().Get(refreshHeader)
	user[authorizationHeader] = fresh.Header().Get(authorizationHeader)
	send("GET", staff+"/profile", user, nil, 200)
	send("DELETE", logoutPath, user, nil, 200)
	send("POST", refreshPath, mh, nil, 401)
	send("GET", staff+"/profile", user, nil, 401)
	app := login("app")
	now = now.Add(30 * 24 * time.Hour)
	send("POST", refreshPath, headers{sessionMode: "app", refreshHeader: app.Header().Get(refreshHeader)}, nil, 401)
}
