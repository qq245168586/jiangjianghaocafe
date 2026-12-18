package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRedirectToPinnedAdmin(t *testing.T) {
	const want = "https://coffee.example/admin/"
	h, err := redirectHandler("coffee.example", "192.0.2.5")
	if err != nil {
		t.Fatal(err)
	}
	for _, host := range []string{"192.0.2.5", "192.0.2.5:80", "coffee.example", "coffee.example:80", "WWW.Coffee.Example", "www.coffee.example:80"} {
		for _, uri := range []string{"/", "/admin", "/admin/"} {
			for _, method := range []string{http.MethodGet, http.MethodHead} {
				r := httptest.NewRequest(method, uri, nil)
				r.Host = host
				r.Header.Set("X-Forwarded-Host", "wrong.example")
				r.Header.Set("X-Forwarded-Proto", "https")
				out := httptest.NewRecorder()
				h.ServeHTTP(out, r)
				if out.Code != http.StatusPermanentRedirect || out.Header().Get("Location") != want || out.Header().Get("Cache-Control") != "no-store" || out.Body.Len() != 0 {
					t.Fatalf("%s %s%s got %d %q", method, host, uri, out.Code, out.Header().Get("Location"))
				}
			}
		}
	}
}

func TestRefuseUnsafeHTTP(t *testing.T) {
	h, err := redirectHandler("coffee.example", "192.0.2.5")
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range []struct {
		host, method, uri string
		status            int
	}{
		{"wrong.example", "GET", "/", 421},
		{"coffee.example:81", "GET", "/", 421},
		{"coffee.example.evil", "GET", "/", 421},
		{"coffee.example", "GET", "/api/v1/staff/login-challenge", 404},
		{"coffee.example", "GET", "/healthz", 404},
		{"coffee.example", "GET", "/admin/?token=secret", 404},
		{"coffee.example", "GET", "//other.example/", 404},
		{"coffee.example", "GET", "http://other.example/admin/", 404},
		{"coffee.example", "GET", "/%61dmin/", 404},
		{"coffee.example", "POST", "/admin/", 405},
		{"coffee.example", "POST", "/api/v1/staff/sessions", 405},
		{"coffee.example", "PUT", "/", 405},
	} {
		r := httptest.NewRequest(v.method, v.uri, nil)
		r.Host = v.host
		out := httptest.NewRecorder()
		h.ServeHTTP(out, r)
		if out.Code != v.status || out.Header().Get("Location") != "" || out.Body.Len() != 0 {
			t.Errorf("unsafe request %s %s: %d", v.method, v.uri, out.Code)
		}
	}
	r := httptest.NewRequest(http.MethodGet, "/", strings.NewReader("body"))
	r.Host = "coffee.example"
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusBadRequest || w.Header().Get("Location") != "" {
		t.Fatal("body allowed")
	}
}

func TestRedirectConfig(t *testing.T) {
	for _, pair := range [][2]string{{"", "192.0.2.1"}, {"localhost", "192.0.2.1"}, {"https://coffee.example", "192.0.2.1"}, {"x.example/path", "192.0.2.1"}, {"x.example:8080", "192.0.2.1"}, {"a..example", "192.0.2.1"}, {"x.example", "invalid"}, {"x.example", "::1"}, {"192.0.2.1", "192.0.2.1"}} {
		if _, err := redirectHandler(pair[0], pair[1]); err == nil {
			t.Fatalf("invalid configuration accepted: %v", pair)
		}
	}
}
