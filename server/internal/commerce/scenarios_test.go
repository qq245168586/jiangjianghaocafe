package commerce

import (
	"testing"
	"time"
)

func TestMockScenariosRequireOptInAndReserveUntilExpiry(t *testing.T) {
	t.Setenv("CAFE_MOCK_SCENARIOS", "true")
	base, _ := demo(t)
	stock, ok := base.data.product("bourbon")
	if !ok || len(base.data.Orders) != 3 {
		t.Fatal("default fixtures changed without explicit opt-in")
	}
	t.Setenv("CAFE_MOCK_SCENARIOS", "1")
	s, a := demo(t)
	pending, err := s.Order(a.buyer, "YR000088")
	if err != nil || pending.Status != Unpaid {
		t.Fatalf("missing unpaid order: %v", err)
	}
	check := func(at time.Time, want Status, held int, deltas ...int) {
		t.Helper()
		s.now = func() time.Time { return at }
		if err := s.ExpireDemo(); err != nil {
			t.Fatal(err)
		}
		product, _ := s.data.product(stock.ID)
		if product.Available != stock.Available-held || s.data.lockedBags(stock.ID) != held {
			t.Fatalf("available %d, expected %d held", product.Available, held)
		}
		history, err := s.Movements(a.admin, stock.ID)
		if err != nil || len(history) != len(deltas) {
			t.Fatalf("unexpected reservation ledger: %+v, %v", history, err)
		}
		for i, delta := range deltas {
			if history[i].QuantityDelta != delta {
				t.Fatalf("expected movement %d, got %+v", delta, history[i])
			}
		}
		pay, err := s.PaymentState(a.buyer, pending.ID)
		if err != nil || pay.Status != want || pay.PaidAt != nil || pay.PaidFen != 0 {
			t.Fatalf("payment state: %+v, %v", pay, err)
		}
	}
	expires := pending.CreatedAt.Add(reservationTTL)
	check(expires.Add(-time.Second), Unpaid, 2, -2)
	check(expires, Closed, 0, 2, -2)
	check(expires.Add(time.Hour), Closed, 0, 2, -2)
}

func TestMockScenariosOnlySettledOrdersCountAsPaid(t *testing.T) {
	t.Setenv("CAFE_MOCK_SCENARIOS", "1")
	t.Setenv("CAFE_MOCK_WECHAT_MERCHANT_ID", "fixture-merchant")
	s, a := demo(t)
	want := map[string]Status{
		"YR000086": ToShip, "YR000088": Unpaid, "YR000089": Shipped, "YR000090": Completed, "YR000092": Closed,
	}
	if len(s.Orders(a.buyer)) != len(want) || len(s.Orders(a.admin)) != 8 || len(s.data.Payments) != 6 {
		t.Fatal("unexpected buyer, administrator or paid fixture count")
	}
	for id, status := range want {
		pay, err := s.PaymentState(a.buyer, id)
		paid := status != Unpaid && status != Closed
		_, receipt := s.data.Payments["mock-"+id]
		if err != nil || pay.Status != status || (pay.PaidAt != nil) != paid || (pay.PaidFen > 0) != paid || receipt != paid {
			t.Fatalf("unexpected receipt or payment state for %s: %+v, %v", id, pay, err)
		}
	}
	for _, id := range []string{"YR000090", "YR000091"} {
		row := s.data.Orders[id]
		at := s.data.Fulfillment.CompletedAt[id]
		if row.Order.Status != Completed || row.Order.TrackingNo == "" || row.ShippedAt.IsZero() || !at.After(row.ShippedAt) || at.After(s.now()) {
			t.Fatalf("incomplete shipment history for %s", id)
		}
	}
	now := s.now().In(salesZone)
	rows, err := s.Reports(a.sales, now.AddDate(0, 0, -30).Format(time.DateOnly), now.Format(time.DateOnly), "")
	var expected int64
	for _, id := range []string{"YR000086", "YR000089", "YR000090", "YR000091"} {
		expected += s.data.Orders[id].Order.TotalFen
	}
	if err != nil || len(rows) != 1 || rows[0].Placed != 6 || rows[0].PaidOrders != 4 || rows[0].NetFen != expected {
		t.Fatalf("unsettled sales counted as paid: %+v, %v", rows, err)
	}
}
