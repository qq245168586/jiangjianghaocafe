package commerce

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"testing"
)

// Stock alerts and the edit revision belong only in the owner's catalog.
// A buyer or salesperson can keep seeing the sellable SKU without those fields.
func TestAdminCatalogCanEditSpecWithoutLosingThreshold(t *testing.T) {
	s, a := demo(t)
	rows, err := s.Catalog(a.admin)
	if err != nil || len(rows) == 0 || len(rows[0].SKUs) == 0 {
		t.Fatal("missing catalog", err)
	}
	find := func(actor User) Product {
		t.Helper()
		entries, err := s.Catalog(actor)
		if err != nil || len(entries) == 0 || len(entries[0].SKUs) == 0 {
			t.Fatal("catalog unavailable", err)
		}
		return entries[0].SKUs[0]
	}
	row := rows[0]
	sku := row.SKUs[0]
	if sku.SpecVersion != 1 || sku.Threshold != 0 || sku.SpecCode != sku.ID {
		t.Fatalf("missing revision or zero threshold for %q", sku.ID)
	}
	input := Spec{Code: "new-code", PriceFen: sku.PriceFen, WeightGrams: sku.WeightGrams,
		Threshold: 8, Version: sku.SpecVersion}
	if _, err := s.EditSKU(a.admin, row.ID, sku.ID, input); err != nil {
		t.Fatal(err)
	}
	got := find(a.admin)
	if got.SpecCode != input.Code || got.SpecVersion != 2 || got.Threshold != input.Threshold {
		t.Fatal("edit metadata not refreshed")
	}
	got.Threshold = 999
	if find(a.admin).Threshold != input.Threshold {
		t.Fatal("caller changed stored settings")
	}
	if _, err = s.EditSKU(a.admin, row.ID, sku.ID, input); err != InvalidStatus {
		t.Fatal("accepted stale version", err)
	}
	input.Version = 0
	input.PriceFen++
	if _, err = s.EditSKU(a.admin, row.ID, sku.ID, input); err != InvalidStatus {
		t.Fatal("concurrent create replaced an existing SKU", err)
	}
	if find(a.admin).PriceFen != sku.PriceFen {
		t.Fatal("conflicting create changed the price")
	}
	public, err := s.ProductDetail(row.ID)
	if err != nil || len(public.SKUs) == 0 {
		t.Fatal("missing product", err)
	}
	for _, other := range []Product{find(a.sales), public.SKUs[0]} {
		body, err := json.Marshal(other)
		if err != nil {
			t.Fatal(err)
		}
		var fields map[string]any
		if err := json.Unmarshal(body, &fields); err != nil {
			t.Fatal(err)
		}
		for _, key := range []string{"threshold", "specVersion", "specCode"} {
			if _, exposed := fields[key]; exposed {
				t.Fatalf("exposed %q to non-owner", key)
			}
		}
	}
}

func TestPublishedProductPhotoOnlyForActiveSales(t *testing.T) {
	s, a := demo(t)
	pixel, err := base64.StdEncoding.DecodeString(testPixel)
	if err != nil {
		t.Fatal(err)
	}
	upload := func(kind string) string {
		t.Helper()
		in := Upload{Kind: kind, Bytes: len(pixel), ContentType: clientPNG, SHA256: clientDigest(pixel)}
		ticket, err := s.BeginClientUpload(a.admin, in)
		if err != nil {
			t.Fatal(err)
		}
		if err := s.PutClientBytes(ticket.UploadURL, in.ContentType, pixel); err != nil {
			t.Fatal(err)
		}
		return ticket.Ref
	}
	ref := upload(clientProduct)
	draft, err := s.CreateBean(a.admin, Bean{Name: "coffee", Origin: "farm", Category: "test", Roast: "dark",
		Flavor: "floral", MainImage: ref})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.ClientFileLink(a.sales, ref); err != NotFound {
		t.Fatal("draft exposed")
	}
	spec := Spec{Code: "beans-A", WeightGrams: 250, PriceFen: 6690}
	if _, err := s.EditSKU(a.admin, draft.ID, spec.Code, spec); err != nil {
		t.Fatal(err)
	}
	if _, err := s.PublishBean(a.admin, draft.ID, Publish{Visible: true, Version: 2}); err != nil {
		t.Fatal(err)
	}
	for _, private := range []string{upload(clientLicense), upload(clientProduct)} {
		if _, err := s.ClientFileLink(a.sales, private); err != NotFound {
			t.Fatal("unattached upload exposed to sales")
		}
	}
	if _, err := s.ClientFileLink(a.buyer, ref); err != NotFound {
		t.Fatal("expanded buyer permissions")
	}
	link, err := s.ClientFileLink(a.sales, ref)
	if err != nil {
		t.Fatal("active sales needs catalog photo", err)
	}
	if got, mime, err := s.GetClientBytes(link.URL); err != nil || !bytes.Equal(got, pixel) || mime != clientPNG {
		t.Fatal("incorrect photo", err)
	}
	unused, err := s.ClientFileLink(a.sales, ref)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.PublishBean(a.admin, draft.ID, Publish{Visible: false, Version: 3}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.GetClientBytes(unused.URL); err != NotFound {
		t.Fatal("redeemed a link after unlisting")
	}
	if _, err := s.ClientFileLink(a.sales, ref); err != NotFound {
		t.Fatal("unlisted photo available to sales")
	}
	if _, err := s.PublishBean(a.admin, draft.ID, Publish{Visible: true, Version: 4}); err != nil {
		t.Fatal(err)
	}
	unused, err = s.ClientFileLink(a.sales, ref)
	if err != nil {
		t.Fatal(err)
	}
	employee := s.data.Team.Workers[a.sales.ID]
	employee.Status = frozen
	s.data.Team.Workers[a.sales.ID] = employee
	if _, err := s.ClientFileLink(a.sales, ref); err != NotFound {
		t.Fatal("issued a link for inactive sales")
	}
	if _, _, err := s.GetClientBytes(unused.URL); err == nil {
		t.Fatal("redeemed a link after account suspension")
	}
}
