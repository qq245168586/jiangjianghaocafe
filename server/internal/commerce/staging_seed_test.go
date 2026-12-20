package commerce

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"reflect"
	"slices"
	"sync"
	"testing"
	"time"
)

func TestSeedShowcasePreservesAndExtendsCatalog(t *testing.T) {
	t.Setenv("CAFE_MOCK_SCENARIOS", "1")
	for _, initialized := range []bool{false, true} {
		s, a := demo(t)
		if initialized {
			if _, err := s.PublishBean(a.admin, "huakui", Publish{Visible: false, Version: initialVersion}); err != nil {
				t.Fatal(err)
			}
		}
		before, _ := s.Catalog(a.admin)
		if err := s.SeedShowcase(); err != nil {
			t.Fatal(err)
		}
		after, _ := s.Catalog(a.admin)
		if s.data.ShowcaseBatch != ShowcaseBatch || len(after) != len(before)+4 || len(s.data.Customers) != 7 || len(s.data.Orders) != 22 {
			t.Fatal("unexpected seed batch or counts")
		}
		for _, old := range before {
			found := slices.IndexFunc(after, func(b BeanDetail) bool { return b.ID == old.ID })
			if found < 0 || old.Visible != after[found].Visible || old.Bean.Version != after[found].Bean.Version || !reflect.DeepEqual(old.SKUs, after[found].SKUs) {
				t.Fatal("existing catalog changed", old.ID)
			}
		}
		for _, id := range []string{"kenya", "huila", "mandheling", "harbor"} {
			b, err := s.ProductDetail(id)
			if err != nil || len(b.SKUs) != 1 || b.SKUs[0].ArtworkKey != id || b.Bean.MainImage != id || b.SKUs[0].Available < 1 {
				t.Fatal("missing sellable item", id, err)
			}
		}
		for _, seller := range []User{a.admin, a.sales} {
			msgs, _ := s.Messages(seller)
			orders := s.Orders(seller)
			if len(msgs) != len(orders) || len(msgs) == 0 {
				t.Fatal("incorrect notifications")
			}
			for i, m := range msgs {
				if m.OrderID != orders[i].ID {
					t.Fatal("messages out of order or misrouted", m.OrderID)
				}
			}
		}
		from := s.now().In(salesZone).AddDate(0, 0, -30).Format(time.DateOnly)
		to := s.now().In(salesZone).Format(time.DateOnly)
		rows, err := s.Reports(a.admin, from, to, "")
		if err != nil || len(rows) != 2 {
			t.Fatal("missing reports", err)
		}
		for _, r := range rows {
			if r.NetFen <= 0 || r.PaidOrders < 3 || r.Buyers < 2 {
				t.Fatal("no paid activity for seller", r.SalesID)
			}
		}
	}
}

func TestSeedShowcaseSettlementAndRestart(t *testing.T) {
	t.Setenv(testKeyEnv, randomKey(t))
	t.Setenv("CAFE_MOCK_SCENARIOS", "")
	const merchant = "showcase-test-merchant"
	t.Setenv("CAFE_MOCK_WECHAT_MERCHANT_ID", merchant)
	path := filepath.Join(t.TempDir(), "staging.enc")
	s, err := OpenDemo(path)
	if err != nil {
		t.Fatal(err)
	}
	before := s.data
	if err = s.SeedShowcase(); err != nil {
		t.Fatal(err)
	}
	for tx, receipt := range before.Payments {
		if s.data.Payments[tx] != receipt {
			t.Fatal("existing receipt changed")
		}
	}
	buyer := s.data.Users[BuyerID]
	seen := map[Status]bool{}
	var pending Order
	for _, o := range s.Orders(buyer) {
		if _, old := before.Orders[o.ID]; old {
			continue
		}
		seen[o.Status] = true
		row := s.data.Orders[o.ID]
		if o.Status == Unpaid {
			pending = o
		}
		paid := o.Status != Unpaid && o.Status != Closed
		receipt, ok := s.data.Payments["mock-"+o.ID]
		if paid != ok || paid && (receipt.MerchantID != merchant || receipt.AmountFen != o.TotalFen || !receipt.Success) {
			t.Fatal("inconsistent payment receipt", o.ID)
		}
		if paid != !row.PaidAt.IsZero() || paid && (!row.PaidAt.After(o.CreatedAt) || row.PaidAt.After(s.now())) {
			t.Fatal("invalid payment event", o.ID)
		}
		if o.Status == Shipped || o.Status == Completed {
			if !validShipment(o.Shipment) || !row.ShippedAt.After(row.PaidAt) || row.ShippedAt.After(s.now()) {
				t.Fatal("invalid shipment", o.ID)
			}
			if o.Status == Completed && !s.data.Fulfillment.CompletedAt[o.ID].After(row.ShippedAt) {
				t.Fatal("invalid completion", o.ID)
			}
		}
	}
	if len(seen) != 5 || pending.ID == "" {
		t.Fatal("buyer missing order states")
	}
	line := pending.Items[0]
	prior, _ := s.data.product(line.SKUID)
	available := prior.Available
	if s.data.lockedBags(line.SKUID) != line.Quantity {
		t.Fatal("invalid stock hold")
	}
	s.now = func() time.Time { return pending.CreatedAt.Add(reservationTTL) }
	if err = s.ExpireDemo(); err != nil {
		t.Fatal(err)
	}
	s, err = OpenDemo(path)
	if err != nil {
		t.Fatal(err)
	}
	s.save = func(state) error { t.Fatal("rerun should not write"); return nil }
	if err = s.SeedShowcase(); err != nil {
		t.Fatal(err)
	}
	p, _ := s.data.product(line.SKUID)
	if p.Available != available+line.Quantity || s.data.Orders[pending.ID].Order.Status != Closed {
		t.Fatal("restart reset expired order or stock")
	}
}

func TestSeedShowcaseAbortsAtomically(t *testing.T) {
	for _, setup := range []func(*Service){
		func(s *Service) { s.data.ShowcaseBatch = "different" },
		func(s *Service) { s.data.Products = append(s.data.Products, Product{ID: "harbor"}) },
		func(s *Service) { s.data.Customers["showcase-lane"] = Customer{ID: "showcase-lane"} },
		func(s *Service) { s.data.Payments["mock-JJH0014"] = Receipt{OrderID: "existing"} },
		func(s *Service) { s.data.Orders["JJH0014"] = orderRecord{} },
		func(s *Service) { s.save = func(state) error { return errors.New("disk failure") } },
	} {
		s, _ := demo(t)
		setup(s)
		before, _ := json.Marshal(s.data)
		if err := s.SeedShowcase(); err == nil {
			t.Fatal("accepted conflicting batch")
		}
		after, _ := json.Marshal(s.data)
		if !slices.Equal(before, after) {
			t.Fatal("partially modified state on failure")
		}
	}
}

func TestSeedShowcaseConcurrent(t *testing.T) {
	s, _ := demo(t)
	writes := 0
	s.save = func(state) error { writes++; return nil }
	var wg sync.WaitGroup
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.SeedShowcase(); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if writes != 1 {
		t.Fatal("expected one import", writes)
	}
}
