package httpapi

import (
	"testing"
	"yuroast.local/server/internal/commerce"
)

func TestBootstrapStaffHasNoFastHash(t *testing.T) {
	password := temporarySecret()
	t.Setenv("CAFE_ORDER_PASSWORD", password)
	auth, err := newSessions(Credentials{AdminPassword: password, SalesPassword: password, BuyerCode: temporarySecret()})
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{commerce.AdminID, commerce.SalesID, commerce.OrderManagerID} {
		if _, ok := auth.credentials[id]; ok {
			t.Fatal("fast staff digest retained")
		}
		if !auth.passwords[id].Matches(password) || auth.passwords[id].Matches(temporarySecret()) {
			t.Fatal("invalid staff verifier")
		}
	}
}
