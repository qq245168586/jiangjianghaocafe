package commerce

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

func TestMockPaymentCannotSettleOrOversell(t *testing.T) {
	s, a := demo(t)
	p := s.Products()[0]
	o, err := s.Submit(a.buyer, "try", purchase(p, 3))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.PreparePay(a.sales, o.ID, "payment"); err != Forbidden {
		t.Fatal("employee entered checkout")
	}
	if _, err = s.PreparePay(a.buyer, o.ID, ""); err != InvalidInput {
		t.Fatal("missing key")
	}
	first, err := s.PreparePay(a.buyer, o.ID, "payment")
	if err != nil || first.Package == "" || first.SignType != "MOCK" {
		t.Fatal("mock payment setup", err)
	}
	second, err := s.PreparePay(a.buyer, o.ID, "same-order")
	if err != nil || first != second {
		t.Fatal("another payment intent")
	}
	state, err := s.PaymentState(a.admin, o.ID)
	if err != nil || state.PaidFen != 0 || state.PaidAt != nil || state.Status != Unpaid {
		t.Fatal("prepay is not settlement")
	}
	if _, err = s.CancelOrder(a.buyer, o.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CancelOrder(a.buyer, o.ID); err != InvalidStatus {
		t.Fatal("cancel replay", err)
	}
	if err = s.Reconcile(context.Background(), verified(o), merchantID, o.ID); err != InvalidStatus {
		t.Fatal("payment accepted after cancellation", err)
	}
	if s.Products()[0].Available != p.Available {
		t.Fatal("stock not released exactly once")
	}
	next, err := s.Submit(a.buyer, "other", purchase(p, 2))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.PreparePay(a.buyer, next.ID, "payment"); err != IdempotencyConflict {
		t.Fatal("payment key reused across orders")
	}
}

func paidFixture(t *testing.T) (*Service, actors, Order, Product) {
	t.Helper()
	s, a := demo(t)
	p := s.Products()[0]
	order, err := s.Submit(a.buyer, "submit", purchase(p, 3))
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Reconcile(context.Background(), verified(order), merchantID, order.ID); err != nil {
		t.Fatal(err)
	}
	return s, a, order, p
}

func TestReturnWindowInspectionAndProof(t *testing.T) {
	s, a, o, p := paidFixture(t)
	body := ReturnRequest{Type: merchandiseReturn, Reason: "damaged", Items: []ReturnItem{{SKUID: p.ID, Quantity: 2}}}
	if _, err := s.NewCase(a.buyer, o.ID, "return", body); err != InvalidStatus {
		t.Fatal("pre-dispatch return")
	}
	outbound := Shipment{Carrier: "carrier", TrackingNo: "track"}
	if _, err := s.Ship(a.admin, o.ID, outbound); err != nil {
		t.Fatal(err)
	}
	c, err := s.NewCase(a.buyer, o.ID, "return", body)
	if err != nil || c.RequestedFen != 2*p.PriceFen {
		t.Fatal(c, err)
	}
	c.Items[0].Quantity = 8
	again, err := s.NewCase(a.buyer, o.ID, "return", body)
	if err != nil || again.ID != c.ID || again.Items[0].Quantity != 2 {
		t.Fatal("case replay")
	}
	if _, err = s.NewCase(a.buyer, o.ID, "excess", body); err != InvalidStatus {
		t.Fatal("returned more than sold")
	}
	if _, err = s.CaseDetail(a.sales, c.ID); err != Forbidden {
		t.Fatal("employee accessed customer case")
	}
	if _, err = s.RequestReturn(a.admin, c.ID, Note{Note: "send to the warehouse"}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.ReturnParcel(a.buyer, c.ID, Shipment{Carrier: "carrier", TrackingNo: "back"}); err != nil {
		t.Fatal(err)
	}
	at := s.now().Add(autoReceiptDelay + time.Hour)
	s.now = func() time.Time { return at }
	if err = s.AutoReceive(); err != nil {
		t.Fatal(err)
	}
	pending, err := s.Order(a.admin, o.ID)
	if err != nil || pending.Status != Shipped {
		t.Fatal("receipt while after-sale open")
	}
	invalid := Inspection{Version: 3, Restock: []ReturnItem{{SKUID: p.ID, Quantity: 3}}}
	if _, err = s.Inspect(a.admin, c.ID, invalid); err != InvalidInput {
		t.Fatal("excess restock")
	}
	valid := Inspection{Version: 3, Restock: []ReturnItem{{SKUID: p.ID, Quantity: 1}}}
	if _, err = s.Inspect(a.admin, c.ID, valid); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Inspect(a.admin, c.ID, valid); err != InvalidStatus {
		t.Fatal("duplicate inspection")
	}
	if s.Products()[0].Available != p.Available-2 {
		t.Fatal("restocked non-resalable products")
	}
	if _, err = s.StartRefund(a.admin, c.ID, "refund", Refund{Version: 4, Proof: "invalid"}); err != Forbidden {
		t.Fatal("refund missing proof")
	}
	if _, err = s.CloseCase(a.admin, c.ID, Reason{Version: 4, Reason: "try again"}); err != InvalidStatus {
		t.Fatal("released a restocked claim")
	}
}

func TestCompletionAndWindow(t *testing.T) {
	s, a, o, p := paidFixture(t)
	if _, err := s.Ship(a.admin, o.ID, Shipment{Carrier: "carrier", TrackingNo: "track"}); err != nil {
		t.Fatal(err)
	}
	now := s.now().Add(autoReceiptDelay)
	s.now = func() time.Time { return now }
	if err := s.AutoReceive(); err != nil {
		t.Fatal(err)
	}
	before, _ := s.BuyerMessages(a.buyer)
	if err := s.AutoReceive(); err != nil {
		t.Fatal(err)
	}
	after, _ := s.BuyerMessages(a.buyer)
	row, err := s.Order(a.buyer, o.ID)
	if err != nil || row.Status != Completed || len(before) != len(after) {
		t.Fatal("receipt not idempotent")
	}
	now = now.Add(afterSaleWindow + time.Second)
	req := ReturnRequest{Type: moneyOnly, Reason: "late", Items: []ReturnItem{{SKUID: p.ID, Quantity: 1}}}
	if _, err = s.NewCase(a.buyer, o.ID, "case", req); err != InvalidStatus {
		t.Fatal("late case")
	}
}

func TestConcurrentPreShipmentRefundSettlement(t *testing.T) {
	s, a, o, p := paidFixture(t)
	req := ReturnRequest{Type: moneyOnly, Reason: "cancel", Items: []ReturnItem{{SKUID: p.ID, Quantity: 3}}}
	c, err := s.NewCase(a.buyer, o.ID, "pre-dispatch", req)
	if err != nil {
		t.Fatal(err)
	}
	// Start at the internal channel handoff to isolate settlement and rollback
	// from the HTTP step-up workflow.
	row := s.data.Fulfillment.Cases[c.ID]
	row.Case.Status = refunding
	s.data.Fulfillment.Cases[c.ID] = row
	s.data.Fulfillment.Refunds = map[string]RefundRecord{"ref": {OrderID: o.ID, CaseID: c.ID, AmountFen: o.TotalFen}}
	v := VerifiedRefund{ID: "ref", ProviderID: "provider", TransactionID: verified(o).TransactionID, MerchantID: merchantID, OrderID: o.ID, Currency: CNY, TotalFen: o.TotalFen, RefundFen: o.TotalFen}
	for _, mutate := range []func(*VerifiedRefund){
		func(b *VerifiedRefund) { b.ID = "not-found" },
		func(b *VerifiedRefund) { b.OrderID = "other" },
		func(b *VerifiedRefund) { b.TransactionID = "other" },
		func(b *VerifiedRefund) { b.MerchantID = "other" },
		func(b *VerifiedRefund) { b.TotalFen++ },
		func(b *VerifiedRefund) { b.Currency = "EUR" },
		func(b *VerifiedRefund) { b.RefundFen-- },
	} {
		bad := v
		mutate(&bad)
		if err = s.SettleRefund(bad); err == nil {
			t.Fatal("wrong settlement accepted")
		}
	}
	persist := s.save
	s.save = func(state) error { return errors.New("test write failure") }
	if err = s.SettleRefund(v); err != InternalError {
		t.Fatal("persistence error lost")
	}
	if s.Products()[0].Available != p.Available-3 {
		t.Fatal("rollback leaked stock")
	}
	s.save = persist
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.SettleRefund(v); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if s.Products()[0].Available != p.Available {
		t.Fatal("refund replay inflated stock")
	}
	closed, err := s.Order(a.buyer, o.ID)
	if err != nil || closed.Status != Closed {
		t.Fatal("still shippable")
	}
	v.ProviderID = "changed"
	if err = s.SettleRefund(v); err != IdempotencyConflict {
		t.Fatal("changed settlement accepted")
	}
}
