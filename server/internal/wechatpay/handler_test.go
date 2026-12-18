// Only ephemeral keys and invented identifiers are used. All requests target
// in-process handlers or httptest's local TLS listener.
package wechatpay

import (
	"bytes"
	"crypto"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"yuroast.local/server/internal/commerce"
)

const (
	appID      = "test-mini"
	merchantID = "test-vendor"
	publicID   = "PUB_KEY_ID_TEST"
	route      = "/api/v1/hooks/wechat/transactions"
)

type signer struct {
	private *rsa.PrivateKey
	key     []byte
}

func fixture(t *testing.T) (signer, *commerce.Service, commerce.User, commerce.Order) {
	t.Helper()
	private, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		t.Fatal(err)
	}
	s, err := commerce.OpenDemo("")
	if err != nil {
		t.Fatal(err)
	}
	buyer, _ := s.User(commerce.BuyerID)
	customer, _ := s.Customer(buyer)
	p := s.Products()[0]
	order, err := s.Submit(buyer, "test-unique", commerce.OrderRequest{CustomerVersion: customer.Version, Items: []commerce.LineRequest{{SKUID: p.ID, ExpectedPriceFen: p.PriceFen, Quantity: 1}}})
	if err != nil {
		t.Fatal(err)
	}
	return signer{private, key}, s, buyer, order
}

func (s signer) transaction(t *testing.T, order commerce.Order, variation string) ([]byte, http.Header) {
	t.Helper()
	amount := map[string]any{"total": order.TotalFen, "currency": "CNY"}
	detail := map[string]any{"appid": appID, "mchid": merchantID, "out_trade_no": order.ID, "transaction_id": "tx-1", "trade_state": "SUCCESS", "trade_type": "JSAPI", "amount": amount, "payer": map[string]string{"openid": "must-never-leak"}}
	kind := "TRANSACTION.SUCCESS"
	switch variation {
	case "wrong-app":
		detail["appid"] = "unrelated"
	case "wrong-merchant":
		detail["mchid"] = "unrelated"
	case "wrong-amount":
		amount["total"] = order.TotalFen - 1
	case "wrong-currency":
		amount["currency"] = "EUR"
	case "wrong-order":
		detail["out_trade_no"] = "unknown"
	case "wrong-event":
		kind = "REFUND.SUCCESS"
	case "not-paid":
		detail["trade_state"] = "NOTPAY"
	case "missing-id":
		delete(detail, "transaction_id")
	case "another-channel":
		detail["trade_type"] = "NATIVE"
	case "second-payment":
		detail["transaction_id"] = "tx-2"
	}
	return s.envelope(t, detail, kind, "transaction", variation)
}

func (s signer) envelope(t *testing.T, detail map[string]any, kind, original, variation string) ([]byte, http.Header) {
	t.Helper()
	plain, _ := json.Marshal(detail)
	block, _ := aes.NewCipher(s.key)
	aead, _ := cipher.NewGCM(block)
	rnd := make([]byte, 9)
	if _, err := rand.Read(rnd); err != nil {
		t.Fatal(err)
	}
	nonce := base64.RawStdEncoding.EncodeToString(rnd)
	ciphertext := aead.Seal(nil, []byte(nonce), plain, []byte(original))
	if variation == "damaged-ciphertext" {
		ciphertext[0] ^= 1
	}
	if variation == "bad-nonce" {
		nonce = "short"
	}
	resource := map[string]any{"original_type": original, "algorithm": "AEAD_AES_256_GCM", "ciphertext": base64.StdEncoding.EncodeToString(ciphertext), "associated_data": original, "nonce": nonce}
	envelope := map[string]any{"id": "event-1", "create_time": time.Now().UTC(), "event_type": kind, "resource_type": "encrypt-resource", "resource": resource, "summary": "synthetic"}
	if variation == "missing-resource" {
		delete(envelope, "resource")
	}
	raw, _ := json.Marshal(envelope)
	ts := time.Now()
	if variation == "stale" {
		ts = ts.Add(-time.Hour)
	}
	stamp := strconv.FormatInt(ts.Unix(), 10)
	digest := sha256.Sum256([]byte(stamp + "\n" + nonce + "\n" + string(raw) + "\n"))
	sig, err := rsa.SignPKCS1v15(rand.Reader, s.private, crypto.SHA256, digest[:])
	if err != nil {
		t.Fatal(err)
	}
	if variation == "forged-signature" {
		sig[0] ^= 1
	}
	if variation == "modified-body" {
		raw = append(raw, ' ')
	}
	h := http.Header{}
	h.Set("Content-Type", "application/json")
	h.Set("Wechatpay-Serial", publicID)
	h.Set("Wechatpay-Timestamp", stamp)
	h.Set("Wechatpay-Nonce", nonce)
	h.Set("Wechatpay-Signature", base64.StdEncoding.EncodeToString(sig))
	if variation == "wrong-key-id" {
		h.Set("Wechatpay-Serial", "other")
	}
	if variation == "double-signature" {
		h.Add("Wechatpay-Signature", "invalid")
	}
	return raw, h
}

func TestPaymentBoundary(t *testing.T) {
	f, s, user, o := fixture(t)
	config := Config{MerchantID: merchantID, AppID: appID, PlatformKeyID: publicID, PublicKey: &f.private.PublicKey, APIv3Key: f.key}
	h, err := New(s, config)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"wrong-app", "wrong-merchant", "wrong-amount", "wrong-currency", "wrong-order", "wrong-event", "not-paid", "missing-id", "another-channel", "damaged-ciphertext", "bad-nonce", "missing-resource", "forged-signature", "modified-body", "stale", "wrong-key-id", "double-signature", "plaintext-transport", "oversize", "wrong-http-verb"} {
		t.Run(name, func(t *testing.T) {
			raw, header := f.transaction(t, o, name)
			if name == "oversize" {
				raw = bytes.Repeat([]byte("x"), 1<<19)
			}
			req := httptest.NewRequest(http.MethodPost, "https://localhost"+route, bytes.NewReader(raw))
			req.Header = header
			if name == "plaintext-transport" {
				req.TLS = nil
			}
			if name == "wrong-http-verb" {
				req.Method = http.MethodGet
			}
			w := httptest.NewRecorder()
			h.ServeHTTP(w, req)
			if w.Code != http.StatusBadRequest || w.Body.Len() != 0 {
				t.Fatalf("unsafe reject status=%d", w.Code)
			}
			saved, _ := s.Order(user, o.ID)
			if saved.Status != commerce.Unpaid {
				t.Fatal("rejected transaction updated state")
			}
		})
	}
	for _, change := range []func(*Config){
		func(c *Config) { c.MerchantID = "" }, func(c *Config) { c.AppID = "" }, func(c *Config) { c.PlatformKeyID = "" }, func(c *Config) { c.PublicKey = nil }, func(c *Config) { c.APIv3Key = c.APIv3Key[:16] },
	} {
		bad := config
		change(&bad)
		if _, err := New(s, bad); err == nil {
			t.Error("accepted incomplete trust configuration")
		}
	}
}

func TestTLSConcurrentNotification(t *testing.T) {
	f, s, buyer, o := fixture(t)
	h, err := New(s, Config{MerchantID: merchantID, AppID: appID, PlatformKeyID: publicID, PublicKey: &f.private.PublicKey, APIv3Key: f.key})
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewTLSServer(h)
	defer server.Close()
	stock := s.Products()[0].Available
	admin, _ := s.User(commerce.AdminID)
	before, _ := s.Messages(admin)
	raw, header := f.transaction(t, o, "")
	send := func(raw []byte, headers http.Header, want int) {
		req, err := http.NewRequest(http.MethodPost, server.URL+route, bytes.NewReader(raw))
		if err != nil {
			t.Error(err)
			return
		}
		req.Header = headers.Clone()
		resp, err := server.Client().Do(req)
		if err != nil {
			t.Error(err)
			return
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		if resp.StatusCode != want || len(b) != 0 || strings.Contains(resp.Header.Get("Set-Cookie"), "must-never-leak") {
			t.Errorf("ack %d expected %d", resp.StatusCode, want)
		}
	}
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() { defer wg.Done(); send(raw, header, http.StatusNoContent) }()
	}
	wg.Wait()
	after, _ := s.Messages(admin)
	paid, _ := s.Order(buyer, o.ID)
	if len(before) != len(after) || paid.Status != commerce.ToShip || stock != s.Products()[0].Available {
		t.Fatal("non-idempotent settlement")
	}
	replacement, other := f.transaction(t, o, "second-payment")
	send(replacement, other, http.StatusBadRequest)
	if _, err := s.Ship(admin, o.ID, commerce.Shipment{Carrier: "Test", TrackingNo: "TRACK1"}); err != nil {
		t.Fatal(err)
	}
	send(raw, header, http.StatusNoContent)
	shipped, _ := s.Order(buyer, o.ID)
	if shipped.Status != commerce.Shipped {
		t.Fatal("late replay regressed fulfillment")
	}
}
