package commerce

import (
	"context"
	"math"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func stockCount(n int) *int { return &n }

func draftWithSpec(id string, stock *int) Bean {
	return Bean{Name: "Dripper", Category: "Gear", CategoryID: id, Description: "Small pour-over set",
		Attributes: []ProductAttribute{{Name: "Material", Value: "Steel"}}, Tags: []string{"compact"},
		InitialSpec: &Spec{Code: "filters", SpecName: "3 pieces", PriceFen: 1250, Stock: stock}}
}

func gearCategory() CategoryInput {
	return CategoryInput{Name: "Gear", AttributeNames: []string{"Colour"}, Tags: []string{"starter"}}
}

func publishGear(t *testing.T, s *Service, a actors, qty *int) (BeanDetail, Product) {
	t.Helper()
	c, err := s.CreateCategory(a.admin, gearCategory())
	if err != nil {
		t.Fatal(err)
	}
	created, err := s.CreateBean(a.admin, draftWithSpec(c.ID, qty))
	if err != nil || len(created.SKUs) != 1 {
		t.Fatal("create failed", err)
	}
	if _, err := s.PublishBean(a.admin, created.ID, Publish{Visible: true, Version: created.Bean.Version}); err != nil {
		t.Fatal(err)
	}
	return created, created.SKUs[0]
}

func TestManagedCategoryLifecycle(t *testing.T) {
	s, a := demo(t)
	categories, err := s.Categories(a.sales)
	if err != nil || len(categories) != 1 || categories[0].ID != "coffee" || categories[0].Name != "咖啡豆" {
		t.Fatal(categories, err)
	}
	old := s.Products()[0]
	if old.CategoryID != "coffee" || old.Category == "" {
		t.Fatal("old products need the default grouping and original category")
	}
	if _, err := s.DeleteCategory(a.admin, "coffee"); err != InvalidStatus {
		t.Fatal(err)
	}
	for _, actor := range []User{a.sales, a.buyer} {
		if _, err := s.CreateCategory(actor, gearCategory()); err != Forbidden {
			t.Fatal(err)
		}
		if _, err := s.UpdateCategory(actor, "coffee", gearCategory()); err != Forbidden {
			t.Fatal(err)
		}
		if _, err := s.DeleteCategory(actor, "coffee"); err != Forbidden {
			t.Fatal(err)
		}
	}
	in := gearCategory()
	row, err := s.CreateCategory(a.admin, in)
	if err != nil || row.ID == "" || row.Version != 1 {
		t.Fatal(row, err)
	}
	row.AttributeNames[0] = "bad"
	in.Tags[0] = "bad"
	rows, _ := s.Categories(a.sales)
	if len(rows) != 2 || rows[1].Tags[0] != "starter" || rows[1].AttributeNames[0] != "Colour" {
		t.Fatal("leaked references", rows)
	}
	in.Name = "  GEAR "
	if _, err := s.CreateCategory(a.admin, in); err != InvalidStatus {
		t.Fatal("duplicate", err)
	}
	in.Name = "Tools"
	in.Version = 1
	in.Tags = []string{"starter", "Starter "}
	if _, err := s.UpdateCategory(a.admin, row.ID, in); err != InvalidInput {
		t.Fatal("duplicate tags", err)
	}
	in.Tags = []string{}
	if got, err := s.UpdateCategory(a.admin, row.ID, in); err != nil || got.Version != 2 {
		t.Fatal(got, err)
	}
	if _, err := s.UpdateCategory(a.admin, row.ID, in); err != InvalidStatus {
		t.Fatal("stale version", err)
	}
	if _, err := s.DeleteCategory(a.admin, row.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DeleteCategory(a.admin, row.ID); err != NotFound {
		t.Fatal(err)
	}
	if next, err := s.CreateCategory(a.admin, gearCategory()); err != nil || next.ID == row.ID {
		t.Fatal(err)
	}
}

func TestManagedProductAtomicDraftAndMetadata(t *testing.T) {
	s, a := demo(t)
	c, _ := s.CreateCategory(a.admin, gearCategory())
	before, _ := s.Catalog(a.admin)
	for _, change := range []func(*Bean){
		func(b *Bean) { b.InitialSpec = nil },
		func(b *Bean) { b.InitialSpec.Stock = stockCount(-1) },
		func(b *Bean) { b.InitialSpec.SpecName = strings.Repeat("x", maxSpecName+1) },
		func(b *Bean) { b.Tags = []string{strings.Repeat("x", maxCategoryName+1)} },
		func(b *Bean) { b.Attributes[0].Name = strings.Repeat("x", maxCategoryName+1) },
		func(b *Bean) { b.Attributes[0].Value = strings.Repeat("x", maxAttributeValue+1) },
		func(b *Bean) { b.Description = strings.Repeat("x", maxDescription+1) },
		func(b *Bean) { b.InitialSpec.SpecName = " " },
		func(b *Bean) { b.InitialSpec.Code = s.Products()[0].ID },
		func(b *Bean) { b.CategoryID = "missing" },
		func(b *Bean) { b.Tags = []string{"red", "Red"} },
		func(b *Bean) { b.Attributes = append(b.Attributes, b.Attributes[0]) },
	} {
		in := draftWithSpec(c.ID, nil)
		change(&in)
		if _, err := s.CreateBean(a.admin, in); err == nil {
			t.Fatal("accepted invalid input")
		}
	}
	after, _ := s.Catalog(a.admin)
	if len(before) != len(after) {
		t.Fatal("partial drafts")
	}
	in := draftWithSpec(c.ID, stockCount(0))
	d, err := s.CreateBean(a.admin, in)
	if err != nil || d.Visible || d.Bean.InitialSpec != nil || d.Bean.Version != 1 || len(d.SKUs) != 1 || d.SKUs[0].Unlimited || d.SKUs[0].Available != 0 || d.SKUs[0].SpecVersion != 1 {
		t.Fatal(d, err)
	}
	if _, err = s.DeleteCategory(a.admin, c.ID); err != InvalidStatus {
		t.Fatal("deleted draft category", err)
	}
	in.Tags[0] = "changed"
	d.SKUs[0].Attributes[0].Value = "changed"
	d.Bean.Tags[0] = "changed"
	legacy := Bean{Version: 1, Name: "Filter", Category: "Gear"}
	if _, err = s.UpdateBean(a.admin, d.ID, legacy); err != nil {
		t.Fatal(err)
	}
	change := gearCategory()
	change.Name = "Tools"
	change.Version = 1
	if _, err = s.UpdateCategory(a.admin, c.ID, change); err != nil {
		t.Fatal(err)
	}
	rows, _ := s.Catalog(a.admin)
	for _, r := range rows {
		if r.ID == d.ID {
			p := r.SKUs[0]
			if p.Name != "Filter" || p.Category != "Tools" || p.CategoryID != c.ID || p.Attributes[0].Value != "Steel" || p.Tags[0] != "compact" || p.Description != in.Description {
				t.Fatal("metadata overwritten", p)
			}
			return
		}
	}
	t.Fatal("missing product")
}

func TestNamedSKUInventoryAndHistory(t *testing.T) {
	s, a := demo(t)
	d, sku := publishGear(t, s, a, stockCount(3))
	spec := Spec{Code: "bundle", SpecName: "9 pieces", PriceFen: 2000}
	unlimited, err := s.EditSKU(a.admin, d.ID, spec.Code, spec)
	if err != nil || !unlimited.Unlimited || unlimited.Available != 0 {
		t.Fatal(unlimited, err)
	}
	if _, err := s.AdjustStock(a.admin, spec.Code, "stock", InventoryChange{QuantityDelta: 1, Version: 1, Reason: "test"}); err != InvalidStatus {
		t.Fatal(err)
	}
	if _, err := s.Submit(a.buyer, "overflow", purchase(unlimited, math.MaxInt)); err != InvalidInput {
		t.Fatal(err)
	}
	tooMany := purchase(unlimited, maxShelfBags)
	tooMany.Items = append(tooMany.Items, purchase(unlimited, 1).Items...)
	if _, err = s.Submit(a.buyer, "aggregate-overflow", tooMany); err != InvalidInput {
		t.Fatal("merged quantity escaped its bound", err)
	}
	if _, err = s.Quote(a.buyer, VerifyQuote{StoreID: "store-daylight", CustomerVersion: 1, Items: tooMany.Items}); err != InvalidInput {
		t.Fatal("quote accepted oversized order", err)
	}
	req := purchase(sku, 2)
	req.Items = append(req.Items, purchase(unlimited, 5).Items...)
	q, err := s.Quote(a.buyer, VerifyQuote{StoreID: "store-daylight", CustomerVersion: 1, Items: req.Items})
	if err != nil || q.GoodsFen != 12500 || q.Items[1].SpecName != "9 pieces" {
		t.Fatal(q, err)
	}
	order, err := s.Submit(a.buyer, "multi", req)
	if err != nil || order.TotalFen != 12500 {
		t.Fatal(order, err)
	}
	if _, err = s.Submit(a.buyer, "finite", purchase(sku, 2)); err != InsufficientStock {
		t.Fatal(err)
	}
	first := Spec{Code: sku.ID, SpecName: "5 pieces", PriceFen: 1500, Version: 1, Stock: stockCount(2), PreviousStock: stockCount(3)}
	if _, err = s.EditSKU(a.admin, d.ID, sku.ID, first); err != InvalidStatus {
		t.Fatal("stale stock", err)
	}
	first.PreviousStock = stockCount(1)
	if _, err = s.EditSKU(a.admin, d.ID, sku.ID, first); err != nil {
		t.Fatal(err)
	}
	old, _ := s.Order(a.buyer, order.ID)
	if old.Items[0].SpecName != "3 pieces" || old.Items[0].PriceFen != 1250 {
		t.Fatal("history rewritten")
	}
	spec.Version = 1
	spec.Stock = stockCount(0)
	if _, err = s.EditSKU(a.admin, d.ID, spec.Code, spec); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CancelOrder(a.buyer, order.ID); err != nil {
		t.Fatal(err)
	}
	detail, _ := s.ProductDetail(d.ID)
	if len(detail.SKUs) != 2 || detail.SKUs[0].Available != 4 || detail.SKUs[1].Available != 0 || detail.SKUs[1].Unlimited {
		t.Fatal("incorrect cancellation", detail)
	}
	if _, err = s.Submit(a.buyer, "soldout", purchase(unlimited, 1)); err != InsufficientStock {
		t.Fatal(err)
	}
}

func TestNamedSKUUnlimitedExpiryAndReturn(t *testing.T) {
	s, a := demo(t)
	d, p := publishGear(t, s, a, nil)
	now := s.now()
	if _, err := s.Submit(a.buyer, "expire", purchase(p, 2)); err != nil {
		t.Fatal(err)
	}
	s.now = func() time.Time { return now.Add(reservationTTL + time.Minute) }
	if err := s.ExpireDemo(); err != nil {
		t.Fatal(err)
	}
	o, err := s.Submit(a.buyer, "return", purchase(p, 4))
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Reconcile(context.Background(), verified(o), merchantID, o.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Ship(a.admin, o.ID, Shipment{Carrier: "carrier", TrackingNo: "number"}); err != nil {
		t.Fatal(err)
	}
	request := ReturnRequest{Type: merchandiseReturn, Reason: "damage", Items: []ReturnItem{{SKUID: p.ID, Quantity: 1}}}
	c, err := s.NewCase(a.buyer, o.ID, "new", request)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.RequestReturn(a.admin, c.ID, Note{Note: "return now"}); err != nil {
		t.Fatal(err)
	}
	ret, err := s.ReturnParcel(a.buyer, c.ID, Shipment{Carrier: "return", TrackingNo: "number"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Inspect(a.admin, c.ID, Inspection{Version: ret.Version, Restock: request.Items}); err != nil {
		t.Fatal(err)
	}
	view, _ := s.ProductDetail(d.ID)
	rows, _ := s.Movements(a.admin, p.ID)
	if view.SKUs[0].Available != 0 || !view.SKUs[0].Unlimited || len(rows) != 0 {
		t.Fatal("untracked inventory mutated")
	}
}

func TestManagedProductShowcaseReopen(t *testing.T) {
	t.Setenv(testKeyEnv, randomKey(t))
	t.Setenv("CAFE_RUNTIME", "staging")
	src := filepath.Join(t.TempDir(), "test.enc")
	if _, err := OpenDemo(src); err != nil {
		t.Fatal(err)
	}
	s, db, err := OpenShowcase(src)
	if err != nil {
		t.Fatal(err)
	}
	a := actors{admin: s.data.Users[AdminID], buyer: s.data.Users[BuyerID]}
	d, p := publishGear(t, s, a, nil)
	o, err := s.Submit(a.buyer, "persist", purchase(p, 4))
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	again, db, err := OpenShowcase(src)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	detail, err := again.ProductDetail(d.ID)
	if err != nil || len(detail.SKUs) != 1 || !detail.SKUs[0].Unlimited || detail.Bean.Description == "" || len(detail.Bean.Attributes) != 1 {
		t.Fatal(detail, err)
	}
	if _, err = again.CancelOrder(a.buyer, o.ID); err != nil {
		t.Fatal(err)
	}
	available := 0
	if err = db.QueryRow("select available from products where id=?", p.ID).Scan(&available); err != nil || available != 0 {
		t.Fatal(available, err)
	}
}

func TestNamedSKUModeChangesAndRefund(t *testing.T) {
	s, a := demo(t)
	d, p := publishGear(t, s, a, stockCount(10))
	before, err := s.Submit(a.buyer, "before", purchase(p, 3))
	if err != nil {
		t.Fatal(err)
	}
	input := Spec{Code: p.ID, SpecName: p.SpecName, PriceFen: p.PriceFen, Version: 1, PreviousStock: stockCount(7)}
	if _, err = s.EditSKU(a.admin, d.ID, p.ID, input); err != nil {
		t.Fatal(err)
	}
	infinite, err := s.Submit(a.buyer, "infinite", purchase(p, 10))
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Reconcile(context.Background(), verified(infinite), merchantID, infinite.ID); err != nil {
		t.Fatal(err)
	}
	claim, err := s.NewCase(a.buyer, infinite.ID, "money-only", ReturnRequest{Type: moneyOnly, Reason: "cancel", Items: []ReturnItem{{SKUID: p.ID, Quantity: 10}}})
	if err != nil {
		t.Fatal(err)
	}
	// Isolate the verified settlement step, as in TestConcurrentPreShipmentRefundSettlement.
	record := s.data.Fulfillment.Cases[claim.ID]
	record.Case.Status = refunding
	s.data.Fulfillment.Cases[claim.ID] = record
	s.data.Fulfillment.Refunds = map[string]RefundRecord{"ref": {OrderID: infinite.ID, CaseID: claim.ID, AmountFen: infinite.TotalFen}}
	input.Version = 2
	input.PreviousStock = nil
	input.Stock = stockCount(5)
	if _, err = s.EditSKU(a.admin, d.ID, p.ID, input); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CancelOrder(a.buyer, before.ID); err != nil {
		t.Fatal(err)
	}
	callback := VerifiedRefund{ID: "ref", ProviderID: "channel", TransactionID: verified(infinite).TransactionID, MerchantID: merchantID, OrderID: infinite.ID, Currency: CNY, TotalFen: infinite.TotalFen, RefundFen: infinite.TotalFen}
	for range 2 {
		if err = s.SettleRefund(callback); err != nil {
			t.Fatal(err)
		}
	}
	current, err := s.ProductDetail(d.ID)
	if err != nil || current.SKUs[0].Available != 5 {
		t.Fatal("historical release changed reset inventory", current, err)
	}
	latest, err := s.Submit(a.buyer, "latest", purchase(p, 2))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.CancelOrder(a.buyer, latest.ID); err != nil {
		t.Fatal(err)
	}
	current, _ = s.ProductDetail(d.ID)
	if current.SKUs[0].Available != 5 {
		t.Fatal("current reservation not released")
	}
}

func TestNamedSKUConcurrentEditorAndBuyer(t *testing.T) {
	s, a := demo(t)
	d, p := publishGear(t, s, a, stockCount(6))
	start := make(chan struct{})
	edited, ordered := make(chan error, 1), make(chan error, 1)
	go func() {
		<-start
		_, err := s.EditSKU(a.admin, d.ID, p.ID, Spec{Code: p.ID, SpecName: p.SpecName, PriceFen: p.PriceFen, Version: 1, Stock: stockCount(8), PreviousStock: stockCount(6)})
		edited <- err
	}()
	go func() {
		<-start
		_, err := s.Submit(a.buyer, "customer", purchase(p, 2))
		ordered <- err
	}()
	close(start)
	if err := <-ordered; err != nil {
		t.Fatal(err)
	}
	editErr := <-edited
	result, err := s.ProductDetail(d.ID)
	if err != nil {
		t.Fatal(err)
	}
	remaining := result.SKUs[0].Available
	if !(editErr == nil && remaining == 6 || editErr == InvalidStatus && remaining == 4) {
		t.Fatal("a concurrent edit lost the reservation", editErr, remaining)
	}
}

func TestManagedProductLegacyAttributeLengths(t *testing.T) {
	s, a := demo(t)
	for _, n := range []int{121, 128, 129} {
		in := draftWithSpec("coffee", nil)
		value := strings.Repeat("豆", n)
		in.Category = "Coffee"
		in.Origin, in.Roast, in.Flavor = value, value, value
		in.Attributes = []ProductAttribute{{Name: "Origin", Value: value}, {Name: "Roast", Value: value}, {Name: "Flavor", Value: value}}
		in.InitialSpec.Code = strings.Repeat("s", n-120)
		d, err := s.CreateBean(a.admin, in)
		if n > 128 {
			if err != InvalidInput {
				t.Errorf("accepted length %d", n)
			}
			continue
		}
		if err != nil || len(d.SKUs) != 1 || d.SKUs[0].Origin != value || d.SKUs[0].Roast != value || d.SKUs[0].Flavor != value {
			t.Errorf("supported legacy attributes rejected, length %d, error %v", n, err)
		}
	}
}
