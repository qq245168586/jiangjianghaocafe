package push

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func testKey(t *testing.T) *ecdsa.PrivateKey {
	t.Helper()
	key, e := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if e != nil {
		t.Fatal(e)
	}
	return key
}

func TestAPNSConfigOptIn(t *testing.T) {
	for _, env := range []string{"CAFE_APNS_ENVIRONMENT", "CAFE_APNS_TOPIC", "CAFE_APNS_KEY_ID", "CAFE_APNS_TEAM_ID", "CAFE_APNS_KEY_FILE"} {
		t.Setenv(env, "")
	}
	if v, e := FromEnvironment(); e != nil || v != nil {
		t.Fatal("not opt-in")
	}
	t.Setenv("CAFE_APNS_ENVIRONMENT", "sandbox")
	if _, e := FromEnvironment(); e == nil {
		t.Fatal("accepted incomplete credentials")
	}
	key := testKey(t)
	b, _ := x509.MarshalPKCS8PrivateKey(key)
	path := filepath.Join(t.TempDir(), "test.p8")
	if err := os.WriteFile(path, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: b}), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("CAFE_APNS_TEAM_ID", "TESTTEAM01")
	t.Setenv("CAFE_APNS_KEY_ID", "ABCD123456")
	t.Setenv("CAFE_APNS_TOPIC", "example.ios")
	t.Setenv("CAFE_APNS_KEY_FILE", path)
	for _, mode := range []string{"sandbox", "production"} {
		t.Setenv("CAFE_APNS_ENVIRONMENT", mode)
		v, e := FromEnvironment()
		if e != nil || v == nil {
			t.Fatal(e)
		}
		if (mode == "sandbox") != strings.Contains(v.(*apns).host, "sandbox") {
			t.Fatal("wrong environment")
		}
	}
	if err := os.Chmod(path, 0644); err != nil {
		t.Fatal(err)
	}
	if _, e := FromEnvironment(); e == nil {
		t.Fatal("accepted readable key")
	}
}

func TestAPNSHTTP2AuthenticatedPrivacy(t *testing.T) {
	key := testKey(t)
	id := strings.Repeat("b", 32)
	token := strings.Repeat("82", 32)
	var sends int
	var header string
	var mu sync.Mutex
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		sends++
		h := r.Header
		if r.ProtoMajor != 2 || r.Method != "POST" || r.TLS == nil || r.URL.Path != "/3/device/"+token ||
			h.Get("apns-topic") != "example.test" || h.Get("apns-push-type") != "alert" ||
			h.Get("apns-expiration") != "0" || h.Get("apns-collapse-id") != id || h.Get("apns-priority") != "10" {
			t.Error("invalid APNs transport")
		}
		var decoded map[string]any
		if err := json.NewDecoder(r.Body).Decode(&decoded); err != nil || len(decoded) != 2 || decoded["messageId"] != id {
			t.Error("unexpected data")
		}
		aps, ok := decoded["aps"].(map[string]any)
		if !ok || len(aps) != 2 || aps["alert"] == nil || aps["sound"] != "default" {
			t.Error("missing alert")
		}
		auth := h.Get("Authorization")
		if header != "" && auth != header {
			t.Error("token not cached")
		}
		header = auth
		value, ok := strings.CutPrefix(auth, "bearer ")
		sections := strings.Split(value, ".")
		if !ok || len(sections) != 3 {
			t.Error("missing JWT")
			return
		}
		first, _ := base64.RawURLEncoding.DecodeString(sections[0])
		claims, _ := base64.RawURLEncoding.DecodeString(sections[1])
		if !strings.Contains(string(first), "ES256") || !strings.Contains(string(first), "TESTKEYID0") || !strings.Contains(string(claims), "TESTTEAM01") {
			t.Error("bad JWT")
		}
		sig, _ := base64.RawURLEncoding.DecodeString(sections[2])
		digest := sha256.Sum256([]byte(sections[0] + "." + sections[1]))
		if len(sig) != 64 || !ecdsa.Verify(&key.PublicKey, digest[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
			t.Error("invalid JWT signature")
		}
		w.WriteHeader(http.StatusOK)
	}))
	srv.EnableHTTP2 = true
	srv.StartTLS()
	defer srv.Close()
	transport := newAPNSClient()
	defer transport.CloseIdleConnections()
	roots := x509.NewCertPool()
	roots.AddCert(srv.Certificate())
	transport.Transport.(*http.Transport).TLSClientConfig.RootCAs = roots
	client := &apns{
		key: key, keyID: "TESTKEYID0", teamID: "TESTTEAM01", topic: "example.test",
		host: strings.TrimPrefix(srv.URL, "https://"), client: transport,
	}
	var wg sync.WaitGroup
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if client.Send(t.Context(), token, id) != Delivered {
				t.Error("delivery failed")
			}
		}()
	}
	wg.Wait()
	for _, bad := range []string{"", " ../", token + "?next=test", token + "/test", "not-hex"} {
		if client.Send(t.Context(), bad, id) != InvalidDevice {
			t.Error("unsafe device accepted")
		}
	}
	if sends != 4 {
		t.Fatal("unexpected requests")
	}
	now := time.Now()
	first, _ := client.authorize(now)
	again, _ := client.authorize(now.Add(46 * time.Minute))
	if first == again {
		t.Fatal("expired signing token reused")
	}
}

func TestAPNSResponses(t *testing.T) {
	for _, v := range []struct {
		code   int
		reason string
		want   Result
	}{
		{200, "", Delivered}, {410, "Unregistered", InvalidDevice}, {400, "BadDeviceToken", InvalidDevice},
		{403, "InvalidProviderToken", Discard}, {429, "TooManyRequests", Throttled},
		{500, "InternalServerError", ServerUnavailable}, {503, "Shutdown", ServerUnavailable},
		{307, "", Discard}, {400, "DeviceTokenNotForTopic", InvalidDevice},
	} {
		if classify(v.code, v.reason) != v.want {
			t.Errorf("status %d", v.code)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if (&apns{}).Send(ctx, strings.Repeat("00", 32), strings.Repeat("0", 32)) != Discard {
		t.Fatal("cancelled")
	}
}
