package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"yuroast.local/server/internal/commerce"
	"yuroast.local/server/internal/push"
)

type pushSink chan [2]string

func (s pushSink) Send(_ context.Context, token, id string) push.Result {
	s <- [2]string{token, id}
	return push.Delivered
}

func TestDeviceOrderDelivery(t *testing.T) {
	service, err := commerce.OpenDemo("")
	if err != nil {
		t.Fatal(err)
	}
	sink := make(pushSink, 6)
	service.StartPush(t.Context(), sink)
	cfg := Credentials{temporarySecret(), temporarySecret(), temporarySecret()}
	h, err := New(service, cfg)
	if err != nil {
		t.Fatal(err)
	}
	c := client{t: t, handler: h}
	admin := c.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	seller := c.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	buyer := c.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	path := version + "/app/devices/phone"
	in := device{"IOS", strings.Repeat("ad", 32)}
	seller.invoke(put+path, in, 200)
	seller.invoke(put+path, in, 200)
	admin.invoke(remove+path, nil, 404)
	buyer.invoke(put+path, in, 403)
	admin.invoke(put+path, device{"IOS", strings.Repeat("ce", 32)}, 404)
	p := service.Products()[0]
	b := commerce.OrderRequest{CustomerVersion: 1, Items: []commerce.LineRequest{{SKUID: p.ID, Quantity: 1, ExpectedPriceFen: p.PriceFen}}}
	for range 2 {
		buyer.invoke(post+mini+ordersPath, b, 200)
	}
	msg := fetch[[]commerce.Message](seller, get+staff+messagesPath, nil)[0]
	select {
	case got := <-sink:
		if got != [2]string{in.Token, msg.ID} {
			t.Fatal("routing")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("push not scheduled")
	}
	seller.invoke(remove+logoutPath, nil, 200)
	seller.invoke(put+path, in, 401)
	admin.invoke(put+path, device{"IOS", strings.Repeat("ce", 32)}, 200)
	admin.invoke(remove+path, nil, 200)
	if len(sink) > 0 {
		t.Fatal("replayed order pushed twice")
	}
}

func TestDeviceTransportHint(t *testing.T) {
	svc, err := commerce.OpenDemo("")
	if err != nil {
		t.Fatal(err)
	}
	cfg := Credentials{temporarySecret(), temporarySecret(), temporarySecret()}
	h, err := New(svc, cfg)
	if err != nil {
		t.Fatal(err)
	}
	c := client{t: t, handler: h}
	user := c.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	bind := func(id, platform, hint string) {
		t.Helper()
		raw, _ := json.Marshal(device{Platform: platform, Token: strings.Repeat("bc", 32)})
		req := httptest.NewRequest(http.MethodPut, "http://localhost"+version+"/app/devices/"+id, bytes.NewReader(raw))
		req.Header.Set(authorizationHeader, bearer+user.token)
		req.Header.Set(contentType, jsonType)
		resp := httptest.NewRecorder()
		h.ServeHTTP(resp, req)
		var ack commerce.Ack
		if resp.Code != 200 || resp.Header().Get("X-Push-Transport") != hint || json.Unmarshal(resp.Body.Bytes(), &ack) != nil || ack.State != "BOUND" || ack.ID != id || strings.Contains(resp.Body.String(), strings.Repeat("bc", 32)) {
			t.Fatal("unexpected transport or ack")
		}
	}
	bind("disabled", "IOS", "")
	svc.StartPush(t.Context(), make(pushSink, 3))
	bind("enabled", "IOS", "apns")
	bind("other", "ANDROID", "")
	user.invoke(put+staff+"/preferences", preference{}, 200)
	bind("enabled", "IOS", "")
}
