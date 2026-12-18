package commerce

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestShowcaseDatabase(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "test.enc")
	t.Setenv(testKeyEnv, randomKey(t))
	old, err := OpenDemo(src)
	if err != nil {
		t.Fatal(err)
	}
	original, _ := os.ReadFile(src)
	if _, _, err = OpenShowcase(src); err == nil {
		t.Fatal("not staging")
	}
	t.Setenv("CAFE_RUNTIME", "staging")
	s, db, err := OpenShowcase(src)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if len(s.Products()) != 8 || s.data.ShowcaseBatch != ShowcaseBatch {
		t.Fatal("incomplete sample")
	}
	for _, p := range s.Products() {
		b, ok := s.ProductImage(p.ArtworkKey)
		if !ok || !bytes.HasPrefix(b, []byte("\x89PNG")) {
			t.Errorf("missing image %q", p.ArtworkKey)
		}
	}
	if _, ok := s.ProductImage("../test"); ok {
		t.Fatal("non-asset read")
	}
	buyer, _ := s.User(BuyerID)
	product := s.Products()[0]
	c, _ := s.Customer(buyer)
	req := OrderRequest{CustomerVersion: c.Version, Items: []LineRequest{{SKUID: product.ID, Quantity: 1, ExpectedPriceFen: product.PriceFen}}}
	row, err := s.Submit(buyer, "showcase-db-test", req)
	if err != nil {
		t.Fatal(err)
	}
	if row.Status != Unpaid {
		t.Fatal("unexpected payment")
	}
	admin, _ := s.User(AdminID)
	messages, err := s.Messages(admin)
	if err != nil || len(messages) == 0 {
		t.Fatal("missing inbox", err)
	}
	marked := false
	for _, message := range messages {
		if message.OrderID == row.ID {
			if _, err = s.MarkRead(admin, message.ID); err != nil {
				t.Fatal(err)
			}
			marked = true
			break
		}
	}
	var recipients, read int
	if err = db.QueryRow("SELECT count(*),sum(is_read) FROM inbox WHERE order_id=?", row.ID).Scan(&recipients, &read); err != nil || !marked || recipients != 2 || read != 1 {
		t.Fatal("inbox should reflect only the opening account's read receipt", recipients, read, err)
	}
	var mismatched int
	if err = db.QueryRow("SELECT count(*) FROM orders o WHERE o.total_fen != o.freight_fen + (SELECT sum(quantity*price_fen) FROM order_items WHERE order_id=o.id)").Scan(&mismatched); err != nil || mismatched != 0 {
		t.Fatal("incorrect totals", err)
	}
	var qty, stock int
	if err = db.QueryRow("select i.quantity,p.available from order_items i join products p on p.id=i.sku_id where i.order_id=?", row.ID).Scan(&qty, &stock); err != nil || qty != 1 || stock != product.Available-1 {
		t.Fatal("transaction missing", err)
	}
	if _, err = db.Exec("CREATE TRIGGER deny_write BEFORE INSERT ON orders BEGIN SELECT RAISE(ABORT,'deny'); END"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Submit(buyer, "showcase-fail", req); err == nil {
		t.Fatal("failed writes committed")
	}
	if s.Products()[0].Available != stock {
		t.Fatal("failed save leaked stock")
	}
	if _, err = db.Exec("DROP TRIGGER deny_write"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	again, other, err := OpenShowcase(src)
	if err != nil {
		t.Fatal(err)
	}
	if len(again.data.Orders) != len(s.data.Orders) || again.data.Orders[row.ID].Order.ID != row.ID || again.Products()[0].Available != stock {
		t.Fatal("reseeded or stale state")
	}
	other.Close()
	raw, err := os.ReadFile(filepath.Join(dir, showcaseFile))
	if err != nil || len(raw) == 0 || bytes.Contains(raw, []byte(c.Phone)) || bytes.Contains(raw, []byte(c.Address)) || bytes.Contains(raw, []byte(old.data.Customers[c.ID].Contact)) {
		t.Fatal("unprotected customer", err)
	}
	t.Setenv(testKeyEnv, randomKey(t))
	if _, _, err := OpenShowcase(src); err == nil {
		t.Fatal("accepted wrong key")
	}
	backup, _ := os.ReadFile(src)
	if !bytes.Equal(original, backup) {
		t.Fatal("source snapshot changed")
	}
}
