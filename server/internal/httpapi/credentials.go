package httpapi

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"

	"yuroast.local/server/internal/commerce"
)

const (
	loginChallengePath = staff + "/login-challenge"
	loginPurpose       = "login+jwe"
	resetPurpose       = "reset+jwe"
	keyAlgorithm       = "RSA-OAEP-256"
	contentAlgorithm   = "A256GCM"
	rsaBits            = 2048
	cekBytes           = 32
	challengeBytes     = 32
	challengeLife      = 90 * time.Second
	maxChallenges      = 512
	maxEnvelope        = 8192
	maxPlaintext       = 4096
)

type credentialEnvelope struct {
	Envelope string `json:"envelope"`
}

type credentialHeader struct {
	Algorithm  string `json:"alg"`
	Encryption string `json:"enc"`
	Challenge  string `json:"kid"`
	Purpose    string `json:"typ"`
}

type loginChallenge struct {
	Challenge string `json:"challenge"`
	PublicKey string `json:"publicKey"`
}

type envelopeKey struct {
	private *rsa.PrivateKey
	public  string
}

// The key stays in memory for this process only. The challenge store is scoped
// to one API instance; neither a restart nor a second instance accepts its tickets.
var processEnvelopeKey = sync.OnceValues(func() (*envelopeKey, error) {
	key, err := rsa.GenerateKey(rand.Reader, rsaBits)
	if err != nil {
		return nil, err
	}
	der, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if err != nil {
		return nil, err
	}
	return &envelopeKey{key, base64.StdEncoding.EncodeToString(der)}, nil
})

type credentialGate struct {
	key     *envelopeKey
	now     func() time.Time
	mu      sync.Mutex
	expires map[string]time.Time
}

func newCredentialGate() (*credentialGate, error) {
	key, err := processEnvelopeKey()
	if err != nil {
		return nil, err
	}
	return &credentialGate{key: key, now: time.Now, expires: make(map[string]time.Time)}, nil
}

func (g *credentialGate) issue(_ commerce.User, r *http.Request) (any, error) {
	// Go's GET pattern also matches HEAD. A HEAD request must not reserve a challenge.
	if r.Method != http.MethodGet {
		return nil, commerce.InvalidInput
	}
	var raw [challengeBytes]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return nil, commerce.InternalError
	}
	id := base64.RawURLEncoding.EncodeToString(raw[:])
	g.mu.Lock()
	defer g.mu.Unlock()
	now := g.now()
	for k, deadline := range g.expires {
		if !now.Before(deadline) {
			delete(g.expires, k)
		}
	}
	if len(g.expires) >= maxChallenges {
		return nil, commerce.InvalidStatus
	}
	g.expires[id] = now.Add(challengeLife)
	return loginChallenge{id, g.key.public}, nil
}

func (g *credentialGate) consume(id string) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	deadline, ok := g.expires[id]
	delete(g.expires, id)
	return ok && g.now().Before(deadline)
}

// JWE compact serialization (RFC 7516 §3.1), restricted to one suite. Decode
// strictly: no padding, CR/LF, alternative encodings or embedded key material.
func compactParts(envelope string) ([5][]byte, bool) {
	var result [5][]byte
	if len(envelope) > maxEnvelope || strings.ContainsAny(envelope, "\r\n") || strings.Count(envelope, ".") != len(result)-1 {
		return result, false
	}
	for i, part := range strings.Split(envelope, ".") {
		value, err := base64.RawURLEncoding.Strict().DecodeString(part)
		if err != nil || len(value) == 0 {
			return result, false
		}
		result[i] = value
	}
	return result, true
}

func (g *credentialGate) open(envelope, purpose string) ([]byte, error) {
	parts, ok := compactParts(envelope)
	var header credentialHeader
	if !ok || !canonicalCommand[credentialHeader](parts[0]) || json.Unmarshal(parts[0], &header) != nil ||
		header.Algorithm != keyAlgorithm || header.Encryption != contentAlgorithm || header.Purpose != purpose {
		return nil, commerce.InvalidInput
	}
	// Claim the server-issued nonce before doing private-key work. Even a failed
	// authentication consumes it, and concurrent copies cannot both proceed.
	if !g.consume(header.Challenge) {
		return nil, commerce.InvalidInput
	}
	wrapped, iv, ciphertext, tag := parts[1], parts[2], parts[3], parts[4]
	if len(wrapped) != g.key.private.Size() || len(ciphertext) > maxPlaintext {
		return nil, commerce.InvalidInput
	}
	key, err := rsa.DecryptOAEP(sha256.New(), rand.Reader, g.key.private, wrapped, nil)
	defer clear(key)
	if err != nil || len(key) != cekBytes {
		return nil, commerce.InvalidInput
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, commerce.InvalidInput
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil || len(iv) != gcm.NonceSize() || len(tag) != gcm.Overhead() {
		return nil, commerce.InvalidInput
	}
	protected, _, _ := strings.Cut(envelope, ".")
	data, err := gcm.Open(nil, iv, append(ciphertext, tag...), []byte(protected))
	if err != nil {
		return nil, commerce.InvalidInput
	}
	return data, nil
}

// Authenticate the protected header and payload before binding the inner JSON.
// Neither raw credentials nor the compact envelope are included in errors.
func withCredential[T any](g *credentialGate, purpose string, handle func(*http.Request, T) (any, error)) action {
	return withBody(func(_ commerce.User, r *http.Request, b credentialEnvelope) (any, error) {
		plain, err := g.open(b.Envelope, purpose)
		defer clear(plain)
		var command T
		if err != nil || !canonicalCommand[T](plain) || json.Unmarshal(plain, &command) != nil {
			return nil, commerce.InvalidInput
		}
		return handle(r, command)
	})
}
