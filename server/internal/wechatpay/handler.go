// Package wechatpay handles a pinned WeChat Pay platform public key. It is
// deliberately not registered on the local development listener.
package wechatpay

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rsa"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"strings"

	"github.com/wechatpay-apiv3/wechatpay-go/core/auth/verifiers"
	"github.com/wechatpay-apiv3/wechatpay-go/core/consts"
	"github.com/wechatpay-apiv3/wechatpay-go/core/notify"
	"yuroast.local/server/internal/commerce"
)

const (
	Path                = "/api/v1/hooks/wechat/transactions"
	noticeLimit         = 64 << 10
	paymentEvent        = "TRANSACTION.SUCCESS"
	transactionResource = "transaction"
	encryptedResource   = "encrypt-resource"
	paid                = "SUCCESS"
	jsapi               = "JSAPI"
	keyBytes            = 32
	platformKeyBits     = 2048
	signatureType       = "Wechatpay-Signature-Type"
	contentType         = "Content-Type"
	mediaJSON           = "application/json"
	cachePolicy         = "Cache-Control"
	noStore             = "no-store"
)

type Config struct {
	MerchantID, AppID, PlatformKeyID string
	PublicKey                        *rsa.PublicKey
	APIv3Key                         []byte
}

type paymentHandler struct {
	service       *commerce.Service
	merchant, app string
	sdk           *notify.Handler
	nonceBytes    int
}

// Bind only reconciliation fields. Payer identifiers, bank details and the
// decrypted notification are never persisted, forwarded, or logged.
type transaction struct {
	App      string `json:"appid"`
	Merchant string `json:"mchid"`
	Order    string `json:"out_trade_no"`
	Number   string `json:"transaction_id"`
	State    string `json:"trade_state"`
	Channel  string `json:"trade_type"`
	Amount   struct {
		Total    int64  `json:"total"`
		Currency string `json:"currency"`
	} `json:"amount"`
}

type verified struct{ receipt commerce.Receipt }

func (v verified) Lookup(ctx context.Context, id string) (commerce.Receipt, error) {
	if ctx.Err() != nil || id != v.receipt.OrderID {
		return commerce.Receipt{}, commerce.InvalidInput
	}
	return v.receipt, nil
}

func New(s *commerce.Service, c Config) (http.Handler, error) {
	if s == nil || strings.TrimSpace(c.AppID) == "" || strings.TrimSpace(c.MerchantID) == "" ||
		strings.TrimSpace(c.PlatformKeyID) == "" || c.PublicKey == nil || c.PublicKey.N == nil ||
		c.PublicKey.N.BitLen() != platformKeyBits || len(c.APIv3Key) != keyBytes {
		return nil, commerce.InvalidInput
	}
	block, err := aes.NewCipher(c.APIv3Key)
	if err != nil {
		return nil, commerce.InvalidInput
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, commerce.InvalidInput
	}
	verifier := verifiers.NewSHA256WithRSAPubkeyVerifier(c.PlatformKeyID, *c.PublicKey)
	sdk := notify.NewEmptyHandler().AddRSAWithAESGCM(verifier, aead)
	return &paymentHandler{s, c.MerchantID, c.AppID, sdk, aead.NonceSize()}, nil
}

func (p *paymentHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set(cachePolicy, noStore)
	receipt, ok := p.authenticate(r)
	if !ok {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	err := p.service.Reconcile(r.Context(), verified{receipt}, p.merchant, receipt.OrderID)
	switch err {
	case nil:
		w.WriteHeader(http.StatusNoContent)
	case commerce.InternalError:
		w.WriteHeader(http.StatusInternalServerError)
	default:
		w.WriteHeader(http.StatusBadRequest)
	}
}

func (p *paymentHandler) authenticate(r *http.Request) (commerce.Receipt, bool) {
	var empty commerce.Receipt
	if r.Method != http.MethodPost || r.TLS == nil || r.URL.Path != Path || r.URL.RawQuery != "" || r.URL.ForceQuery {
		return empty, false
	}
	for _, k := range []string{consts.WechatPayNonce, consts.WechatPaySerial, consts.WechatPaySignature, consts.WechatPayTimestamp, contentType} {
		if len(r.Header.Values(k)) != 1 {
			return empty, false
		}
	}
	media, _, err := mime.ParseMediaType(r.Header.Get(contentType))
	if err != nil || media != mediaJSON || len(r.Header.Values(signatureType)) > 1 {
		return empty, false
	}
	raw, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, noticeLimit))
	if err != nil {
		return empty, false
	}
	defer clear(raw)
	// Reject structurally unsafe input before invoking the SDK. The signature
	// covers the exact original bytes, never a re-serialized copy of the JSON.
	var envelope notify.Request
	if json.Unmarshal(raw, &envelope) != nil || envelope.Resource == nil || len(envelope.Resource.Nonce) != p.nonceBytes {
		return empty, false
	}
	copy := r.Clone(r.Context())
	copy.Body = io.NopCloser(bytes.NewReader(raw))
	var t transaction
	notice, err := p.sdk.ParseNotifyRequest(r.Context(), copy, &t)
	// SDK errors may contain request material. Do not return or log them.
	if err != nil || notice == nil || notice.ID == "" || notice.CreateTime == nil ||
		notice.EventType != paymentEvent || notice.ResourceType != encryptedResource ||
		notice.Resource.OriginalType != transactionResource || t.App != p.app || t.Merchant != p.merchant ||
		t.Channel != jsapi || t.State != paid || strings.TrimSpace(t.Number) == "" || strings.TrimSpace(t.Order) == "" {
		return empty, false
	}
	return commerce.Receipt{OrderID: t.Order, TransactionID: t.Number, MerchantID: t.Merchant, Currency: t.Amount.Currency, AmountFen: t.Amount.Total, Success: true}, true
}
