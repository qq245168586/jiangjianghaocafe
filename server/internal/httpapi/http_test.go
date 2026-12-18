package httpapi

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"yuroast.local/server/internal/commerce"
)

type client struct {
	t       *testing.T
	handler http.Handler
	token   string
}

func temporarySecret() string {
	var b [24]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b[:])
}

func newClient(t *testing.T) (client, Credentials) {
	t.Helper()
	service, err := commerce.OpenDemo("")
	if err != nil {
		t.Fatal(err)
	}
	cfg := Credentials{AdminPassword: temporarySecret(), SalesPassword: temporarySecret(), BuyerCode: temporarySecret()}
	handler, err := New(service, cfg)
	if err != nil {
		t.Fatal(err)
	}
	return client{t: t, handler: handler}, cfg
}

func (c client) invoke(pattern string, body any, want int) []byte {
	c.t.Helper()
	method, path, _ := strings.Cut(pattern, " ")
	var buffer bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buffer).Encode(body); err != nil {
			c.t.Fatal(err)
		}
	}
	r := httptest.NewRequest(method, "http://localhost"+path, &buffer)
	r.Header.Set(authorizationHeader, bearer+c.token)
	r.Header.Set(contentType, jsonType)
	r.Header.Set(idempotencyHeader, "request-1")
	w := httptest.NewRecorder()
	c.handler.ServeHTTP(w, r)
	if w.Code != want || w.Header().Get(contentType) != jsonType {
		c.t.Fatalf("%s got status %d expected %d", pattern, w.Code, want)
	}
	if want >= http.StatusBadRequest {
		var problem map[string]commerce.Code
		if err := json.Unmarshal(w.Body.Bytes(), &problem); err != nil || len(problem) != 1 || statusByCode[problem["code"]] != want {
			c.t.Fatalf("invalid error %s", w.Body.String())
		}
	}
	return w.Body.Bytes()
}

func fetch[T any](c client, pattern string, body any) T {
	c.t.Helper()
	var v T
	b := c.invoke(pattern, body, http.StatusOK)
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&v); err != nil {
		c.t.Fatalf("%s: %v", pattern, err)
	}
	return v
}

func (c client) signIn(path string, body any, role commerce.Role) client {
	c.t.Helper()
	if path == staff {
		body = c.sealed(loginPurpose, body)
	}
	got := fetch[session](c, post+path+sessionsPath, body)
	if got.User.Role != role || got.Token == "" {
		c.t.Fatal("invalid session")
	}
	c.token = got.Token
	return c
}

func TestLocalOrderFlow(t *testing.T) {
	public, cfg := newClient(t)
	admin := public.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	sales := public.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	buyer := public.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	if fetch[map[string]string](public, get+healthPath, nil)["status"] != healthOK {
		t.Fatal("health")
	}
	if len(fetch[[]commerce.User](admin, get+staff+"/sales", nil)) != 2 {
		t.Fatal("salespeople")
	}
	c := fetch[commerce.Customer](buyer, get+mini+"/customer", nil)
	p := fetch[[]commerce.Product](public, get+mini+"/products", nil)[0]
	if c.SalesID != commerce.SalesID || c.Version != 1 {
		t.Fatal("wrong buyer binding")
	}
	req := commerce.OrderRequest{CustomerVersion: c.Version, Items: []commerce.LineRequest{{SKUID: p.ID, Quantity: 2, ExpectedPriceFen: p.PriceFen}}}
	for _, client := range []client{admin, sales} {
		client.invoke(post+mini+ordersPath, req, http.StatusForbidden)
		client.invoke(post+staff+ordersPath, req, http.StatusNotFound)
	}
	order := fetch[commerce.Order](buyer, post+mini+ordersPath, req)
	replay := fetch[commerce.Order](buyer, post+mini+ordersPath, req)
	if order.ID != replay.ID || order.Status != commerce.Unpaid || order.TotalFen != p.PriceFen*2 {
		t.Fatal("new order")
	}
	for _, client := range []client{admin, sales} {
		messages := fetch[[]commerce.Message](client, get+staff+"/messages", nil)
		if len(messages) == 0 || messages[0].OrderID != order.ID {
			t.Fatal("missing message")
		}
		if o := fetch[commerce.Order](client, get+staff+ordersPath+"/"+order.ID, nil); o.ID != order.ID {
			t.Fatal("detail")
		}
	}
	if o := fetch[commerce.Order](buyer, get+mini+ordersPath+"/"+order.ID, nil); o.ID != order.ID {
		t.Fatal("mini detail")
	}
	ship := commerce.Shipment{Carrier: "demo", TrackingNo: "test-number"}
	admin.invoke(post+staff+ordersPath+"/"+order.ID+"/shipment", ship, http.StatusConflict)
	sales.invoke(post+staff+ordersPath+"/"+order.ID+"/shipment", ship, http.StatusForbidden)
	paidID := ""
	for _, o := range fetch[[]commerce.Order](admin, get+staff+ordersPath, nil) {
		if o.Status == commerce.ToShip && o.CustomerID != c.ID {
			paidID = o.ID
		}
	}
	if paidID == "" {
		t.Fatal("missing fixture")
	}
	sales.invoke(get+staff+ordersPath+"/"+paidID, nil, http.StatusNotFound)
	buyer.invoke(get+mini+ordersPath+"/"+paidID, nil, http.StatusNotFound)
	sent := fetch[commerce.Order](admin, post+staff+ordersPath+"/"+paidID+"/shipment", ship)
	if sent.Status != commerce.Shipped || sent.TrackingNo != ship.TrackingNo {
		t.Fatal("shipment")
	}
	if len(fetch[[]commerce.Order](buyer, get+mini+ordersPath, nil)) >= len(fetch[[]commerce.Order](admin, get+staff+ordersPath, nil)) {
		t.Fatal("cross-customer data")
	}
}

func TestCustomerEndpoints(t *testing.T) {
	public, cfg := newClient(t)
	admin := public.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	sales := public.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	body := commerce.Registration{Type: commerce.Company, Name: "sample", CreditCode: "91330108MA0YU0005X", LicenseRef: "fake-ref", Phone: "13800000000", Contact: "AB", Address: "12345"}
	created := fetch[commerce.Customer](sales, post+staff+customersPath, body)
	if created.SalesID != commerce.SalesID {
		t.Fatal("wrong auto owner")
	}
	body.Name = "another"
	admin.invoke(post+staff+customersPath, body, http.StatusConflict)
	path := put + staff + customersPath + "/" + created.ID + "/sales"
	change := commerce.Transfer{SalesID: commerce.AdminID, Version: created.Version}
	sales.invoke(path, change, http.StatusForbidden)
	moved := fetch[commerce.Customer](admin, path, change)
	if moved.SalesID != commerce.AdminID || moved.Version != created.Version+1 {
		t.Fatal("new owner")
	}
	for _, c := range fetch[[]commerce.Customer](sales, get+staff+customersPath, nil) {
		if c.ID == created.ID {
			t.Fatal("old owner still sees customer")
		}
	}
}

func TestIsolationAndInvalidBodies(t *testing.T) {
	public, cfg := newClient(t)
	if _, err := newSessions(Credentials{}); err == nil {
		t.Fatal("accepted blank credentials")
	}
	public.invoke(post+staff+sessionsPath, public.sealed(loginPurpose, staffLogin{commerce.BuyerID, cfg.BuyerCode}), http.StatusUnauthorized)
	public.invoke(post+mini+sessionsPath, miniLogin{cfg.AdminPassword}, http.StatusUnauthorized)
	public.invoke(get+staff+ordersPath, nil, http.StatusUnauthorized)
	public.invoke(post+staff+sessionsPath, map[string]string{"account": commerce.AdminID, "password": cfg.AdminPassword, "role": string(commerce.Admin)}, http.StatusBadRequest)
	buyer := public.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	buyer.invoke(get+staff+ordersPath, nil, http.StatusForbidden)
	for _, key := range []string{"totalFen", "status", "customerId", "salesId", "paidAt"} {
		buyer.invoke(post+mini+ordersPath, map[string]any{key: "override"}, http.StatusBadRequest)
	}
	admin := public.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	admin.invoke(post+staff+ordersPath+"/YR000086/payment", nil, http.StatusNotFound)
	admin.invoke(post+staff+ordersPath+"/YR000086/confirm-payment", nil, http.StatusNotFound)
	for _, body := range []string{"{}{}", "null", "{", strings.Repeat(" ", maxBody) + "{}"} {
		r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		r.Header.Set(contentType, jsonType)
		if _, err := read[staffLogin](r); err != commerce.InvalidInput {
			t.Fatal("accepted invalid body")
		}
	}
}

func TestLocalAccess(t *testing.T) {
	c, _ := newClient(t)
	const allowed = "http://127.0.0.1:5173"
	for _, test := range []struct {
		method, host, origin string
		want                 int
	}{
		{http.MethodOptions, "localhost", allowed, http.StatusNoContent},
		{http.MethodGet, "127.0.0.1:8080", "http://localhost:5173", http.StatusOK},
		{http.MethodGet, "localhost", "http://localhost:5174", http.StatusForbidden},
		{http.MethodGet, "example.com", allowed, http.StatusForbidden},
		{http.MethodGet, "localhost", "http://localhost.example.com:5173", http.StatusForbidden},
		{http.MethodGet, "localhost", "http://localhost:4000", http.StatusForbidden},
	} {
		r := httptest.NewRequest(test.method, "http://"+test.host+healthPath, nil)
		r.Header.Set("Origin", test.origin)
		w := httptest.NewRecorder()
		c.handler.ServeHTTP(w, r)
		if w.Code != test.want {
			t.Errorf("%s %s got %d", test.host, test.origin, w.Code)
		}
		if w.Code < http.StatusBadRequest && w.Header().Get("Access-Control-Allow-Origin") != test.origin {
			t.Fatal("missing CORS header")
		}
	}
}
