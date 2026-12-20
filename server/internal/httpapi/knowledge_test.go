package httpapi

import (
	"bytes"
	"net/http"
	"strings"
	"testing"
	"yuroast.local/server/internal/commerce"
)

func TestKnowledgePermissionsAndWire(t *testing.T) {
	const root = staff + "/knowledge"
	const folders = root + "/folders"
	const articles = root + "/articles"
	const search = root + "/search"
	dispatchKey := temporarySecret()
	t.Setenv("CAFE_ORDER_PASSWORD", dispatchKey)
	guest, cfg := newClient(t)
	var log bytes.Buffer
	guest.handler = AccessLog(guest.handler, &log)
	admin := guest.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	sales := guest.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	buyer := guest.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	dispatch := guest.signIn(staff, staffLogin{commerce.OrderManagerID, dispatchKey}, commerce.OrderManager)
	guest.invoke(get+root, nil, http.StatusUnauthorized)
	for _, c := range []client{dispatch, buyer} {
		c.invoke(get+root, nil, http.StatusForbidden)
		c.invoke(get+articles+"/secret", nil, http.StatusForbidden)
		c.invoke(post+search, map[string]string{"query": "manual"}, http.StatusForbidden)
	}
	for _, forbidden := range []string{post + folders, put + folders + "/id", post + folders + "/id/delete", post + articles, put + articles + "/id", post + articles + "/id/delete"} {
		sales.invoke(forbidden, nil, http.StatusForbidden)
	}
	tree := fetch[map[string][]any](sales, get+root, nil)
	if len(tree) != 2 || tree["folders"] == nil || tree["articles"] == nil {
		t.Fatal(tree)
	}
	draft := map[string]any{"version": 0, "name": "品控", "parentId": ""}
	folder := fetch[map[string]any](admin, post+folders, draft)
	folderPath := folders + "/" + folder["id"].(string)
	draft["version"] = 1
	draft["name"] = "问答"
	updated := fetch[map[string]any](admin, put+folderPath, draft)
	if updated["version"] != 2. || updated["name"] != draft["name"] {
		t.Fatal(updated)
	}
	admin.invoke(put+folderPath, draft, http.StatusConflict)
	text := `[{"type":"paragraph","children":[{"type":"text","text":"` + strings.Repeat("x", maxBody) + `保密工厂"}]}]`
	in := map[string]any{"title": "内部资料", "content": text, "folderId": folder["id"], "version": 0}
	doc := fetch[map[string]any](admin, post+articles, in)
	path := articles + "/" + doc["id"].(string)
	if doc["version"] != 1. || doc["updatedAt"] == "" || doc["updatedBy"] == "" {
		t.Fatal("missing metadata")
	}
	if read := fetch[map[string]any](sales, get+path, nil); read["content"] != text {
		t.Fatal("missing body")
	}
	if bytes.Contains(sales.invoke(get+root, nil, http.StatusOK), []byte("content")) {
		t.Fatal("body in tree")
	}
	query := map[string]string{"query": "保密工厂"}
	result := fetch[map[string][]map[string]any](sales, post+search, query)
	if len(result["hits"]) != 1 || !strings.Contains(result["hits"][0]["snippet"].(string), query["query"]) || result["hits"][0]["content"] != nil {
		t.Fatal(result)
	}
	sales.invoke(post+search, map[string]string{"query": strings.Repeat(" ", maxBody)}, http.StatusBadRequest)
	admin.invoke(post+articles, map[string]string{"title": "invalid"}, http.StatusBadRequest)
	admin.invoke(post+folderPath+"/delete", map[string]int{"version": 2}, http.StatusConflict)
	in["version"] = 1
	in["title"] = "改名"
	fetch[map[string]any](admin, put+path, in)
	admin.invoke(put+path, in, http.StatusConflict)
	admin.invoke(post+path+"/delete", map[string]int{"version": 1}, http.StatusConflict)
	for _, item := range []string{path, folderPath} {
		ack := fetch[map[string]string](admin, post+item+"/delete", map[string]int{"version": 2})
		if len(ack) != 1 || !strings.HasSuffix(item, "/"+ack["id"]) {
			t.Fatal(ack)
		}
	}
	sales.invoke(get+path, nil, http.StatusNotFound)
	if strings.Contains(log.String(), query["query"]) || strings.Contains(log.String(), doc["id"].(string)) {
		t.Fatal("recorded document data in log")
	}
}
