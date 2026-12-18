package push

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"time"
)

const (
	environmentKey = "CAFE_APNS_ENVIRONMENT"
	keyFileKey     = "CAFE_APNS_KEY_FILE"
	keyIDKey       = "CAFE_APNS_KEY_ID"
	teamIDKey      = "CAFE_APNS_TEAM_ID"
	topicKey       = "CAFE_APNS_TOPIC"

	productionHost      = "api.push.apple.com"
	sandboxHost         = "api.sandbox.push.apple.com"
	pathPrefix          = "/3/device/"
	rotateAfter         = 45 * time.Minute
	requestTimeout      = 8 * time.Second
	maxKeyBytes         = 4096
	maxResponseBytes    = 4096
	signatureFieldBytes = 32
)

var (
	badConfig       = errors.New("APNs requires sandbox or production, a bundle ID, team/key identifiers, and an owner-only P-256 .p8 file")
	appleID         = regexp.MustCompile("^[A-Z0-9]{10}$")
	bundleID        = regexp.MustCompile("^[A-Za-z0-9-]+([.][A-Za-z0-9-]+)*$")
	messageIDFormat = regexp.MustCompile("^[a-f0-9]{32}$")
)

//go:embed order.zh-Hans.json
var orderAlert json.RawMessage

type apns struct {
	host, topic, teamID, keyID string
	key                        *ecdsa.PrivateKey
	client                     *http.Client
	mu                         sync.Mutex
	jwt                        string
	issued                     time.Time
}

// No outbound connection without explicit opt-in. Endpoints are pinned to
// Apple's environment hosts, never provided by a caller or a redirect.
func FromEnvironment() (Provider, error) {
	env := os.Getenv(environmentKey)
	if env == "" {
		return nil, nil
	}
	a := &apns{topic: os.Getenv(topicKey), teamID: os.Getenv(teamIDKey), keyID: os.Getenv(keyIDKey)}
	switch env {
	case "sandbox":
		a.host = sandboxHost
	case "production":
		a.host = productionHost
	default:
		return nil, badConfig
	}
	if !appleID.MatchString(a.teamID) || !appleID.MatchString(a.keyID) || !bundleID.MatchString(a.topic) || !json.Valid(orderAlert) {
		return nil, badConfig
	}
	key, err := readKey(os.Getenv(keyFileKey))
	if err != nil {
		return nil, badConfig
	}
	a.key = key
	a.client = newAPNSClient()
	return a, nil
}

func newAPNSClient() *http.Client {
	protocols := new(http.Protocols)
	protocols.SetHTTP2(true)
	return &http.Client{
		Timeout:       requestTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		Transport:     &http.Transport{Protocols: protocols, TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12}},
	}
}

func readKey(path string) (*ecdsa.PrivateKey, error) {
	if !filepath.IsAbs(path) {
		return nil, badConfig
	}
	meta, err := os.Lstat(path)
	if err != nil || !meta.Mode().IsRegular() || meta.Mode().Perm()&0077 != 0 || meta.Size() > maxKeyBytes {
		return nil, badConfig
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, badConfig
	}
	defer f.Close()
	current, err := f.Stat()
	if err != nil || !os.SameFile(meta, current) {
		return nil, badConfig
	}
	data, err := io.ReadAll(io.LimitReader(f, maxKeyBytes+1))
	defer clear(data)
	if err != nil || len(data) > maxKeyBytes {
		return nil, badConfig
	}
	block, rest := pem.Decode(data)
	if block == nil || block.Type != "PRIVATE KEY" || len(bytes.TrimSpace(rest)) != 0 {
		return nil, badConfig
	}
	defer clear(block.Bytes)
	v, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	key, ok := v.(*ecdsa.PrivateKey)
	if err != nil || !ok || key.Curve != elliptic.P256() {
		return nil, badConfig
	}
	return key, nil
}

// Reuse one signed provider token across requests. ES256 uses the fixed-width
// JOSE (r || s) representation, not an ASN.1 sequence.
func (a *apns) authorize(now time.Time) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.jwt != "" && now.Sub(a.issued) < rotateAfter {
		return a.jwt, nil
	}
	header, err := json.Marshal(map[string]string{"alg": "ES256", "kid": a.keyID})
	if err != nil {
		return "", err
	}
	claims, err := json.Marshal(map[string]any{"iss": a.teamID, "iat": now.Unix()})
	if err != nil {
		return "", err
	}
	encode := base64.RawURLEncoding.EncodeToString
	input := encode(header) + "." + encode(claims)
	digest := sha256.Sum256([]byte(input))
	r, s, err := ecdsa.Sign(rand.Reader, a.key, digest[:])
	if err != nil {
		return "", err
	}
	var signature [2 * signatureFieldBytes]byte
	r.FillBytes(signature[:signatureFieldBytes])
	s.FillBytes(signature[signatureFieldBytes:])
	a.jwt = input + "." + encode(signature[:])
	a.issued = now
	return a.jwt, nil
}

func (a *apns) Send(ctx context.Context, token, messageID string) Result {
	if ctx.Err() != nil || !messageIDFormat.MatchString(messageID) {
		return Discard
	}
	if !ValidAPNSToken(token) {
		return InvalidDevice
	}
	signed, err := a.authorize(time.Now())
	if err != nil {
		return Retry
	}
	data, err := json.Marshal(map[string]any{"aps": map[string]any{"alert": orderAlert, "sound": "default"}, "messageId": messageID})
	if err != nil {
		return Discard
	}
	endpoint := url.URL{Scheme: "https", Host: a.host, Path: pathPrefix + token}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint.String(), bytes.NewReader(data))
	if err != nil {
		return Discard
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "bearer "+signed)
	req.Header.Set("apns-topic", a.topic)
	req.Header.Set("apns-push-type", "alert")
	req.Header.Set("apns-priority", "10")
	req.Header.Set("apns-collapse-id", messageID)
	// No delayed delivery by APNs after account switches. The authenticated
	// inbox is the durable fallback when a device is offline.
	req.Header.Set("apns-expiration", "0")
	res, err := a.client.Do(req)
	if err != nil {
		// Never log response text or an error that could include the device URL.
		log.Print("APNs delivery transport failure")
		return Retry
	}
	defer res.Body.Close()
	var reply struct{ Reason string }
	if res.StatusCode != http.StatusOK {
		_ = json.NewDecoder(io.LimitReader(res.Body, maxResponseBytes)).Decode(&reply)
		log.Printf("APNs delivery status %d", res.StatusCode)
	}
	return classify(res.StatusCode, reply.Reason)
}

func classify(status int, reason string) Result {
	switch {
	case status == http.StatusOK:
		return Delivered
	case status == http.StatusGone || status == http.StatusBadRequest && (reason == "BadDeviceToken" || reason == "DeviceTokenNotForTopic"):
		return InvalidDevice
	case status == http.StatusTooManyRequests:
		return Throttled
	case status >= 500 && status < 600:
		return ServerUnavailable
	default:
		return Discard
	}
}
