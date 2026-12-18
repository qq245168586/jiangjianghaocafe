package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"

	"yuroast.local/server/internal/commerce"
)

func TestStaffLifecycle(t *testing.T) {
	code := temporarySecret()
	t.Setenv("CAFE_MOCK_OTP", code)
	c, cfg := newClient(t)
	a := c.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	user := c.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	user.invoke(get+staff+"/employees", nil, 403)
	a.invoke(get+staff+"/employees", nil, 200)
	a.invoke(put+staff+"/preferences", map[string]any{"pushEnabled": false}, 200)
	a.invoke(put+staff+"/preferences", map[string]any{}, 400)
	phone := "13800001888"
	proof := func(actor client, purpose, mobile string) string {
		var out struct{ ID, Proof string }
		raw := actor.invoke(post+version+"/common/challenges", map[string]any{"mobile": mobile, "purpose": purpose}, 200)
		if json.Unmarshal(raw, &out) != nil || out.ID == "" {
			t.Fatal("challenge")
		}
		body := map[string]any{"challengeId": out.ID, "code": code}
		raw = actor.invoke(post+version+"/common/verifications", body, 200)
		if json.Unmarshal(raw, &out) != nil || out.Proof == "" {
			t.Fatal("proof")
		}
		actor.invoke(post+version+"/common/verifications", body, 401)
		return out.Proof
	}
	invite := map[string]any{"name": "Fixture Sales", "phone": phone, "role": commerce.Sales}
	var ack struct{ ID string }
	if err := json.Unmarshal(a.invoke(post+staff+"/employees", invite, 200), &ack); err != nil {
		t.Fatal(err)
	}
	activation := passwordChange{proof(c, "ACTIVATE", phone), temporarySecret()}
	sealed := c.sealed(resetPurpose, activation)
	c.invoke(post+changeRoute, sealed, http.StatusOK)
	c.invoke(post+changeRoute, sealed, http.StatusBadRequest)
	c.invoke(post+changeRoute, c.sealed(resetPurpose, activation), http.StatusUnauthorized)
	initial := staffLogin{ack.ID, activation.Password}
	employee := c.signIn(staff, initial, commerce.Sales)
	employee.invoke(get+staff+"/profile", nil, http.StatusOK)
	reset := passwordChange{proof(c, "RESET", phone), temporarySecret()}
	c.invoke(post+changeRoute, reset, http.StatusBadRequest)
	c.invoke(post+changeRoute, c.sealed(resetPurpose, reset), http.StatusOK)
	employee.invoke(get+staff+"/profile", nil, http.StatusUnauthorized)
	c.invoke(post+signInRoute, c.sealed(loginPurpose, initial), http.StatusUnauthorized)
	employee = c.signIn(staff, staffLogin{ack.ID, reset.Password}, commerce.Sales)
	employee.invoke(get+staff+"/profile", nil, http.StatusOK)
	req := map[string]any{"status": "FROZEN", "version": 1, "proof": proof(a, "STEP_UP", "13800001001")}
	a.invoke(put+staff+"/employees/"+ack.ID+"/status", req, 200)
	employee.invoke(get+staff+"/profile", nil, http.StatusUnauthorized)
}

func TestStrictOpenAPIFields(t *testing.T) {
	type preferences struct {
		Push bool `json:"push"`
	}
	if !canonicalCommand[preferences]([]byte(`{"push":false}`)) || canonicalCommand[preferences]([]byte(`{}`)) {
		t.Fatal("boolean, including false, must be supplied")
	}
}

func TestMessageReadReceiptIsScopedAndOptional(t *testing.T) {
	c, cfg := newClient(t)
	admin := c.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	sales := c.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	type marker struct {
		ID, OrderID string
		Read        *bool
	}
	inbox := func(actor client) []marker {
		var rows []marker
		if err := json.Unmarshal(actor.invoke(get+staff+messagesPath, nil, 200), &rows); err != nil || len(rows) == 0 {
			t.Fatalf("inbox: %v", err)
		}
		return rows
	}
	first := inbox(sales)[0]
	if first.Read != nil {
		t.Fatal("unread messages must retain the v1 shape")
	}
	path := put + staff + messagesPath + "/" + first.ID + "/read"
	admin.invoke(path, nil, 404)
	sales.invoke(path, nil, 200)
	sales.invoke(path, nil, 200)
	again := inbox(sales)[0]
	if again.ID != first.ID || again.Read == nil || !*again.Read {
		t.Fatal("missing read marker after acknowledgement")
	}
	for _, row := range inbox(admin) {
		if row.OrderID == first.OrderID {
			if row.Read != nil || row.ID == first.ID {
				t.Fatal("read receipt leaked between staff accounts")
			}
			return
		}
	}
	t.Fatal("the owner did not receive an independent notification")
}
