// Package wechatpay handles signed payment and refund notifications.
// The local listener registers callbacks only with explicit test trust material.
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
	RefundPath          = "/api/v1/hooks/wechat/refunds"
	refundEvent         = "REFUND.SUCCESS"
	refundResource      = "refund"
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

type refund struct {
	App           string `json:"appid"`
	Merchant      string `json:"mchid"`
	Order         string `json:"out_trade_no"`
	TransactionID string `json:"transaction_id"`
	OutRefundNo   string `json:"out_refund_no"`
	RefundID      string `json:"refund_id"`
	Status        string `json:"refund_status"`
	Amount        struct {
		Total    int64  `json:"total"`
		Refund   int64  `json:"refund"`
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
	var err error
	switch r.URL.Path {
	case Path:
		err = p.acceptPayment(r)
	case RefundPath:
		err = p.acceptRefund(r)
	default:
		err = commerce.InvalidInput
	}
	switch err {
	case nil:
		w.WriteHeader(http.StatusNoContent)
	case commerce.InternalError:
		w.WriteHeader(http.StatusInternalServerError)
	default:
		w.WriteHeader(http.StatusBadRequest)
	}
}

func (p *paymentHandler) authenticate(r *http.Request, event, original string, target any) bool {
	if r.Method != http.MethodPost || r.TLS == nil || r.URL.RawQuery != "" || r.URL.ForceQuery {
		return false
	}
	for _, k := range []string{consts.WechatPayNonce, consts.WechatPaySerial, consts.WechatPaySignature, consts.WechatPayTimestamp, contentType} {
		if len(r.Header.Values(k)) != 1 {
			return false
		}
	}
	media, _, err := mime.ParseMediaType(r.Header.Get(contentType))
	if err != nil || media != mediaJSON || len(r.Header.Values(signatureType)) > 1 {
		return false
	}
	raw, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, noticeLimit))
	if err != nil {
		return false
	}
	defer clear(raw)
	// Reject structurally unsafe input before invoking the SDK. The signature
	// covers the exact original bytes, never a re-serialized copy of the JSON.
	var envelope notify.Request
	if json.Unmarshal(raw, &envelope) != nil || envelope.Resource == nil || len(envelope.Resource.Nonce) != p.nonceBytes {
		return false
	}
	copy := r.Clone(r.Context())
	copy.Body = io.NopCloser(bytes.NewReader(raw))
	notice, err := p.sdk.ParseNotifyRequest(r.Context(), copy, target)
	// SDK errors may contain request material. Do not return or log them.
	return err == nil && notice != nil && notice.ID != "" && notice.CreateTime != nil &&
		notice.EventType == event && notice.ResourceType == encryptedResource &&
		notice.Resource != nil && notice.Resource.OriginalType == original
}

func (p *paymentHandler) acceptPayment(r *http.Request) error {
	var t transaction
	if !p.authenticate(r, paymentEvent, transactionResource, &t) ||
		t.App != p.app || t.Merchant != p.merchant || t.Channel != jsapi ||
		t.State != paid || strings.TrimSpace(t.Number) == "" || strings.TrimSpace(t.Order) == "" {
		return commerce.InvalidInput
	}
	receipt := commerce.Receipt{OrderID: t.Order, TransactionID: t.Number, MerchantID: t.Merchant,
		Currency: t.Amount.Currency, AmountFen: t.Amount.Total, Success: true}
	return p.service.Reconcile(r.Context(), verified{receipt}, p.merchant, receipt.OrderID)
}

func (p *paymentHandler) acceptRefund(r *http.Request) error {
	var t refund
	if !p.authenticate(r, refundEvent, refundResource, &t) || t.Merchant != p.merchant ||
		(t.App != "" && t.App != p.app) || t.Status != paid || strings.TrimSpace(t.RefundID) == "" {
		return commerce.InvalidInput
	}
	return p.service.SettleRefund(commerce.VerifiedRefund{
		ID: t.OutRefundNo, ProviderID: t.RefundID, OrderID: t.Order, TransactionID: t.TransactionID,
		MerchantID: t.Merchant, Currency: t.Amount.Currency, TotalFen: t.Amount.Total, RefundFen: t.Amount.Refund,
	})
}
