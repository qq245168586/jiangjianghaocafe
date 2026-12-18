package httpapi

import (
	"net/http"
	"reflect"
	"strings"
	"testing"

	"yuroast.local/server/internal/commerce"
)

func TestOrderManagerPermissions(t *testing.T) {
	password := temporarySecret()
	t.Setenv("CAFE_ORDER_PASSWORD", password)
	c, cfg := newClient(t)
	admin := c.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	c.invoke(post+staff+sessionsPath, c.sealed(loginPurpose, staffLogin{"orders", cfg.AdminPassword}), http.StatusUnauthorized)
	m := c.signIn(staff, staffLogin{commerce.OrderManagerID, password}, commerce.OrderManager)
	if u := fetch[commerce.User](m, get+staff+"/profile", nil); u.ID != "orders" || u.Name == "" || u.Role != "ORDER_MANAGER" {
		t.Fatal("profile")
	}
	rows := fetch[[]commerce.Order](m, get+staff+ordersPath, nil)
	if len(rows) == 0 || !reflect.DeepEqual(rows, fetch[[]commerce.Order](admin, get+staff+ordersPath, nil)) {
		t.Fatal("not all orders visible")
	}
	for _, row := range rows {
		path := get + staff + ordersPath + "/" + row.ID
		if got := fetch[commerce.Order](m, path, nil); !reflect.DeepEqual(got, row) {
			t.Fatal("detail")
		}
		payment := fetch[commerce.PayState](m, path+paySuffix, nil)
		if payment.OrderID != row.ID || payment.Status != row.Status {
			t.Fatal("payment")
		}
	}
	const path = staff + ordersPath + "/YR000086"
	const shipment = path + "/shipment"
	m.invoke(post+shipment, commerce.Shipment{}, http.StatusBadRequest)
	in := commerce.Shipment{Carrier: "carrier", TrackingNo: "tracking"}
	for range 2 {
		sent := fetch[commerce.Order](m, post+shipment, in)
		if sent.Status != commerce.Shipped || sent.Shipment != in {
			t.Fatal("shipment")
		}
	}
	if got := fetch[commerce.Parcel](m, get+path+parcelSuffix, nil); got.TrackingNo != in.TrackingNo {
		t.Fatal("parcel")
	}
	audit := fetch[[]commerce.AuditEntry](admin, get+staff+"/audit", nil)
	if len(audit) == 0 || audit[0].Actor != commerce.OrderManagerID || audit[0].Action != "ship" {
		t.Fatal("missing shipment audit")
	}
	for _, pattern := range []string{
		get + staffList, post + staffList, get + staff + "/audit", get + staff + customersPath, get + staff + salesPath,
		get + staff + messagesPath, put + staff + messagesPath + "/item/read", put + staff + "/preferences",
		get + catalogCollection, get + salesReport, post + exportCollection, get + settingsRoute,
		post + commonFiles, get + commonFiles + "/item/link", post + commonFiles + "/item/ocr",
		put + devicePath, remove + devicePath, get + printRoute, post + path + noteSuffix, put + shipment,
		get + staff + caseListPath, post + staff + caseItemPath + refundSuffix, post + mini + orderPath + paySuffix,
		get + mini + ordersPath, post + mini + ordersPath, put + staff + assignmentPath,
	} {
		m.invoke(strings.ReplaceAll(pattern, "{id}", "YR000086"), nil, http.StatusForbidden)
	}
	m.invoke(remove+logoutPath, nil, http.StatusOK)
	m.invoke(get+staff+ordersPath, nil, http.StatusUnauthorized)
}

func TestOrderManagerInvitationWithoutBootstrap(t *testing.T) {
	t.Setenv("CAFE_ORDER_PASSWORD", "")
	otp := temporarySecret()
	t.Setenv("CAFE_MOCK_OTP", otp)
	c, cfg := newClient(t)
	c.invoke(post+staff+sessionsPath, c.sealed(loginPurpose, staffLogin{commerce.OrderManagerID, cfg.SalesPassword}), http.StatusUnauthorized)
	admin := c.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	invite := commerce.StaffInvite{Name: "Dispatch", Phone: "13800001887", Role: commerce.OrderManager}
	ack := fetch[commerce.Ack](admin, post+staffList, invite)
	if ack.State != "INVITED" {
		t.Fatal("invitation")
	}
	password := temporarySecret()
	c.invoke(post+staff+sessionsPath, c.sealed(loginPurpose, staffLogin{ack.ID, password}), http.StatusUnauthorized)
	id := fetch[commerce.Ack](c, post+commonPrefix+"/challenges", challenge{invite.Phone, "ACTIVATE"}).ID
	proof := fetch[commerce.Verification](c, post+commonPrefix+"/verifications", verify{id, otp}).Proof
	c.invoke(post+staff+"/password", c.sealed(resetPurpose, passwordChange{proof, password}), http.StatusOK)
	m := c.signIn(staff, staffLogin{invite.Phone, password}, commerce.OrderManager)
	m.invoke(get+staff+ordersPath, nil, http.StatusOK)
	m.invoke(get+staff+salesPath, nil, http.StatusForbidden)
}
