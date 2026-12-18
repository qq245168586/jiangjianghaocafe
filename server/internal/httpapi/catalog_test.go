package httpapi

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"yuroast.local/server/internal/commerce"
)

func TestCatalogReportRejectsAmbiguousQueryAndServesScopedCSV(t *testing.T) {
	public, cfg := newClient(t)
	admin := public.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	employee := public.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	report := get + staff + "/reports/sales"
	now := time.Now().UTC()
	from, to := now.AddDate(-1, 0, 0).Format(time.DateOnly), now.AddDate(1, 0, 0).Format(time.DateOnly)
	dates := "?from=" + from + "&to=" + to
	for _, q := range []string{"", "?from=&to=2020-01-01", dates + "&salesId=", dates + "&salesId=admin&salesId=sales", dates + "&secret=x", dates + "&from=2010-01-01", "?from=2025-01-01&to=2020-01-01"} {
		admin.invoke(report+q, nil, http.StatusBadRequest)
	}
	employee.invoke(report+dates+"&salesId=admin", nil, http.StatusForbidden)
	rows := fetch[[]commerce.Report](employee, report+dates, nil)
	if len(rows) != 1 || rows[0].SalesID != commerce.SalesID {
		t.Fatal(rows)
	}
	request := commerce.ExportRequest{Kind: commerce.OrdersCSV, From: from, To: to}
	task := fetch[commerce.Ack](employee, post+staff+"/exports", request)
	resource := get + staff + "/exports/" + task.ID
	admin.invoke(resource, nil, http.StatusNotFound)
	link := fetch[catalogLink](employee, resource, nil)
	u, err := url.Parse(link.URL)
	if err != nil || !strings.HasPrefix(u.Path, "/mock-exports/") {
		t.Fatal("invalid download link")
	}
	req := httptest.NewRequest(http.MethodGet, "http://localhost"+u.Path, nil)
	w := httptest.NewRecorder()
	public.handler.ServeHTTP(w, req)
	if w.Code != http.StatusOK || !strings.HasPrefix(w.Header().Get(contentType), "text/csv") || !strings.Contains(w.Body.String(), "YR000086") || strings.Contains(w.Body.String(), "YR000085") {
		t.Fatal("download outside selected scope or missing order", w.Code)
	}
}

func TestCatalogHTTPRequiredFieldsAndRoleBoundary(t *testing.T) {
	public, cfg := newClient(t)
	admin := public.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	employee := public.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	beans := fetch[[]commerce.BeanDetail](employee, get+staff+"/catalog", nil)
	if len(beans) == 0 {
		t.Fatal("missing fixtures")
	}
	bean := beans[0]
	path := put + staff + "/catalog/" + bean.ID + "/visibility"
	admin.invoke(path, map[string]int{"version": 1}, http.StatusBadRequest)
	employee.invoke(path, commerce.Publish{Visible: false, Version: 1}, http.StatusForbidden)
	admin.invoke(path, commerce.Publish{Visible: false, Version: 1}, http.StatusOK)
	public.invoke(get+mini+"/products/"+bean.ID, nil, http.StatusNotFound)
	admin.invoke(get+staff+"/settings", nil, http.StatusOK)
	employee.invoke(get+staff+"/settings", nil, http.StatusForbidden)
}

func TestStockHeaderIsScopedAndIndependentOfReservations(t *testing.T) {
	public, cfg := newClient(t)
	admin := public.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	sales := public.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	buyer := public.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	sku := fetch[[]commerce.Product](public, get+mini+productsPath, nil)[0]
	path := staff + "/skus/" + sku.ID + "/movements"
	check := func(actor client, status int, want string) {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "http://localhost"+path, nil)
		req.Header.Set(authorizationHeader, bearer+actor.token)
		req.Header.Set(originHeader, "http://127.0.0.1:5173")
		res := httptest.NewRecorder()
		public.handler.ServeHTTP(res, req)
		if res.Code != status || res.Header().Get("X-Stock-Version") != want {
			t.Fatalf("inventory header mismatch: status %d, version %q", res.Code, res.Header().Get("X-Stock-Version"))
		}
		if status == http.StatusOK && (res.Header().Get("Access-Control-Expose-Headers") != "X-Stock-Version" || !strings.HasPrefix(res.Body.String(), "[")) {
			t.Fatal("the Web client must see the version and an unchanged JSON array")
		}
	}
	check(sales, http.StatusForbidden, "")
	check(admin, http.StatusOK, "1")
	buyer.invoke(post+mini+ordersPath, commerce.OrderRequest{CustomerVersion: 1, Items: []commerce.LineRequest{{SKUID: sku.ID, Quantity: 1, ExpectedPriceFen: sku.PriceFen}}}, http.StatusOK)
	check(admin, http.StatusOK, "1")
	change := commerce.InventoryChange{QuantityDelta: 3, Reason: "receipt", Version: 1}
	admin.invoke(post+path, change, http.StatusOK)
	admin.invoke(post+path, change, http.StatusOK)
	check(admin, http.StatusOK, "2")
}

func TestSalesReportQueryPreflight(t *testing.T) {
	public, _ := newClient(t)
	const local = "http://127.0.0.1:5173"
	const dates = "?from=2026-01-01&to=2026-12-31"
	for _, tc := range []struct {
		origin, method, path string
		want                 int
	}{
		{local, http.MethodGet, salesReport + dates, http.StatusNoContent},
		{local, http.MethodPost, salesReport + dates, http.StatusBadRequest},
		{local, http.MethodGet, staff + ordersPath + dates, http.StatusBadRequest},
		{"", http.MethodGet, salesReport + dates, http.StatusBadRequest},
		{"https://example.invalid", http.MethodGet, salesReport + dates, http.StatusForbidden},
	} {
		req := httptest.NewRequest(http.MethodOptions, "http://localhost"+tc.path, nil)
		req.Header.Set(originHeader, tc.origin)
		req.Header.Set("Access-Control-Request-Method", tc.method)
		req.Header.Set("Access-Control-Request-Headers", authorizationHeader)
		w := httptest.NewRecorder()
		public.handler.ServeHTTP(w, req)
		if w.Code != tc.want || (tc.want == http.StatusNoContent && w.Header().Get("Access-Control-Allow-Origin") != tc.origin) {
			t.Fatalf("preflight %s %s from %q returned %d, expected %d", tc.method, tc.path, tc.origin, w.Code, tc.want)
		}
	}
}
