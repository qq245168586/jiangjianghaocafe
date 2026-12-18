package httpapi

import (
	"crypto/rsa"
	"crypto/x509"
	"encoding/pem"
	"net/http"
	"os"

	"yuroast.local/server/internal/commerce"
	"yuroast.local/server/internal/wechatpay"
)

const (
	caseListPath  = "/cases"
	caseItemPath  = caseListPath + "/{id}"
	paySuffix     = "/payment"
	parcelSuffix  = "/parcel"
	printRoute    = version + "/web" + orderPath + "/print"
	issueRoute    = "/invoices/{id}"
	cancelSuffix  = "/cancel"
	receiveSuffix = "/received"
	noteSuffix    = "/notes"
	invoiceSuffix = "/invoice"
	returnSuffix  = "/return"
	inspectSuffix = "/inspection"
	refundSuffix  = "/refund"
	closeSuffix   = "/close"
)

// Commands without a body reject even syntactically valid JSON. In particular,
// no caller may pass a requested amount or a client-side payment status.
func fulfillNoBody(fn action) action {
	return func(actor commerce.User, r *http.Request) (any, error) {
		if r.ContentLength != 0 || len(r.TransferEncoding) > 0 {
			return nil, commerce.InvalidInput
		}
		return fn(actor, r)
	}
}

func fulfillRead[T any](fn func(commerce.User, string) (T, error)) action {
	return fulfillNoBody(func(actor commerce.User, r *http.Request) (any, error) {
		return fn(actor, r.PathValue(resourceID))
	})
}

func fulfillCommand[T, R any](fn func(commerce.User, string, T) (R, error)) action {
	return withBody(func(actor commerce.User, r *http.Request, b T) (any, error) {
		return fn(actor, r.PathValue(resourceID), b)
	})
}

func fulfillOnce[T, R any](fn func(commerce.User, string, string, T) (R, error)) action {
	return withBody(func(actor commerce.User, r *http.Request, b T) (any, error) {
		return fn(actor, r.PathValue(resourceID), r.Header.Get(idempotencyHeader), b)
	})
}

func (a *api) registerFulfillment() error {
	service := a.service
	a.route(post+mini+orderPath+paySuffix, buyerOnly, fulfillNoBody(func(actor commerce.User, r *http.Request) (any, error) {
		return service.PreparePay(actor, r.PathValue(resourceID), r.Header.Get(idempotencyHeader))
	}))
	for prefix, allow := range map[string]audience{mini: buyerOnly, staff: staffOnly} {
		a.route(get+prefix+orderPath+paySuffix, allow, fulfillRead(service.PaymentState))
		a.route(get+prefix+orderPath+parcelSuffix, allow, fulfillRead(service.Parcel))
	}
	a.route(post+mini+orderPath+cancelSuffix, buyerOnly, fulfillRead(service.CancelOrder))
	a.route(post+mini+orderPath+receiveSuffix, buyerOnly, fulfillRead(service.Receive))
	a.route(put+mini+orderPath+invoiceSuffix, buyerOnly, fulfillCommand(service.RequestInvoice))
	a.route(get+mini+messagesPath, buyerOnly, func(actor commerce.User, _ *http.Request) (any, error) { return service.BuyerMessages(actor) })
	a.route(post+mini+orderPath+caseListPath, buyerOnly, fulfillOnce(service.NewCase))
	a.route(get+mini+caseItemPath, buyerOnly, fulfillRead(service.CaseDetail))
	a.route(put+mini+caseItemPath+parcelSuffix, buyerOnly, fulfillCommand(service.ReturnParcel))
	a.route(post+staff+orderPath+noteSuffix, staffOnly, fulfillCommand(service.Followup))
	a.route(put+staff+shipmentPath, adminOnly, fulfillCommand(service.CorrectShipment))
	a.route(get+staff+caseListPath, adminOnly, func(actor commerce.User, _ *http.Request) (any, error) { return service.Cases(actor) })
	a.route(get+staff+caseItemPath, adminOnly, fulfillRead(service.CaseDetail))
	a.route(post+staff+caseItemPath+returnSuffix, adminOnly, fulfillCommand(service.RequestReturn))
	a.route(post+staff+caseItemPath+inspectSuffix, adminOnly, fulfillCommand(service.Inspect))
	a.route(post+staff+caseItemPath+refundSuffix, adminOnly, fulfillOnce(service.StartRefund))
	a.route(post+staff+caseItemPath+closeSuffix, adminOnly, fulfillCommand(service.CloseCase))
	a.route(put+staff+issueRoute, adminOnly, fulfillCommand(service.IssueInvoice))
	a.route(get+printRoute, staffOnly, fulfillRead(service.PrintCopy))
	return a.registerPaymentCallbacks()
}

const (
	platformPublicPath = "CAFE_MOCK_WECHAT_PUBLIC_KEY"
	platformSerial     = "CAFE_MOCK_WECHAT_SERIAL"
	merchantIdentity   = "CAFE_MOCK_WECHAT_MERCHANT_ID"
	appIdentity        = "CAFE_MOCK_WECHAT_APP_ID"
	callbackAPIKey     = "CAFE_MOCK_WECHAT_API_KEY"
	publicBlock        = "PUBLIC KEY"
)

// Never distribute a bundled test key. No callbacks are enabled for the
// standard, unconfigured local server, and partial configuration fails closed.
func (a *api) registerPaymentCallbacks() error {
	path := os.Getenv(platformPublicPath)
	cfg := wechatpay.Config{
		PlatformKeyID: os.Getenv(platformSerial),
		MerchantID:    os.Getenv(merchantIdentity),
		AppID:         os.Getenv(appIdentity),
		APIv3Key:      []byte(os.Getenv(callbackAPIKey)),
	}
	defer clear(cfg.APIv3Key)
	if path == "" && cfg.PlatformKeyID == "" && cfg.MerchantID == "" && cfg.AppID == "" && len(cfg.APIv3Key) == 0 {
		return nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return commerce.InvalidInput
	}
	block, extra := pem.Decode(raw)
	if block == nil || block.Type != publicBlock || len(extra) != 0 {
		return commerce.InvalidInput
	}
	public, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return commerce.InvalidInput
	}
	cfg.PublicKey, _ = public.(*rsa.PublicKey)
	handler, err := wechatpay.New(a.service, cfg)
	if err != nil {
		return err
	}
	a.mux.Handle(post+wechatpay.Path, handler)
	a.mux.Handle(post+wechatpay.RefundPath, handler)
	return nil
}
