package httpapi

import (
	"net/http"
	"testing"

	"yuroast.local/server/internal/commerce"
)

// Exercises real routes and role checks, not lookup tables of canned success responses.
func TestFulfillmentBoundaries(t *testing.T) {
	public, cfg := newClient(t)
	buyer := public.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	admin := public.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	sales := public.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	const own = "/api/v1/mini/orders/YR000086"
	const other = "/api/v1/mini/orders/YR000085"
	const staffOwn = "/api/v1/staff/orders/YR000086"
	const caseList = "/api/v1/staff/cases"
	buyer.invoke(get+other+"/payment", nil, http.StatusNotFound)
	admin.invoke(post+own+"/payment", nil, http.StatusForbidden)
	buyer.invoke(post+own+"/payment", nil, http.StatusConflict)
	sales.invoke(get+caseList, nil, http.StatusForbidden)
	buyer.invoke(get+other+"/parcel", nil, http.StatusNotFound)
	admin.invoke(get+caseList, nil, http.StatusOK)
	buyer.invoke(post+own+"/received", nil, http.StatusConflict)
	sales.invoke(get+staffOwn+"/payment", nil, http.StatusOK)
	caseBody := map[string]any{"type": "REFUND", "reason": "not needed", "items": []map[string]any{{"skuId": "huakui", "quantity": 10}}}
	c := fetch[map[string]any](buyer, post+own+"/cases", caseBody)
	id, ok := c["id"].(string)
	if !ok || id == "" || c["status"] != "PENDING" || c["requestedFen"] != float64(168000) {
		t.Fatal("refund case did not use the original sale price")
	}
	ship := commerce.Shipment{Carrier: "test", TrackingNo: "send1"}
	admin.invoke(post+staffOwn+"/shipment", ship, http.StatusConflict)
	closeCase := post + caseList + "/" + id + "/close"
	admin.invoke(closeCase, map[string]any{"version": 2, "reason": "stale"}, http.StatusConflict)
	admin.invoke(closeCase, map[string]any{"version": 1, "reason": "resolved"}, http.StatusOK)
	admin.invoke(post+staffOwn+"/shipment", ship, http.StatusOK)
	buyer.invoke(get+own+"/parcel", nil, http.StatusOK)
	sales.invoke(put+staffOwn+"/shipment", ship, http.StatusForbidden)
	admin.invoke(put+staffOwn+"/shipment", map[string]any{"carrier": "test", "trackingNo": "send2", "reason": "typo", "version": 1}, http.StatusOK)
	o := fetch[commerce.Order](buyer, post+own+"/received", nil)
	if o.Status != commerce.Completed || o.TrackingNo != "send2" {
		t.Fatal("incorrect logistics state")
	}
	buyer.invoke(post+own+"/received", nil, http.StatusConflict)
	public.invoke(post+own+"/cases", caseBody, http.StatusUnauthorized)
}
