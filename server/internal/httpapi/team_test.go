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
	reset := map[string]any{"proof": proof(c, "ACTIVATE", phone), "newPassword": temporarySecret()}
	c.invoke(post+staff+"/password", reset, 200)
	c.invoke(post+staff+"/password", reset, 401)
	employee := c.signIn(staff, staffLogin{ack.ID, reset["newPassword"].(string)}, commerce.Sales)
	employee.invoke(get+staff+"/profile", nil, 200)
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
