package httpapi

import (
	"net/http"
	"reflect"
	"testing"

	"yuroast.local/server/internal/commerce"
)

func TestCategoryOptionsWireCompatibility(t *testing.T) {
	guest, cfg := newClient(t)
	admin := guest.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	sales := guest.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	groups := []any{
		map[string]any{"name": "Color", "values": []any{"Blue", "White"}, "multiple": true},
		map[string]any{"name": "Material", "values": []any{}},
	}
	input := map[string]any{"name": "Cups", "tags": []string{}, "attributeNames": []string{"Color", "Material"}, "attributeOptions": groups}
	sales.invoke(post+categoryList, input, http.StatusForbidden)
	created := fetch[map[string]any](admin, post+categoryList, input)
	if !reflect.DeepEqual(created["attributeOptions"], groups) {
		t.Fatal("options changed while saving", created)
	}
	path := categoryList + "/" + created["id"].(string)
	input["version"] = 1
	sales.invoke(put+path, input, http.StatusForbidden)
	rows := fetch[[]map[string]any](sales, get+categoryList, nil)
	if len(rows) != 2 || !reflect.DeepEqual(rows[1], created) {
		t.Fatal("sales cannot read current options", rows)
	}
	for _, bad := range []any{
		nil, "bad", []any{nil}, []any{map[string]any{"name": "Color"}},
		[]any{map[string]any{"name": "Color", "values": nil}},
		[]any{map[string]any{"name": "Color", "values": []any{nil}}},
		[]any{map[string]any{"name": "Color", "values": []string{}, "multiple": nil}},
		[]any{map[string]any{"name": "Color", "values": []string{}, "multiple": "true"}},
		[]any{map[string]any{"name": "Color", "values": []string{}, "extra": false}},
		[]any{map[string]any{"name": "Unknown", "values": []string{"A"}}},
	} {
		input["attributeOptions"] = bad
		admin.invoke(put+path, input, http.StatusBadRequest)
	}
	delete(input, "attributeOptions")
	updated := fetch[map[string]any](admin, put+path, input)
	if !reflect.DeepEqual(updated["attributeOptions"], groups) {
		t.Fatal("older client cleared existing options")
	}
	input["attributeOptions"] = []any{}
	admin.invoke(put+path, input, http.StatusConflict)
	input["version"] = 2
	cleared := fetch[map[string]any](admin, put+path, input)
	if !reflect.DeepEqual(cleared["attributeOptions"], []any{}) {
		t.Fatal("explicit empty list did not clear all options")
	}
}
