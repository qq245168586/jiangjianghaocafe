package commerce

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

type actors struct {
	admin, sales, buyer User
}

func demo(t *testing.T) (*Service, actors) {
	t.Helper()
	s, err := OpenDemo("")
	if err != nil {
		t.Fatal(err)
	}
	return s, actors{
		admin: s.data.Users[AdminID],
		sales: s.data.Users[SalesID],
		buyer: s.data.Users[BuyerID],
	}
}

func purchase(p Product, quantity int) OrderRequest {
	return OrderRequest{CustomerVersion: 1, Items: []LineRequest{{SKUID: p.ID, Quantity: quantity, ExpectedPriceFen: p.PriceFen}}}
}

func TestSubmitAtomicPricingAndIdempotency(t *testing.T) {
	s, a := demo(t)
	p := s.Products()
	req := purchase(p[0], 6)
	req.Items = append(req.Items, purchase(p[1], 4).Items...)
	for _, actor := range []User{a.admin, a.sales} {
		if _, err := s.Submit(actor, "private", req); err != Forbidden {
			t.Fatalf("staff submit: %v", err)
		}
	}
	if _, err := s.Submit(a.buyer, "", req); err != InvalidInput {
		t.Fatalf("missing key: %v", err)
	}
	req.Items[1].ExpectedPriceFen++
	if _, err := s.Submit(a.buyer, "a", req); err != PriceChanged {
		t.Fatalf("stale price: %v", err)
	}
	req.Items[1].ExpectedPriceFen--
	req.Items[1].Quantity += p[1].Available
	if _, err := s.Submit(a.buyer, "a", req); err != InsufficientStock {
		t.Fatalf("short stock: %v", err)
	}
	if s.Products()[0].Available != p[0].Available {
		t.Fatal("failed item partially reserved inventory")
	}
	req.Items[1].Quantity -= p[1].Available
	o, err := s.Submit(a.buyer, "a", req)
	if err != nil || o.TotalFen != 152000 || o.Status != Unpaid || o.SalesID != a.sales.ID {
		t.Fatalf("order: %+v %v", o, err)
	}
	o.Items[0].Quantity = -1
	again, err := s.Submit(a.buyer, "a", req)
	if err != nil || again.ID != o.ID || again.Items[0].Quantity != 6 {
		t.Fatalf("replay: %+v %v", again, err)
	}
	req.Items[0].Quantity++
	if _, err := s.Submit(a.buyer, "a", req); err != IdempotencyConflict {
		t.Fatalf("reuse key: %v", err)
	}
	if s.Products()[0].Available != p[0].Available-6 || s.Products()[1].Available != p[1].Available-4 {
		t.Fatal("wrong reservation")
	}
}

func TestConcurrentSubmitAndLastUnit(t *testing.T) {
	for _, sameKey := range []bool{true, false} {
		s, a := demo(t)
		p := s.Products()[0]
		req := purchase(p, p.Available)
		before := len(s.Orders(a.admin))
		beforeAdmin, _ := s.Messages(a.admin)
		beforeSales, _ := s.Messages(a.sales)
		var group sync.WaitGroup
		for i := 0; i < 20; i++ {
			group.Add(1)
			go func() {
				defer group.Done()
				key := "single"
				if !sameKey {
					key = fmt.Sprint(i)
				}
				_, err := s.Submit(a.buyer, key, req)
				if err != nil && (sameKey || err != InsufficientStock) {
					t.Errorf("submit: %v", err)
				}
			}()
		}
		group.Wait()
		afterAdmin, _ := s.Messages(a.admin)
		afterSales, _ := s.Messages(a.sales)
		if len(s.Orders(a.admin)) != before+1 || s.Products()[0].Available != 0 ||
			len(afterAdmin) != len(beforeAdmin)+1 || len(afterSales) != len(beforeSales)+1 ||
			afterSales[0].OrderID != afterAdmin[0].OrderID {
			t.Fatal("inventory, submission and notifications must be committed once")
		}
	}
}

func TestOrderExpiry(t *testing.T) {
	s, a := demo(t)
	now := s.now()
	s.now = func() time.Time { return now }
	p := s.Products()[0]
	req := purchase(p, 2)
	req.Items = append(req.Items, req.Items[0])
	o, err := s.Submit(a.buyer, "retry", req)
	if err != nil || len(o.Items) != 1 || o.Items[0].Quantity != 4 {
		t.Fatal(o, err)
	}
	now = now.Add(reservationTTL - time.Second)
	if err := s.ExpireDemo(); err != nil || s.Products()[0].Available != p.Available-4 {
		t.Fatal("premature expiry", err)
	}
	now = now.Add(time.Second)
	for range 2 {
		if err := s.ExpireDemo(); err != nil {
			t.Fatal(err)
		}
	}
	closed, err := s.Submit(a.buyer, "retry", req)
	if err != nil || closed.ID != o.ID || closed.Status != Closed || s.Products()[0].Available != p.Available {
		t.Fatal("expiry", closed, err)
	}
	if err := s.Reconcile(context.Background(), verified(o), merchantID, o.ID); err != InvalidStatus {
		t.Fatal("late payment accepted", err)
	}
}

func TestSnapshotRestartAndFailedPersistence(t *testing.T) {
	t.Setenv(testKeyEnv, randomKey(t))
	path := filepath.Join(t.TempDir(), "db", "data.json")
	s, err := OpenDemo(path)
	if err != nil {
		t.Fatal(err)
	}
	buyer := s.data.Users[BuyerID]
	p := s.Products()[0]
	req := purchase(p, 1)
	o, err := s.Submit(buyer, "r", req)
	if err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("unexpected snapshot permissions", err)
	}
	restored, err := OpenDemo(path)
	if err != nil {
		t.Fatal(err)
	}
	replay, err := restored.Submit(buyer, "r", req)
	if err != nil || replay.ID != o.ID || restored.Products()[0].Available != p.Available-1 {
		t.Fatal("restart", err)
	}
	restored.save = func(state) error { return errors.New("full disk") }
	if _, err := restored.Submit(buyer, "new", req); err != InternalError {
		t.Fatal("expected persistence error", err)
	}
	if restored.Products()[0].Available != p.Available-1 {
		t.Fatal("mutated despite save failure")
	}
	if err := os.WriteFile(path, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := OpenDemo(path); err == nil {
		t.Fatal("silently overwrote corrupt state")
	}
}

func TestVisibilityAndTransfer(t *testing.T) {
	s, a := demo(t)
	customer, err := s.Customer(a.buyer)
	if err != nil || customer.SalesID != a.sales.ID {
		t.Fatal(err)
	}
	visible, _ := s.Customers(a.sales)
	for _, c := range visible {
		if c.SalesID != a.sales.ID || !strings.Contains(c.Phone, redacted) || c.Address != redacted {
			t.Fatal("sensitive list data")
		}
	}
	for _, o := range s.Orders(a.admin) {
		if o.SalesID == a.sales.ID {
			continue
		}
		for _, actor := range []User{a.buyer, a.sales} {
			if _, err := s.Order(actor, o.ID); err != NotFound {
				t.Fatalf("cross-scope access: %v", err)
			}
		}
	}
	req := purchase(s.Products()[0], 1)
	previous, err := s.Submit(a.buyer, "first", req)
	if err != nil {
		t.Fatal(err)
	}
	change := Transfer{SalesID: a.admin.ID, Version: customer.Version}
	if _, err := s.Transfer(a.sales, customer.ID, change); err != Forbidden {
		t.Fatal("sales transfer", err)
	}
	updated, err := s.Transfer(a.admin, customer.ID, change)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Transfer(a.admin, customer.ID, change); err != CustomerChanged {
		t.Fatal("stale transfer", err)
	}
	if _, err := s.Submit(a.buyer, "second", req); err != CustomerChanged {
		t.Fatal("stale checkout", err)
	}
	beforeAdmin, _ := s.Messages(a.admin)
	beforeSales, _ := s.Messages(a.sales)
	req.CustomerVersion = updated.Version
	next, err := s.Submit(a.buyer, "second", req)
	if err != nil || next.SalesID != a.admin.ID {
		t.Fatal(err)
	}
	afterAdmin, _ := s.Messages(a.admin)
	afterSales, _ := s.Messages(a.sales)
	if len(afterAdmin) != len(beforeAdmin)+1 || len(afterSales) != len(beforeSales) {
		t.Fatal("wrong recipients")
	}
	if _, err := s.Order(a.sales, next.ID); err != NotFound {
		t.Fatal("previous seller can see new order")
	}
	old, err := s.Order(a.sales, previous.ID)
	if err != nil || old.SalesID != a.sales.ID {
		t.Fatal("historical owner changed", err)
	}
}

func TestConcurrentRegistration(t *testing.T) {
	s, a := demo(t)
	input := Registration{Type: SoleTrader, Name: "fixture", CreditCode: "92330102MA0YU00041", LicenseRef: "demo", Contact: "AB", Phone: "13800000000", Address: "12345"}
	if _, err := s.Register(a.sales, input); err != InvalidInput {
		t.Fatal("missing operator", err)
	}
	input.OperatorName = "fixture"
	input.SalesID = a.admin.ID
	if _, err := s.Register(a.sales, input); err != Forbidden {
		t.Fatal("sales specified different owner", err)
	}
	input.SalesID = ""
	start := len(s.data.Customers)
	var wg sync.WaitGroup
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			entry := input
			user := a.sales
			if i%2 == 0 {
				user = a.admin
				entry.Type = Company
				entry.CreditCode = "９２３３０１０２ ma0yu00041"
			}
			entry.Name = fmt.Sprint(i)
			created, err := s.Register(user, entry)
			if err != nil && err != DuplicateCustomer {
				t.Error(err)
			}
			if err == nil && created.SalesID != user.ID {
				t.Error("wrong owner")
			}
		}()
	}
	wg.Wait()
	if len(s.data.Customers) != start+1 {
		t.Fatal("duplicate account")
	}
}
