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
