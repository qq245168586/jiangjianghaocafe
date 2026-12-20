package commerce

import (
	"context"
	"testing"
)

func TestProductVersionCompatibility(t *testing.T) {
	s, a := demo(t)
	in := Bean{Name: "Legacy", Category: "SOE"}
	legacy, err := s.CreateBean(a.admin, in)
	if err != nil {
		t.Fatal(err)
	}
	in.Name = "Legacy edit"
	if edited, err := s.UpdateBean(a.admin, legacy.ID, in); err != nil || edited.Bean.Version != 2 {
		t.Fatal("legacy client can no longer update a legacy coffee", err)
	}
	managed, err := s.CreateBean(a.admin, draftWithSpec(coffeeCategory, nil))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.UpdateBean(a.admin, managed.ID, in); err != InvalidInput {
		t.Fatal("omitting the category bypassed a managed SKU's version check", err)
	}
	in.Version = managed.Bean.Version
	if _, err := s.UpdateBean(a.admin, managed.ID, in); err != nil {
		t.Fatal("versioned legacy input rejected", err)
	}
	if _, err := s.UpdateBean(a.admin, managed.ID, in); err != InvalidStatus {
		t.Fatal("stale version", err)
	}
}

func TestUnlimitedLegacyThresholdRead(t *testing.T) {
	s, a := demo(t)
	_, p := publishGear(t, s, a, nil)
	row := s.data.Catalog.Specs[p.ID]
	row.Spec.Threshold = 5 // Pre-upgrade data.
	s.data.Catalog.Specs[p.ID] = row
	if got := boundarySKU(t, s, a.admin, p.ID); got.Threshold != 0 || !got.Unlimited {
		t.Fatal("stale warning threshold on legacy unlimited stock")
	}
}

func paidGear(t *testing.T, s *Service, a actors, p Product, key string, count int) Order {
	t.Helper()
	o, err := s.Submit(a.buyer, key, purchase(p, count))
	if err != nil {
		t.Fatal(err)
	}
	channel := verified(o)
	channel.TransactionID = o.ID
	if err := s.Reconcile(context.Background(), channel, merchantID, o.ID); err != nil {
		t.Fatal(err)
	}
	return o
}

func TestInspectionProtectsPendingRefundCapacity(t *testing.T) {
	s, a := demo(t)
	_, p := publishGear(t, s, a, stockCount(10))
	shipped := paidGear(t, s, a, p, "shipped", 1)
	if _, err := s.Ship(a.admin, shipped.ID, Shipment{Carrier: "carrier", TrackingNo: "tracking"}); err != nil {
		t.Fatal(err)
	}
	pending := paidGear(t, s, a, p, "pending", 3)
	if _, err := s.AdjustStock(a.admin, p.ID, "at-limit", InventoryChange{Version: 1, Reason: "receipt", QuantityDelta: maxShelfBags - 9}); err != nil {
		t.Fatal("exact capacity must be allowed", err)
	}
	req := ReturnRequest{Type: merchandiseReturn, Reason: "wrong item", Items: []ReturnItem{{SKUID: p.ID, Quantity: 1}}}
	c, err := s.NewCase(a.buyer, shipped.ID, "return", req)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.RequestReturn(a.admin, c.ID, Note{Note: "please return"}); err != nil {
		t.Fatal(err)
	}
	ret, err := s.ReturnParcel(a.buyer, c.ID, Shipment{Carrier: "carrier", TrackingNo: "return"})
	if err != nil {
		t.Fatal(err)
	}
	inspect := Inspection{Version: ret.Version, Restock: req.Items}
	if _, err := s.Inspect(a.admin, c.ID, inspect); err != InvalidStatus {
		t.Fatal("inspected return took space reserved for pending paid goods", err)
	}
	if _, err := s.Ship(a.admin, pending.ID, Shipment{Carrier: "carrier", TrackingNo: "second"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Inspect(a.admin, c.ID, inspect); err != nil {
		t.Fatal("dispatch must release capacity for inspected merchandise", err)
	}
	if got := boundarySKU(t, s, a.admin, p.ID); got.Available != maxShelfBags-2 {
		t.Fatal("inspection changed stock more than once")
	}
}

func TestRefundAtLegacyOverCapacity(t *testing.T) {
	s, a := demo(t)
	_, p := publishGear(t, s, a, stockCount(10))
	o := paidGear(t, s, a, p, "paid", 3)
	// Reproduce a snapshot already carrying an excessive stock adjustment.
	limit, _ := s.data.product(p.ID)
	limit.Available = maxShelfBags - 1
	claim, err := s.NewCase(a.buyer, o.ID, "refund", ReturnRequest{Type: moneyOnly, Reason: "cancel", Items: []ReturnItem{{SKUID: p.ID, Quantity: 3}}})
	if err != nil {
		t.Fatal(err)
	}
	s.otp = newID()
	challenge, err := s.Challenge(a.admin, s.data.Team.Workers[a.admin.ID].Mobile, StepUp)
	if err != nil {
		t.Fatal(err)
	}
	proof, err := s.Verify(a.admin, challenge.ID, s.otp)
	if err != nil {
		t.Fatal(err)
	}
	ref, err := s.StartRefund(a.admin, claim.ID, "request", Refund{Version: claim.Version, Proof: proof.Proof})
	if err != nil {
		t.Fatal(err)
	}
	before, _ := s.Movements(a.admin, p.ID)
	event := VerifiedRefund{ID: ref.ID, ProviderID: "channel", TransactionID: o.ID,
		MerchantID: merchantID, OrderID: o.ID, Currency: CNY, TotalFen: o.TotalFen, RefundFen: o.TotalFen}
	for range 2 {
		if err := s.SettleRefund(event); err != nil {
			t.Fatal("over-capacity legacy stock blocked verified refund", err)
		}
	}
	ledger, err := s.Movements(a.admin, p.ID)
	if err != nil || len(ledger) != len(before)+2 || ledger[0].QuantityDelta != -2 || ledger[0].Reason != "OVERFLOW_PENDING_COUNT" ||
		ledger[1].QuantityDelta != 3 || ledger[1].Reason != restockUnshipped {
		t.Fatal("expected one full return and one auditable overflow movement", err)
	}
	if got := boundarySKU(t, s, a.admin, p.ID); got.Available != maxShelfBags {
		t.Fatal("incorrect saleable stock after legacy refund", got.Available)
	}
	if got, err := s.Order(a.buyer, o.ID); err != nil || got.Status != Closed {
		t.Fatal("unshipped order did not close", err)
	}
}
