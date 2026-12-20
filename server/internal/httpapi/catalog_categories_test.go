package httpapi

import (
	"net/http"
	"testing"

	"yuroast.local/server/internal/commerce"
)

func TestCategoriesRouteAndStockWireFormat(t *testing.T) {
	dispatchKey := temporarySecret()
	t.Setenv("CAFE_ORDER_PASSWORD", dispatchKey)
	guest, cfg := newClient(t)
	admin := guest.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	sales := guest.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	buyer := guest.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	dispatch := guest.signIn(staff, staffLogin{commerce.OrderManagerID, dispatchKey}, commerce.OrderManager)
	dispatch.invoke(get+categoryList, nil, http.StatusForbidden)
	anon := guest
	anon.invoke(get+categoryList, nil, http.StatusUnauthorized)
	buyer.invoke(get+categoryList, nil, http.StatusForbidden)
	in := commerce.CategoryInput{Name: "Paper", AttributeNames: []string{"Color"}, Tags: []string{}}
	sales.invoke(post+categoryList, in, http.StatusForbidden)
	c := fetch[commerce.ProductCategory](admin, post+categoryList, in)
	if c.Version != 1 || c.ID == "" || c.Tags == nil {
		t.Fatal(c)
	}
	rows := fetch[[]commerce.ProductCategory](sales, get+categoryList, nil)
	if len(rows) != 2 || rows[1].ID != c.ID {
		t.Fatal("category missing")
	}
	path := categoryList + "/" + c.ID
	in.Version = 1
	in.Name = "Cups"
	sales.invoke(put+path, in, http.StatusForbidden)
	updated := fetch[commerce.ProductCategory](admin, put+path, in)
	if updated.Name != in.Name || updated.Version != 2 {
		t.Fatal(updated)
	}
	admin.invoke(put+path, in, http.StatusConflict)
	sales.invoke(remove+path, nil, http.StatusForbidden)
	admin.invoke(remove+categoryList+"/coffee", nil, http.StatusConflict)
	spec := map[string]any{"code": "cup-set", "specName": "6 pieces", "priceFen": 3000, "weightGrams": 0, "threshold": 0}
	b := map[string]any{"name": "Small cup", "category": updated.Name, "categoryId": updated.ID, "origin": "", "roast": "", "flavor": "", "mainImage": ""}
	admin.invoke(post+catalogCollection, b, http.StatusBadRequest)
	b["initialSpec"] = nil
	admin.invoke(post+catalogCollection, b, http.StatusBadRequest)
	b["initialSpec"] = spec
	for _, bad := range []any{nil, "0", true, -1, 1.5, 1000001} {
		spec["stock"] = bad
		admin.invoke(post+catalogCollection, b, http.StatusBadRequest)
	}
	spec["stock"] = 0
	b["categoryId"] = "unknown"
	admin.invoke(post+catalogCollection, b, http.StatusBadRequest)
	b["categoryId"] = c.ID
	d := fetch[commerce.BeanDetail](admin, post+catalogCollection, b)
	if d.Bean.InitialSpec != nil || len(d.SKUs) != 1 || d.SKUs[0].ProductID != d.ID || d.SKUs[0].Unlimited {
		t.Fatal(d)
	}
	admin.invoke(remove+path, nil, http.StatusConflict)
	admin.invoke(put+catalogCollection+"/"+d.ID, b, http.StatusBadRequest)
	skuPath := catalogCollection + "/" + d.ID + "/skus/cup-set"
	spec["version"] = 1
	delete(spec, "stock")
	admin.invoke(put+skuPath, spec, http.StatusConflict)
	spec["previousStock"] = 0
	p := fetch[commerce.Product](admin, put+skuPath, spec)
	if !p.Unlimited || p.SpecName != "6 pieces" || p.Available != 0 || p.SpecVersion != 2 {
		t.Fatal(p)
	}
	admin.invoke(put+catalogCollection+"/"+d.ID+"/visibility", commerce.Publish{Visible: true, Version: 2}, http.StatusOK)
	public := fetch[commerce.BeanDetail](anon, get+mini+productsPath+"/"+p.ID, nil)
	if public.SKUs[0].ProductID != d.ID || public.SKUs[0].SpecVersion != 0 || public.SKUs[0].SpecCode != "" {
		t.Fatal(public)
	}
	stock := fetch[[]commerce.Product](anon, get+mini+productsPath, nil)
	last := stock[len(stock)-1]
	if last.ProductID != d.ID || last.CategoryID != c.ID || !last.Unlimited {
		t.Fatal(last)
	}
	unused := fetch[commerce.ProductCategory](admin, post+categoryList, commerce.CategoryInput{Name: "Empty", AttributeNames: []string{}, Tags: []string{}})
	ack := fetch[commerce.Ack](admin, remove+categoryList+"/"+unused.ID, nil)
	if ack.ID != unused.ID || ack.State != "DELETED" {
		t.Fatal(ack)
	}
}
