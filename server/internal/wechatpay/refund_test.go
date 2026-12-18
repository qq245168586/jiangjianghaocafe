package wechatpay

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"testing"

	"yuroast.local/server/internal/commerce"
)

func TestRefundBoundaryAndSingleRestock(t *testing.T) {
	var secret [16]byte
	if _, err := rand.Read(secret[:]); err != nil {
		t.Fatal(err)
	}
	otp := base64.StdEncoding.EncodeToString(secret[:])
	t.Setenv("CAFE_MOCK_OTP", otp)
	f, service, buyer, o := fixture(t)
	staff, _ := service.User(commerce.AdminID)
	h, err := New(service, Config{MerchantID: merchantID, AppID: appID, PlatformKeyID: publicID, PublicKey: &f.private.PublicKey, APIv3Key: f.key})
	if err != nil {
		t.Fatal(err)
	}
	post := func(path string, raw []byte, headers http.Header, want int) {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, "https://localhost"+path, bytes.NewReader(raw))
		r.Header = headers.Clone()
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want || w.Body.Len() != 0 {
			t.Fatalf("status %d, expected %d", w.Code, want)
		}
	}
	raw, hdr := f.transaction(t, o, "")
	post(RefundPath, raw, hdr, http.StatusBadRequest)
	post(route, raw, hdr, http.StatusNoContent)
	body := commerce.ReturnRequest{Type: "REFUND", Reason: "not needed", Items: []commerce.ReturnItem{{SKUID: o.Items[0].SKUID, Quantity: 1}}}
	claim, err := service.NewCase(buyer, o.ID, "customer-key", body)
	if err != nil {
		t.Fatal(err)
	}
	verify, err := service.Challenge(staff, "13800001001", commerce.StepUp)
	if err != nil {
		t.Fatal(err)
	}
	grant, err := service.Verify(staff, verify.ID, otp)
	if err != nil {
		t.Fatal(err)
	}
	input := commerce.Refund{Version: claim.Version, Proof: grant.Proof}
	receipt, err := service.StartRefund(staff, claim.ID, "admin-key", input)
	if err != nil {
		t.Fatal(err)
	}
	replay, err := service.StartRefund(staff, claim.ID, "admin-key", input)
	if err != nil || replay != receipt {
		t.Fatal("refund submission not idempotent")
	}
	if _, err = service.StartRefund(staff, claim.ID, "another", input); err == nil {
		t.Fatal("second refund allowed")
	}
	stock := service.Products()[0].Available
	for _, variation := range []string{"wrong-app", "wrong-sum", "wrong-out-no", "wrong-currency", "wrong-order", "wrong-merchant", "wrong-trade", "wrong-event", "not-refunded", "damaged-ciphertext", "forged-signature", "stale", "valid"} {
		t.Run(variation, func(t *testing.T) {
			amount := map[string]any{"total": o.TotalFen, "refund": o.TotalFen, "currency": "CNY"}
			detail := map[string]any{"mchid": merchantID, "out_trade_no": o.ID, "transaction_id": "tx-1", "out_refund_no": receipt.ID, "refund_id": "wx-test-id", "refund_status": "SUCCESS", "amount": amount}
			kind := "REFUND.SUCCESS"
			switch variation {
			case "wrong-app":
				detail["appid"] = "other"
			case "wrong-sum":
				amount["refund"] = o.TotalFen - 1
			case "wrong-out-no":
				detail["out_refund_no"] = "other"
			case "wrong-order":
				detail["out_trade_no"] = "other"
			case "wrong-currency":
				amount["currency"] = "EUR"
			case "wrong-merchant":
				detail["mchid"] = "other"
			case "wrong-trade":
				detail["transaction_id"] = "other"
			case "wrong-event":
				kind = "TRANSACTION.SUCCESS"
			case "not-refunded":
				detail["refund_status"] = "PROCESSING"
			}
			buf, headers := f.envelope(t, detail, kind, "refund", variation)
			if variation != "valid" {
				post(RefundPath, buf, headers, http.StatusBadRequest)
				if service.Products()[0].Available != stock {
					t.Fatal("rejected case changed inventory")
				}
				return
			}
			post(Path, buf, headers, http.StatusBadRequest)
			for range 2 {
				post(RefundPath, buf, headers, http.StatusNoContent)
			}
			result, err := service.CaseDetail(buyer, claim.ID)
			if err != nil || result.Status != "REFUNDED" || service.Products()[0].Available != stock+1 {
				t.Fatal("failed settlement", err)
			}
			final, err := service.Order(buyer, o.ID)
			if err != nil || final.Status != commerce.Closed {
				t.Fatal("failed order closure")
			}
		})
	}
}
