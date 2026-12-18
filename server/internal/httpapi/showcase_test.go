package httpapi

import (
	"crypto/rand"
	"encoding/base64"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"yuroast.local/server/internal/commerce"
)

func TestShowcaseMedia(t *testing.T) {
	t.Setenv("CAFE_RUNTIME", "staging")
	var key [32]byte
	rand.Read(key[:])
	t.Setenv("CAFE_SNAPSHOT_KEY", base64.StdEncoding.EncodeToString(key[:]))
	src := filepath.Join(t.TempDir(), "test.enc")
	if _, err := commerce.OpenDemo(src); err != nil {
		t.Fatal(err)
	}
	s, db, err := commerce.OpenShowcase(src)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	h, err := NewStaging(s, Credentials{temporarySecret(), temporarySecret(), temporarySecret()}, "8000", staticFixture(t))
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range []struct {
		method, path string
		status       int
	}{
		{"GET", "sun.png", 200}, {"HEAD", "gold.png", 200}, {"GET", "../../test.enc", 404}, {"GET", "%2e%2e/test.enc", 404}, {"GET", "no.png", 404}, {"GET", "kenya.png?extra", 400}, {"POST", "sun.png", 405},
	} {
		r := httptest.NewRequest(v.method, "http://127.0.0.1:8000/media/products/"+v.path, nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != v.status {
			t.Errorf("%s: %d", v.path, w.Code)
		}
		if w.Code == 200 && (w.Header().Get("Content-Type") != "image/png" || (w.Body.Len() > 0) != (v.method == "GET")) {
			t.Errorf("invalid media %s", v.path)
		}
	}
}
