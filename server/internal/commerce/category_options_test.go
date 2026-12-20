package commerce

import (
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestCategoryOptionsNormalizeAndValidate(t *testing.T) {
	s, a := demo(t)
	group := func(name string, values ...string) CategoryAttributeOptions {
		return CategoryAttributeOptions{Name: name, Values: values}
	}
	input := gearCategory()
	options := []CategoryAttributeOptions{
		{Name: "Colour", Values: []string{"Red、White"}, Multiple: true},
	}
	tooMany := []string{"A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"}
	for _, bad := range [][]CategoryAttributeOptions{
		options, {group("Missing", "A")}, {group("Colour", "  ")}, {group("Colour", "A", " a ")},
		{group("Colour", "A"), group("colour", "B")}, {group("Colour", tooMany...)},
		{group("Colour", "A\nB")}, {group("Colour", strings.Repeat("豆", 33))},
	} {
		input.AttributeOptions = &bad
		if _, err := s.CreateCategory(a.admin, input); err != InvalidInput {
			t.Fatal("accepted invalid options", bad, err)
		}
	}
	valid := []CategoryAttributeOptions{group(" colour ", " Red ", "Red、White", strings.Repeat("豆", 32))}
	input.AttributeOptions = &valid
	c, err := s.CreateCategory(a.admin, input)
	if err != nil || c.AttributeOptions == nil || len(*c.AttributeOptions) != 1 {
		t.Fatal("valid choices were rejected", err)
	}
	valid[0].Values[0] = "bad"
	(*c.AttributeOptions)[0].Values[0] = "bad"
	(*c.AttributeOptions)[0].Name = "bad"
	rows, err := s.Categories(a.sales)
	if err != nil || len(rows) != 2 || rows[1].AttributeOptions == nil {
		t.Fatal(err)
	}
	want := []CategoryAttributeOptions{group("Colour", "Red", "Red、White", strings.Repeat("豆", 32))}
	if !reflect.DeepEqual(*rows[1].AttributeOptions, want) {
		t.Fatal("normalization or deep-copy failure", rows[1].AttributeOptions)
	}
}

func TestCategoryOptionsTemplateAndFreeValues(t *testing.T) {
	s, a := demo(t)
	rows, err := s.Categories(a.admin)
	if err != nil || rows[0].AttributeOptions == nil {
		t.Fatal("missing coffee template", err)
	}
	c := rows[0]
	choices := map[string]CategoryAttributeOptions{}
	for _, group := range *c.AttributeOptions {
		choices[group.Name] = group
	}
	roast, flavor := choices["烘焙度"], choices["风味"]
	if roast.Multiple || !slices.Contains(roast.Values, "中烘") || !slices.Contains(roast.Values, "深烘") ||
		!flavor.Multiple || !slices.Contains(flavor.Values, "果香") {
		t.Fatal("missing default choices", choices)
	}
	product := draftWithSpec(coffeeCategory, nil)
	product.Category, product.Roast, product.Flavor = c.Name, "中烘", "果香、柚子"
	product.Attributes = []ProductAttribute{{Name: "烘焙度", Value: product.Roast}, {Name: "风味", Value: product.Flavor}}
	draft, err := s.CreateBean(a.admin, product)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.PublishBean(a.admin, draft.ID, Publish{Visible: true, Version: draft.Bean.Version}); err != nil {
		t.Fatal(err)
	}
	before, err := s.ProductDetail(draft.ID)
	if err != nil || before.SKUs[0].Flavor != product.Flavor || !reflect.DeepEqual(before.SKUs[0].Attributes, product.Attributes) {
		t.Fatal("selected and custom values not preserved", err)
	}
	// A pre-options client removes one attribute name from the template.
	c.AttributeOptions = nil
	c.AttributeNames = []string{"风味"}
	updated, err := s.UpdateCategory(a.admin, c.ID, c.CategoryInput)
	if err != nil || updated.AttributeOptions == nil || !reflect.DeepEqual(*updated.AttributeOptions, []CategoryAttributeOptions{flavor}) {
		t.Fatal("legacy update did not keep only matching groups", err)
	}
	after, err := s.ProductDetail(draft.ID)
	if err != nil || !reflect.DeepEqual(before, after) {
		t.Fatal("category edit overwrote product values", err)
	}
}

func TestCategoryOptionsUpgradeAndSQLiteReopen(t *testing.T) {
	t.Setenv(testKeyEnv, randomKey(t))
	t.Setenv("CAFE_RUNTIME", "staging")
	src := filepath.Join(t.TempDir(), "options.enc")
	legacy, err := OpenDemo(src)
	if err != nil {
		t.Fatal(err)
	}
	// Simulate a stored coffee category from before attributeOptions existed.
	old := defaultCategory
	old.AttributeOptions = nil
	old.Version = 9
	old.AttributeNames = []string{"烘焙度", "风味"}
	legacy.data.Catalog = legacy.data.catalogIndex()
	legacy.data.Catalog.Categories[coffeeCategory] = old
	if err = legacy.save(legacy.data); err != nil {
		t.Fatal(err)
	}
	admin := legacy.data.Users[AdminID]
	load := func() (*Service, ProductCategory, func()) {
		t.Helper()
		s, db, err := OpenShowcase(src)
		if err != nil {
			t.Fatal(err)
		}
		rows, err := s.Categories(admin)
		if err != nil || len(rows) == 0 || rows[0].AttributeOptions == nil {
			db.Close()
			t.Fatal("invalid persisted category", err)
		}
		return s, rows[0], func() {
			if err := db.Close(); err != nil {
				t.Fatal(err)
			}
		}
	}
	s, c, closeDB := load()
	if len(*c.AttributeOptions) != 2 || c.Version != old.Version {
		t.Fatal("wrong legacy defaults")
	}
	c.AttributeOptions = &[]CategoryAttributeOptions{{Name: "风味", Values: []string{"柚子", "果香"}, Multiple: true}}
	if _, err = s.UpdateCategory(admin, c.ID, c.CategoryInput); err != nil {
		t.Fatal(err)
	}
	closeDB()
	s, updated, closeDB := load()
	if !reflect.DeepEqual(c.AttributeOptions, updated.AttributeOptions) {
		t.Fatal("lost custom values across restart")
	}
	updated.AttributeOptions = &[]CategoryAttributeOptions{}
	if _, err = s.UpdateCategory(admin, updated.ID, updated.CategoryInput); err != nil {
		t.Fatal(err)
	}
	closeDB()
	_, cleared, closeDB := load()
	defer closeDB()
	if len(*cleared.AttributeOptions) != 0 || cleared.Version != old.Version+2 {
		t.Fatal("cleared choices reappeared after restart")
	}
}
