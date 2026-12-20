package commerce

import (
	"context"
	"reflect"
	"testing"
)

func TestBoundaryMissingBeanVersion(t *testing.T) {
	s, a := demo(t)
	d, _ := publishGear(t, s, a, stockCount(10))
	before, err := s.ProductDetail(d.ID)
	if err != nil || before.Bean.CategoryID == "" || before.Bean.Version != 2 {
		t.Fatal("expected a published managed product at version 2", err)
	}
	in := before.Bean
	in.Name, in.Version = "changed", 0
	_, updateErr := s.UpdateBean(a.admin, d.ID, in)
	after, err := s.ProductDetail(d.ID)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("update=%v name=%s -> %s version=%d -> %d", updateErr, before.Bean.Name, after.Bean.Name, before.Bean.Version, after.Bean.Version)
	if updateErr != InvalidInput && updateErr != InvalidStatus || !reflect.DeepEqual(before, after) {
		t.Error("missing version must reject the edit without changing the product")
	}
}

func boundarySKU(t *testing.T, s *Service, actor User, id string) Product {
	t.Helper()
	catalog, err := s.Catalog(actor)
	if err != nil {
		t.Fatal(err)
	}
	for _, bean := range catalog {
		for _, sku := range bean.SKUs {
			if sku.ID == id {
				return sku
			}
		}
	}
	t.Fatal("SKU missing from staff catalog")
	return Product{}
}

func TestBoundaryFiniteRefundAtCapacity(t *testing.T) {
	for _, via := range []string{"adjustment", "spec"} {
		t.Run(via, func(t *testing.T) {
			s, a := demo(t)
			d, p := publishGear(t, s, a, stockCount(10))
			o, err := s.Submit(a.buyer, "purchase", purchase(p, 3))
			if err != nil {
				t.Fatal(err)
			}
			if err := s.Reconcile(context.Background(), verified(o), merchantID, o.ID); err != nil {
				t.Fatal(err)
			}
			if stock := boundarySKU(t, s, a.admin, p.ID).Available; stock != 7 {
				t.Fatal("unexpected stock after payment", stock)
			}
			var stockErr error
			if via == "adjustment" {
				_, stockErr = s.AdjustStock(a.admin, p.ID, "increase", InventoryChange{Version: 1, Reason: "receipt", QuantityDelta: maxShelfBags - 7})
			} else {
				_, stockErr = s.EditSKU(a.admin, d.ID, p.ID, Spec{Code: p.ID, SpecName: p.SpecName, PriceFen: p.PriceFen,
					Version: 1, PreviousStock: stockCount(7), Stock: stockCount(maxShelfBags)})
			}
			before := boundarySKU(t, s, a.admin, p.ID)
			movements, err := s.Movements(a.admin, p.ID)
			if err != nil {
				t.Fatal(err)
			}
			claim, err := s.NewCase(a.buyer, o.ID, "claim", ReturnRequest{Type: moneyOnly, Reason: "cancel", Items: []ReturnItem{{SKUID: p.ID, Quantity: 3}}})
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
			ref, err := s.StartRefund(a.admin, claim.ID, "refund", Refund{Version: claim.Version, Proof: proof.Proof})
			if err != nil {
				t.Fatal(err)
			}
			event := VerifiedRefund{ID: ref.ID, ProviderID: "channel", TransactionID: verified(o).TransactionID,
				MerchantID: merchantID, OrderID: o.ID, Currency: CNY, TotalFen: o.TotalFen, RefundFen: o.TotalFen}
			first := s.SettleRefund(event)
			mid := boundarySKU(t, s, a.admin, p.ID)
			replay := s.SettleRefund(event)
			after := boundarySKU(t, s, a.admin, p.ID)
			order, err := s.Order(a.buyer, o.ID)
			if err != nil {
				t.Fatal(err)
			}
			status, err := s.CaseDetail(a.buyer, claim.ID)
			if err != nil {
				t.Fatal(err)
			}
			ledger, err := s.Movements(a.admin, p.ID)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("increase=%v settlement=%v replay=%v order=%s case=%s stock=%d -> %d -> %d new movements=%d",
				stockErr, first, replay, order.Status, status.Status, before.Available, mid.Available, after.Available, len(ledger)-len(movements))
			if stockErr != InvalidInput && stockErr != InvalidStatus || before.Available != 7 {
				t.Error("stock update consumed refund capacity")
			}
			if first != nil || replay != nil || order.Status != Closed || status.Status != refunded {
				t.Error("verified refund was not settled idempotently")
			}
			if mid.Available != 10 || after.Available != 10 || len(ledger) != len(movements)+1 || ledger[0].QuantityDelta != 3 {
				t.Error("expected one restock of three units")
			}
		})
	}
}

func TestBoundaryUnlimitedThreshold(t *testing.T) {
	for _, mode := range []string{"create", "switch"} {
		t.Run(mode, func(t *testing.T) {
			s, a := demo(t)
			var written Product
			if mode == "create" {
				category, err := s.CreateCategory(a.admin, gearCategory())
				if err != nil {
					t.Fatal(err)
				}
				in := draftWithSpec(category.ID, nil)
				in.InitialSpec.Threshold = 5
				d, err := s.CreateBean(a.admin, in)
				if err != nil || len(d.SKUs) != 1 {
					t.Fatal("create failed", err)
				}
				written = d.SKUs[0]
			} else {
				d, p := publishGear(t, s, a, stockCount(10))
				edited, err := s.EditSKU(a.admin, d.ID, p.ID, Spec{Code: p.ID, PriceFen: p.PriceFen,
					SpecName: p.SpecName, Version: 1, PreviousStock: stockCount(10), Threshold: 5})
				if err != nil {
					t.Fatal(err)
				}
				written = edited
			}
			read := boundarySKU(t, s, a.admin, written.ID)
			t.Logf("write/read unlimited=%t/%t available=%d/%d threshold=%d/%d",
				written.Unlimited, read.Unlimited, written.Available, read.Available, written.Threshold, read.Threshold)
			for _, sku := range []Product{written, read} {
				if !sku.Unlimited || sku.Available != 0 || sku.Threshold != 0 {
					t.Fatal("unlimited SKU must clear low-stock threshold")
				}
			}
		})
	}
}
