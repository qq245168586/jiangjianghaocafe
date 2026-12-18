package commerce

import (
	"context"
	"path/filepath"
	"slices"
	"testing"
)

func orderManager(t *testing.T, s *Service) User {
	t.Helper()
	u, ok := s.User(OrderManagerID)
	if !ok || u.Role != OrderManager || u.Name == "" {
		t.Fatal("missing order manager")
	}
	return u
}

func TestOrderManagerSnapshotUpgrade(t *testing.T) {
	t.Setenv(testKeyEnv, randomKey(t))
	path := filepath.Join(t.TempDir(), "legacy.enc")
	open := func() *Service {
		t.Helper()
		s, err := OpenDemo(path)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	s := open()
	original, err := s.Submit(s.data.Users[BuyerID], "old-order", purchase(s.Products()[0], 1))
	if err != nil {
		t.Fatal(err)
	}
	// Reproduce an authenticated v1 snapshot from before this account existed.
	delete(s.data.Users, OrderManagerID)
	delete(s.data.Team.Workers, OrderManagerID)
	if err := s.save(s.data); err != nil {
		t.Fatal(err)
	}
	s = open()
	m := orderManager(t, s)
	u, epoch, ok := s.LoginUser(m.ID, "", true)
	if !ok || u != m || !s.SessionValid(u, epoch) {
		t.Fatal("upgraded account unavailable")
	}
	if order, err := s.Order(m, original.ID); err != nil || order.Status != Unpaid {
		t.Fatal("lost historical order", err)
	}
	w := s.data.Team.Workers[m.ID]
	w.Status = frozen
	s.data.Team.Workers[m.ID] = w
	if err := s.save(s.data); err != nil {
		t.Fatal(err)
	}
	s = open()
	if _, _, ok := s.LoginUser(m.ID, "", true); ok || s.SessionValid(m, epoch) {
		t.Fatal("restart reactivated frozen account")
	}
	if len(s.Orders(m)) != 0 {
		t.Fatal("frozen account retained visibility")
	}
	if _, err := s.Ship(m, "YR000086", Shipment{Carrier: "carrier", TrackingNo: "tracking"}); err != Forbidden {
		t.Fatal("stale identity shipped", err)
	}
}

func TestOrderManagerIsStaffButNeverSales(t *testing.T) {
	s, a := demo(t)
	m := orderManager(t, s)
	if list, err := s.Employees(a.admin); err != nil || !slices.Contains(list, m) {
		t.Fatal("not listed as employee", err)
	}
	if list, err := s.Salespeople(a.admin); err != nil || slices.Contains(list, m) || len(list) != 2 {
		t.Fatal("unexpected salespeople", err)
	}
	if _, err := s.Transfer(a.admin, "daylight", Transfer{SalesID: m.ID, Version: 1}); err != InvalidInput {
		t.Fatal("customer assigned to order manager", err)
	}
	if _, err := s.ResolveClientSales(a.buyer, m.ID); err != NotFound {
		t.Fatal("order manager resolved as seller", err)
	}
	const day = "2026-12-18"
	if rows, err := s.Reports(a.admin, day, day, ""); err != nil || len(rows) != 2 {
		t.Fatal("order manager in sales report", err)
	}
	if _, err := s.Reports(a.admin, day, day, m.ID); err != NotFound {
		t.Fatal("order manager accepted by sales filter", err)
	}
	denied := func(action string, err error) {
		t.Helper()
		if err != Forbidden {
			t.Errorf("%s returned %v", action, err)
		}
	}
	_, err := s.Customers(m)
	denied("customers", err)
	_, err = s.ClientDetail(m, "daylight")
	denied("client", err)
	_, err = s.Salespeople(m)
	denied("sales", err)
	_, err = s.Messages(m)
	denied("messages", err)
	_, err = s.Reports(m, day, day, "")
	denied("reports", err)
	_, err = s.Catalog(m)
	denied("catalog", err)
	_, err = s.BeginClientUpload(m, Upload{Kind: clientLicense})
	denied("upload", err)
	_, err = s.PrintCopy(m, "YR000086")
	denied("print", err)
	_, err = s.Followup(m, "YR000086", Note{})
	denied("followup", err)
	_, err = s.CorrectShipment(m, "YR000085", Correction{})
	denied("correction", err)
	_, err = s.PreparePay(m, "YR000086", "pay")
	denied("payment", err)
	_, err = s.Submit(m, "new", OrderRequest{})
	denied("order", err)
	_, err = s.Employees(m)
	denied("employees", err)
}

func TestOrderManagerDispatchGuards(t *testing.T) {
	s, a := demo(t)
	m := orderManager(t, s)
	p := s.Products()[0]
	o, err := s.Submit(a.buyer, "new", purchase(p, 3))
	if err != nil {
		t.Fatal(err)
	}
	if len(s.data.Inboxes[m.ID]) != 0 {
		t.Fatal("received sales notification")
	}
	in := Shipment{Carrier: "carrier", TrackingNo: "waybill"}
	partial := verified(o)
	partial.AmountFen--
	if err = s.Reconcile(context.Background(), partial, merchantID, o.ID); err != InvalidInput {
		t.Fatal("partial payment", err)
	}
	if _, err = s.Ship(m, o.ID, in); err != InvalidStatus {
		t.Fatal("unpaid dispatch", err)
	}
	if err = s.Reconcile(context.Background(), verified(o), merchantID, o.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Ship(m, o.ID, Shipment{}); err != InvalidInput {
		t.Fatal("blank shipping details", err)
	}
	req := ReturnRequest{Type: moneyOnly, Reason: "cancel", Items: []ReturnItem{{SKUID: p.ID, Quantity: 3}}}
	if _, err = s.NewCase(a.buyer, o.ID, "hold", req); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Ship(m, o.ID, in); err != InvalidStatus {
		t.Fatal("dispatched during active case", err)
	}
}

func TestOrderManagerConcurrentDispatch(t *testing.T) {
	s, a, o, _ := paidFixture(t)
	m := orderManager(t, s)
	before, _ := s.BuyerMessages(a.buyer)
	in := Shipment{Carrier: "carrier", TrackingNo: "waybill"}
	results := make(chan error, 2)
	for _, actor := range []User{m, a.admin} {
		go func() { _, err := s.Ship(actor, o.ID, in); results <- err }()
	}
	for range 2 {
		if err := <-results; err != nil {
			t.Fatal("idempotent shipment", err)
		}
	}
	if _, err := s.Ship(m, o.ID, Shipment{Carrier: in.Carrier, TrackingNo: "other"}); err != InvalidStatus {
		t.Fatal("changed waybill", err)
	}
	after, _ := s.BuyerMessages(a.buyer)
	if len(after) != len(before)+1 || after[0].OrderID != o.ID {
		t.Fatal("expected one notification")
	}
	history, _ := s.Audit(a.admin)
	n := 0
	for _, entry := range history {
		if entry.ResourceID == o.ID && entry.Action == "ship" {
			n++
		}
	}
	if n != 1 {
		t.Fatal("expected one shipment event", n)
	}
}
