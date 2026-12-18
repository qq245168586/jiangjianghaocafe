package httpapi

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"yuroast.local/server/internal/commerce"
)

const (
	challengeRoute = staff + "/login-challenge"
	signInRoute    = staff + sessionsPath
	changeRoute    = staff + "/password"
)

// Build a request from the wire contract, without using any server encryption helper.
type challengeReply struct {
	Challenge string `json:"challenge"`
	PublicKey string `json:"publicKey"`
}

func testJSON(t *testing.T, v any) []byte {
	t.Helper()
	data, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func (c client) sealed(kind string, plain any) map[string]string {
	c.t.Helper()
	ticket := fetch[challengeReply](c, get+challengeRoute, nil)
	return ticket.seal(c.t, ticket.header(kind), testJSON(c.t, plain))
}

func (ch challengeReply) header(kind string) string {
	return fmt.Sprintf(`{"alg":"RSA-OAEP-256","enc":"A256GCM","kid":%q,"typ":%q}`, ch.Challenge, kind)
}

func (ch challengeReply) seal(t *testing.T, header string, plain []byte) map[string]string {
	t.Helper()
	nonce, err := base64.RawURLEncoding.DecodeString(ch.Challenge)
	if err != nil || len(nonce) != 32 {
		t.Fatal("bad challenge value")
	}
	der, err := base64.StdEncoding.DecodeString(ch.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	key, err := x509.ParsePKIXPublicKey(der)
	pub, ok := key.(*rsa.PublicKey)
	if err != nil || !ok || pub.N.BitLen() != 2048 {
		t.Fatal("bad SPKI")
	}
	cek, iv := make([]byte, 32), make([]byte, 12)
	if _, err = rand.Read(cek); err != nil {
		t.Fatal(err)
	}
	if _, err = rand.Read(iv); err != nil {
		t.Fatal(err)
	}
	wrapped, err := rsa.EncryptOAEP(sha256.New(), rand.Reader, pub, cek, nil)
	if err != nil {
		t.Fatal(err)
	}
	block, err := aes.NewCipher(cek)
	if err != nil {
		t.Fatal(err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatal(err)
	}
	b64 := base64.RawURLEncoding.EncodeToString
	protected := b64([]byte(header))
	sealed := gcm.Seal(nil, iv, plain, []byte(protected))
	n := len(sealed) - gcm.Overhead()
	compact := strings.Join([]string{protected, b64(wrapped), b64(iv), b64(sealed[:n]), b64(sealed[n:])}, ".")
	return map[string]string{"envelope": compact}
}

func TestRejectUnprotectedStaffCredentials(t *testing.T) {
	c, cfg := newClient(t)
	c.invoke(post+signInRoute, staffLogin{commerce.AdminID, cfg.AdminPassword}, http.StatusBadRequest)
	c.invoke(post+changeRoute, passwordChange{temporarySecret(), cfg.AdminPassword}, http.StatusBadRequest)
	c.invoke(post+signInRoute, map[string]string{"envelope": "invalid", "password": cfg.AdminPassword}, http.StatusBadRequest)
}

func TestCredentialChallengeSingleUse(t *testing.T) {
	c, cfg := newClient(t)
	good := staffLogin{commerce.AdminID, cfg.AdminPassword}
	one := c.sealed("login+jwe", good)
	two := c.sealed("login+jwe", good)
	if one["envelope"] == two["envelope"] || strings.Contains(one["envelope"], good.Password) {
		t.Fatal("credential reuse or exposure")
	}
	other, _ := newClient(t)
	other.invoke(post+signInRoute, one, http.StatusBadRequest)
	c.invoke(post+signInRoute, one, http.StatusOK)
	c.invoke(post+signInRoute, one, http.StatusBadRequest)
	c.invoke(post+signInRoute, two, http.StatusOK)
	bad := c.sealed("login+jwe", staffLogin{commerce.AdminID, temporarySecret()})
	c.invoke(post+signInRoute, bad, http.StatusUnauthorized)
	c.invoke(post+signInRoute, bad, http.StatusBadRequest)
	c.invoke(post+changeRoute, c.sealed("login+jwe", passwordChange{temporarySecret(), cfg.AdminPassword}), http.StatusBadRequest)
	c.invoke(post+signInRoute, c.sealed("reset+jwe", good), http.StatusBadRequest)
}

func TestCredentialValidation(t *testing.T) {
	c, cfg := newClient(t)
	login := staffLogin{commerce.AdminID, cfg.AdminPassword}
	plain := testJSON(t, login)
	for _, part := range []string{"header", "key", "iv", "ciphertext", "tag", "encoding", "padding", "segments", "size"} {
		body := c.sealed("login+jwe", login)
		parts := strings.Split(body["envelope"], ".")
		switch part {
		case "header": // Valid protected JSON with changed bytes must invalidate the authentication tag.
			header, _ := base64.RawURLEncoding.DecodeString(parts[0])
			parts[0] = base64.RawURLEncoding.EncodeToString(append(header, ' '))
		case "key":
			parts[1] = "AQ"
		case "iv":
			parts[2] = "AQ"
		case "ciphertext":
			parts[3] = "AQ"
		case "tag":
			parts[4] = "AQ"
		case "encoding":
			parts[3] += "\n"
		case "padding":
			parts[4] += "=="
		case "segments":
			parts = append(parts, "")
		case "size":
			parts[3] = strings.Repeat("A", 8192)
		}
		body["envelope"] = strings.Join(parts, ".")
		c.invoke(post+signInRoute, body, http.StatusBadRequest)
	}
	// Change one byte without changing the shape of any cryptographic field.
	// The original request must no longer work after the first attempt.
	for i := 1; i < 5; i++ {
		body := c.sealed("login+jwe", login)
		parts := strings.Split(body["envelope"], ".")
		data, err := base64.RawURLEncoding.DecodeString(parts[i])
		if err != nil {
			t.Fatal(err)
		}
		data[0] ^= 1
		parts[i] = base64.RawURLEncoding.EncodeToString(data)
		c.invoke(post+signInRoute, map[string]string{"envelope": strings.Join(parts, ".")}, http.StatusBadRequest)
		c.invoke(post+signInRoute, body, http.StatusBadRequest)
	}
	for _, mutation := range [][2]string{
		{"RSA-OAEP-256", "RSA1_5"}, {"A256GCM", "A128GCM"}, {"alg", "Alg"},
		{`"typ":`, `"zip":"DEF","typ":`}, {`"alg":`, `"alg":"RSA-OAEP-256","alg":`},
	} {
		ticket := fetch[challengeReply](c, get+challengeRoute, nil)
		header := strings.Replace(ticket.header("login+jwe"), mutation[0], mutation[1], 1)
		c.invoke(post+signInRoute, ticket.seal(t, header, plain), http.StatusBadRequest)
	}
	for _, payload := range []string{
		strings.Replace(string(plain), `"account"`, `"account":"invalid","account"`, 1),
		strings.Replace(string(plain), `"account"`, `"Account"`, 1),
		strings.Replace(string(plain), `"account"`, `"role":"ADMIN","account"`, 1),
		string(plain) + `{}`, string(plain) + strings.Repeat(" ", 4096),
	} {
		ticket := fetch[challengeReply](c, get+challengeRoute, nil)
		c.invoke(post+signInRoute, ticket.seal(t, ticket.header("login+jwe"), []byte(payload)), http.StatusBadRequest)
	}
}

func TestCredentialReplayRace(t *testing.T) {
	c, cfg := newClient(t)
	body := testJSON(t, c.sealed("login+jwe", staffLogin{commerce.SalesID, cfg.SalesPassword}))
	const n = 16
	statuses := make(chan int, n)
	for range n {
		go func() {
			r := httptest.NewRequest(http.MethodPost, "http://localhost"+signInRoute, bytes.NewReader(body))
			r.Header.Set(contentType, jsonType)
			w := httptest.NewRecorder()
			c.handler.ServeHTTP(w, r)
			statuses <- w.Code
		}()
	}
	var passed int
	for range n {
		switch code := <-statuses; code {
		case http.StatusOK:
			passed++
		case http.StatusBadRequest:
		default:
			t.Fatal("unexpected replay response", code)
		}
	}
	if passed != 1 {
		t.Fatal("successful uses", passed)
	}
}

func TestCredentialExpiryAndCapacity(t *testing.T) {
	s, err := commerce.OpenDemo("")
	if err != nil {
		t.Fatal(err)
	}
	cfg := Credentials{temporarySecret(), temporarySecret(), temporarySecret()}
	a, err := newAPI(s, cfg)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	a.credentials.now = func() time.Time { return now }
	c := client{t: t, handler: localOnly(a.mux, "")}
	c.invoke(http.MethodHead+" "+challengeRoute, nil, http.StatusBadRequest)
	body := c.sealed("login+jwe", staffLogin{commerce.AdminID, cfg.AdminPassword})
	for i := 1; i < maxChallenges; i++ {
		c.invoke(get+challengeRoute, nil, http.StatusOK)
	}
	c.invoke(get+challengeRoute, nil, http.StatusConflict)
	now = now.Add(90 * time.Second)
	c.invoke(post+signInRoute, body, http.StatusBadRequest)
	c.invoke(get+challengeRoute, nil, http.StatusOK)
	c.invoke(get+challengeRoute, nil, http.StatusOK)
}
