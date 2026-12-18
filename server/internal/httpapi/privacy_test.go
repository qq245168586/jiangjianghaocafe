package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"yuroast.local/server/internal/commerce"
)

func TestNoSensitiveEcho(t *testing.T) {
	guest, cfg := newClient(t)
	admin := guest.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	sales := guest.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	b := commerce.Registration{Type: commerce.Company, Name: "Coffee", Phone: "13800001122", Contact: "Buyer", Address: "Some private place", CreditCode: "91330108MA0YU0005X", LicenseRef: "private-ref"}
	c := fetch[commerce.Customer](sales, post+staff+customersPath, b)
	moved := fetch[commerce.Customer](admin, put+staff+customersPath+"/"+c.ID+salesPath, commerce.Transfer{SalesID: commerce.AdminID, Version: c.Version})
	for _, v := range []commerce.Customer{c, moved} {
		if v.Phone != "138****1122" || v.Address != "****" || v.Contact == b.Contact {
			t.Error("revealed registration information")
		}
	}
	for _, v := range fetch[[]commerce.Customer](admin, get+staff+customersPath, nil) {
		if v.Address != "****" || !strings.Contains(v.Phone, "****") || v.Contact == b.Contact {
			t.Error("customer list reveals PII")
		}
	}
}

func TestRevokeOnlyCurrentSession(t *testing.T) {
	guest, cfg := newClient(t)
	for _, path := range []string{staff, mini} {
		login := func() client {
			if path == staff {
				return guest.signIn(path, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
			}
			return guest.signIn(path, miniLogin{cfg.BuyerCode}, commerce.Buyer)
		}
		one, two := login(), login()
		pattern := "DELETE /api/v1/common/sessions/current"
		guest.invoke(pattern, nil, http.StatusUnauthorized)
		res := one.invoke(pattern, nil, http.StatusOK)
		if strings.Contains(string(res), one.token) {
			t.Fatal("returned token on revoke")
		}
		one.invoke(get+path+ordersPath, nil, http.StatusUnauthorized)
		one.invoke(pattern, nil, http.StatusUnauthorized)
		two.invoke(get+path+ordersPath, nil, http.StatusOK)
	}
}

func TestStrictRequestKeysAndSecrets(t *testing.T) {
	guest, cfg := newClient(t)
	user := guest.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	for _, tc := range []struct {
		path, method, body string
		double             bool
	}{
		{staff + sessionsPath, http.MethodPost, "{\"account\":\"sales\",\"account\":\"admin\",\"password\":\"" + cfg.AdminPassword + "\"}", false},
		{staff + sessionsPath, http.MethodPost, "{\"Account\":\"admin\",\"password\":\"" + cfg.AdminPassword + "\"}", false},
		{staff + ordersPath + "?access_token=secret", http.MethodGet, "", false},
		{staff + ordersPath, http.MethodGet, "{}", false},
		{staff + ordersPath, http.MethodGet, "", true},
	} {
		r := httptest.NewRequest(tc.method, "http://localhost"+tc.path, strings.NewReader(tc.body))
		r.Header.Set(contentType, jsonType)
		r.Header.Set(authorizationHeader, bearer+user.token)
		if tc.double {
			r.Header.Add(authorizationHeader, bearer+user.token)
		}
		w := httptest.NewRecorder()
		guest.handler.ServeHTTP(w, r)
		if w.Code != http.StatusBadRequest || w.Header().Get("Cache-Control") != "no-store" || strings.Contains(w.Body.String(), cfg.AdminPassword) {
			t.Errorf("ambiguous request -> %d", w.Code)
		}
	}
	for _, body := range []string{
		"{\"customerVersion\":1,\"items\":[{\"skuId\":\"x\",\"quantity\":1,\"Quantity\":2,\"expectedPriceFen\":1}]}",
		"{\"customerVersion\":1,\"items\":[null]}",
		"{\"customerVersion\":1,\"items\":[{\"skuId\":\"x\",\"quantity\":2,\"quantity\":1,\"expectedPriceFen\":1}]}",
	} {
		r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		r.Header.Set(contentType, jsonType)
		if _, err := read[commerce.OrderRequest](r); err != commerce.InvalidInput {
			t.Error("ambiguous nested object accepted")
		}
	}
}
