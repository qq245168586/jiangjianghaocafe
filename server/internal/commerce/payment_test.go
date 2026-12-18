package commerce

import (
	"context"
	"errors"
	"testing"
)

const merchantID = "sample-merchant"

type testChannel struct {
	Receipt
	err error
}

func (f testChannel) Lookup(context.Context, string) (Receipt, error) { return f.Receipt, f.err }

func verified(o Order) testChannel {
	return testChannel{Receipt: Receipt{
		OrderID: o.ID, TransactionID: "tx-1", MerchantID: merchantID, Currency: CNY, AmountFen: o.TotalFen, Success: true,
	}}
}

func TestAutomaticPaymentAndShipment(t *testing.T) {
	ctx := context.Background()
	s, a := demo(t)
	p := s.Products()[0]
	o, err := s.Submit(a.buyer, "first", purchase(p, 2))
	if err != nil {
		t.Fatal(err)
	}
	shipment := Shipment{Carrier: "carrier", TrackingNo: "waybill"}
	for _, change := range []func(*testChannel){
		func(c *testChannel) { c.err = errors.New("unknown") },
		func(c *testChannel) { c.AmountFen-- },
		func(c *testChannel) { c.AmountFen++ },
		func(c *testChannel) { c.Currency = "USD" },
		func(c *testChannel) { c.Success = false },
		func(c *testChannel) { c.MerchantID += "-other" },
		func(c *testChannel) { c.OrderID += "-other" },
		func(c *testChannel) { c.TransactionID = "" },
	} {
		bad := verified(o)
		change(&bad)
		if err := s.Reconcile(ctx, bad, merchantID, o.ID); err == nil {
			t.Fatal("invalid payment accepted")
		}
		if _, err := s.Ship(a.admin, o.ID, shipment); err != InvalidStatus {
			t.Fatal("unpaid shipment", err)
		}
		row, _ := s.Order(a.buyer, o.ID)
		if row.Status != Unpaid || len(s.data.Payments) != 0 {
			t.Fatal("invalid payment changed order")
		}
	}
	for range 2 {
		if err := s.Reconcile(ctx, verified(o), merchantID, o.ID); err != nil {
			t.Fatal(err)
		}
	}
	row, _ := s.Order(a.buyer, o.ID)
	if row.Status != ToShip || len(s.data.Payments) != 1 || s.Products()[0].Available != p.Available-2 {
		t.Fatal("invalid settlement")
	}
	for _, actor := range []User{a.buyer, a.sales} {
		if _, err := s.Ship(actor, o.ID, shipment); err != Forbidden {
			t.Fatal("non-admin shipped", err)
		}
	}
	for range 2 {
		sent, err := s.Ship(a.admin, o.ID, shipment)
		if err != nil || sent.Status != Shipped || sent.Shipment != shipment {
			t.Fatal("shipment replay", err)
		}
	}
	if err := s.Reconcile(ctx, verified(o), merchantID, o.ID); err != nil {
		t.Fatal("replay after shipping", err)
	}
	shipment.TrackingNo += "-changed"
	if _, err := s.Ship(a.admin, o.ID, shipment); err != InvalidStatus {
		t.Fatal("shipment overwritten", err)
	}
	other, err := s.Submit(a.buyer, "other", purchase(p, 2))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Reconcile(ctx, verified(other), merchantID, other.ID); err != IdempotencyConflict {
		t.Fatal("transaction reused", err)
	}
}
