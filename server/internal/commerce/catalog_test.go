package commerce

import (
	"math"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestCatalogDraftPriceAndIdempotentMovement(t *testing.T) {
	s, a := demo(t)
	b := Bean{Name: "Espresso", Origin: "Demo farm", Category: "SOE", Roast: "medium", Flavor: "berry", MainImage: "mock-product"}
	if _, err := s.CreateBean(a.sales, b); err != Forbidden {
		t.Fatal("employee created a product", err)
	}
	draft, err := s.CreateBean(a.admin, b)
	if err != nil || draft.Visible || draft.Bean.Version != 1 || draft.SKUs == nil {
		t.Fatal(draft, err)
	}
	if _, err := s.ProductDetail(draft.ID); err != NotFound {
		t.Fatal("draft visible")
	}
	if _, err := s.PublishBean(a.admin, draft.ID, Publish{Visible: true, Version: 1}); err != InvalidStatus {
		t.Fatal("published without SKU", err)
	}
	b.Name = "Demo"
	b.Version = 1
	updated, err := s.UpdateBean(a.admin, draft.ID, b)
	if err != nil || updated.Bean.Version != 2 {
		t.Fatal(updated, err)
	}
	if _, err := s.UpdateBean(a.admin, draft.ID, b); err != InvalidStatus {
		t.Fatal("stale update", err)
	}
	sku := Spec{Code: "roast250", WeightGrams: 250, PriceFen: 7500, Threshold: 3}
	p, err := s.EditSKU(a.admin, draft.ID, sku.Code, sku)
	if err != nil || p.ID != sku.Code || p.Available != 0 {
		t.Fatal(p, err)
	}
	if _, err := s.EditSKU(a.admin, draft.ID, "other", sku); err == nil {
		t.Fatal("duplicate code")
	}
	if _, err := s.PublishBean(a.admin, draft.ID, Publish{Visible: true, Version: 3}); err != nil {
		t.Fatal(err)
	}
	data := InventoryChange{Version: 1, QuantityDelta: 12, Reason: "OPEN", Batch: "demo-1"}
	m, err := s.AdjustStock(a.admin, p.ID, "stable", data)
	if err != nil || m.ID == "" {
		t.Fatal(m, err)
	}
	replay, err := s.AdjustStock(a.admin, p.ID, "stable", data)
	if err != nil || replay.ID != m.ID {
		t.Fatal("duplicate stock adjustment", err)
	}
	data.QuantityDelta = 6
	if _, err := s.AdjustStock(a.admin, p.ID, "stable", data); err != IdempotencyConflict {
		t.Fatal(err)
	}
	read, err := s.ProductDetail(p.ID)
	if err != nil || len(read.SKUs) != 1 || read.SKUs[0].Available != 12 {
		t.Fatal(read, err)
	}
	o, err := s.Submit(a.buyer, "paid-later", purchase(p, 4))
	if err != nil {
		t.Fatal(err)
	}
	data.Version = 2
	data.QuantityDelta = -9
	if _, err := s.AdjustStock(a.admin, p.ID, "below-reserved", data); err != InsufficientStock {
		t.Fatal(err)
	}
	sku.PriceFen = 6100
	sku.Version = 1
	if _, err := s.EditSKU(a.admin, draft.ID, p.ID, sku); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Submit(a.buyer, "stale-price", purchase(p, 1)); err != PriceChanged {
		t.Fatal(err)
	}
	if _, err := s.PublishBean(a.admin, draft.ID, Publish{Version: 5}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Submit(a.buyer, "retired", purchase(p, 1)); err == nil {
		t.Fatal("bought retired product")
	}
	if _, err := s.ProductDetail(p.ID); err != NotFound {
		t.Fatal(err)
	}
	history, _ := s.Order(a.buyer, o.ID)
	if history.TotalFen != 30000 || history.Items[0].PriceFen != 7500 {
		t.Fatal("price changed historical order")
	}
}

func TestCatalogQuoteSharesPricingAndDoesNotReserve(t *testing.T) {
	s, a := demo(t)
	cfg, _ := s.Settings(a.admin)
	cfg.BaseFreightFen = 1350
	if _, err := s.SaveSettings(a.admin, cfg); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveSettings(a.admin, cfg); err != InvalidStatus {
		t.Fatal("stale settings overwrite")
	}
	p := s.Products()[0]
	order := purchase(p, 2)
	input := VerifyQuote{StoreID: "store-daylight", CustomerVersion: 1, Items: order.Items}
	q, err := s.Quote(a.buyer, input)
	if err != nil || q.GoodsFen != 2*p.PriceFen || q.FreightFen != 1350 || q.TotalFen != q.GoodsFen+1350 || s.Products()[0].Available != p.Available {
		t.Fatal(q, err)
	}
	input.StoreID = "store-south"
	if _, err := s.Quote(a.buyer, input); err != NotFound {
		t.Fatal("cross-customer quote", err)
	}
	o, err := s.Submit(a.buyer, "shipping", order)
	if err != nil || o.TotalFen != q.TotalFen {
		t.Fatal(o, err)
	}
	cfg.Version++
	cfg.Regions = []string{"unserved"}
	if _, err := s.SaveSettings(a.admin, cfg); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Submit(a.buyer, "shipping-unserved", order); err == nil {
		t.Fatal("unsupported region")
	}
}

func TestCatalogReportsAndScopedDownload(t *testing.T) {
	s, a := demo(t)
	now := s.now()
	rng := ExportRequest{From: now.AddDate(-1, 0, 0).Format(time.DateOnly), To: now.AddDate(1, 0, 0).Format(time.DateOnly), Kind: SalesCSV}
	if _, err := s.Reports(a.sales, rng.From, rng.To, a.admin.ID); err != Forbidden {
		t.Fatal(err)
	}
	rows, err := s.Reports(a.sales, rng.From, rng.To, "")
	if err != nil || len(rows) != 1 || rows[0].SalesID != a.sales.ID || rows[0].NetFen != 168000 || rows[0].NetGrams != 10000 || rows[0].AverageFen != 168000 {
		t.Fatal(rows, err)
	}
	task, err := s.Export(a.sales, rng)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.ExportLink(a.admin, task.ID); err != NotFound {
		t.Fatal(err)
	}
	token, expiry, err := s.ExportLink(a.sales, task.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.DownloadCSV(token + "0"); err != NotFound {
		t.Fatal("tampered token")
	}
	csv, err := s.DownloadCSV(token)
	if err != nil || !strings.Contains(string(csv), "168000") || strings.Contains(string(csv), a.admin.Name) {
		t.Fatal("wrong seller data", err)
	}
	s.now = func() time.Time { return expiry }
	if _, err := s.DownloadCSV(token); err != NotFound {
		t.Fatal("expired link")
	}
	rng.Kind = InvoicesCSV
	if _, err := s.Export(a.sales, rng); err != Forbidden {
		t.Fatal("employee invoice export")
	}
}

func TestCatalogReportsBeijingSettlementDay(t *testing.T) {
	s, a := demo(t)
	paid := time.Date(2027, 1, 1, 15, 59, 0, 0, time.UTC)
	s.data.Orders = map[string]orderRecord{"mock": {Order: Order{ID: "mock", CustomerID: "daylight", SalesID: a.sales.ID, SalesName: a.sales.Name, TotalFen: 23000, CreatedAt: paid, Items: []Line{{Quantity: 2, WeightGrams: 500, PriceFen: 10000}}}, PaidAt: paid}}
	s.data.Fulfillment.Refunds = map[string]RefundRecord{
		"refund":  {OrderID: "mock", AmountFen: 11000, FreightFen: 1000, Grams: 500, SuccessAt: paid.Add(time.Minute)},
		"pending": {OrderID: "mock", AmountFen: 10000, Grams: 500},
	}
	settled, err := s.Reports(a.sales, "2027-01-01", "2027-01-01", "")
	if err != nil || len(settled) != 1 || settled[0].NetFen != 20000 || settled[0].NetGrams != 1000 || settled[0].Buyers != 1 || settled[0].PaidOrders != 1 {
		t.Fatal(settled, err)
	}
	refunded, err := s.Reports(a.sales, "2027-01-02", "2027-01-02", "")
	if err != nil || len(refunded) != 1 || refunded[0].NetFen != -10000 || refunded[0].NetGrams != -500 || refunded[0].PaidOrders != 0 {
		t.Fatal(refunded, err)
	}
}

func TestCatalogExportRevokedAfterPasswordOrAccessChange(t *testing.T) {
	s, a := demo(t)
	task, err := s.Export(a.sales, ExportRequest{From: "2020-01-01", To: "2030-01-01", Kind: OrdersCSV})
	if err != nil {
		t.Fatal(err)
	}
	token, _, err := s.ExportLink(a.sales, task.ID)
	if err != nil {
		t.Fatal(err)
	}
	worker := s.data.Team.Workers[a.sales.ID]
	worker.Epoch++
	s.data.Team.Workers[a.sales.ID] = worker
	if _, err := s.DownloadCSV(token); err != NotFound {
		t.Fatal("old link still usable", err)
	}
	if _, _, err := s.ExportLink(a.sales, task.ID); err != NotFound {
		t.Fatal("prior job reissued", err)
	}
}

func TestCatalogIntegerAndDateBoundaries(t *testing.T) {
	s, a := demo(t)
	p := s.Products()[0]
	spec := Spec{Code: p.ID, WeightGrams: maxBagGrams + 1, PriceFen: 1}
	if _, err := s.EditSKU(a.admin, p.ID, p.ID, spec); err != InvalidInput {
		t.Fatal(err)
	}
	spec.WeightGrams = 1
	spec.PriceFen = maxBagPriceFen + 1
	if _, err := s.EditSKU(a.admin, p.ID, p.ID, spec); err != InvalidInput {
		t.Fatal(err)
	}
	for _, delta := range []int{0, maxShelfBags + 1, math.MinInt, math.MaxInt} {
		_, err := s.AdjustStock(a.admin, p.ID, "limit", InventoryChange{Reason: "count", QuantityDelta: delta, Version: 1})
		if err == nil {
			t.Fatal("invalid stock delta", delta)
		}
	}
	if _, err := s.AdjustStock(a.admin, p.ID, "limit", InventoryChange{Reason: "count", QuantityDelta: 1, Version: 1, RoastDate: "9999-01-01"}); err != InvalidInput {
		t.Fatal(err)
	}
	if got := s.Products()[0]; !reflect.DeepEqual(got, p) {
		t.Fatal("inventory mutated")
	}
	for _, value := range []string{"=SUM(0)", " +1", "-2", "@hidden", "\t=1"} {
		if !strings.HasPrefix(exportCell(value), "'") {
			t.Fatal("unescaped spreadsheet data")
		}
	}
}

func TestCatalogConcurrentAdjustmentSingleLedgerEntry(t *testing.T) {
	s, a := demo(t)
	p := s.Products()[0]
	const count = 12
	result := make(chan error, count)
	for range count {
		go func() {
			_, err := s.AdjustStock(a.admin, p.ID, "retry", InventoryChange{Reason: "delivery", QuantityDelta: 9, Version: 1})
			result <- err
		}()
	}
	for range count {
		if err := <-result; err != nil {
			t.Fatal(err)
		}
	}
	history, err := s.Movements(a.admin, p.ID)
	if err != nil || len(history) != 1 || s.Products()[0].Available != p.Available+9 {
		t.Fatal(history, err)
	}
}
