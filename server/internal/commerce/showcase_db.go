package commerce

import (
	"crypto/cipher"
	"crypto/sha256"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"time"

	_ "github.com/ncruces/go-sqlite3/driver"
	_ "github.com/ncruces/go-sqlite3/embed"
	"yuroast.local/server/internal/showcase"
)

const (
	showcaseFile = "showcase-v1.sqlite3"
	stageRuntime = "staging"
)

//go:embed showcase_schema.sql
var schemaSQL string
var badStore = errors.New("invalid private staging database")

// OpenShowcase imports the existing encrypted *test* snapshot once. The original
// stays immutable for rollback. A missing/damaged table must never reseed an
// existing database. This store is not a production startup path.
func OpenShowcase(source string) (*Service, *sql.DB, error) {
	if os.Getenv("CAFE_RUNTIME") != stageRuntime || !filepath.IsAbs(source) {
		return nil, nil, badStore
	}
	key, err := snapshotCipher(source)
	if err != nil {
		return nil, nil, err
	}
	filename := filepath.Join(filepath.Dir(source), showcaseFile)
	first := false
	if info, err := os.Lstat(filename); errors.Is(err, os.ErrNotExist) {
		// Create only when the operator-provided import really exists.
		st, err := os.Lstat(source)
		if err != nil || !st.Mode().IsRegular() || st.Size() == 0 {
			return nil, nil, badStore
		}
		f, err := os.OpenFile(filename, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return nil, nil, err
		}
		if err = f.Close(); err != nil {
			return nil, nil, err
		}
		first = true
	} else if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() == 0 {
		return nil, nil, badStore
	}
	uri := url.URL{Scheme: "file", Path: filename, RawQuery: "mode=rw&_pragma=foreign_keys(1)&_pragma=busy_timeout(3000)"}
	db, err := sql.Open("sqlite3", uri.String())
	ready := false
	defer func() {
		if ready {
			return
		}
		if db != nil {
			db.Close()
		}
		if first {
			_ = os.Remove(filename)
		}
	}()
	if err != nil {
		return nil, nil, err
	}
	db.SetMaxOpenConns(1)
	if err = db.Ping(); err != nil {
		return nil, nil, err
	}
	var revision int64
	var s *Service
	if first {
		s, err = OpenDemo(source)
		if err != nil {
			return nil, nil, err
		}
		if s.data.ShowcaseBatch != "" {
			return nil, nil, badStore
		}
	} else {
		var sealed []byte
		var batch string
		err = db.QueryRow("SELECT batch, revision, sealed_state FROM dataset WHERE singleton=1").Scan(&batch, &revision, &sealed)
		if err != nil || batch != ShowcaseBatch || revision < 1 {
			return nil, nil, badStore
		}
		s = &Service{now: func() time.Time { return time.Now().UTC() }}
		if err = decodeSnapshot(sealed, &s.data, key); err != nil {
			return nil, nil, err
		}
		if s.data.ShowcaseBatch != batch {
			return nil, nil, badStore
		}
		if err = s.data.Knowledge.load(db, key); err != nil {
			return nil, nil, err
		}
	}
	s.save = func(st state) error {
		if err := writeShowcase(db, key, revision, st, s.data.Knowledge); err != nil {
			return err
		}
		revision++
		return nil
	}
	if first {
		if err = s.SeedShowcase(); err != nil {
			return nil, nil, err
		}
	}
	if err = verifyMedia(db); err != nil {
		return nil, nil, err
	}
	s.readImage = func(id string) ([]byte, bool) {
		var img []byte
		err := db.QueryRow("SELECT png FROM product_images WHERE artwork_key=?", id).Scan(&img)
		return img, err == nil
	}
	ready = true
	return s, db, nil
}

func (s *Service) ProductImage(id string) ([]byte, bool) {
	if s.readImage == nil || !skuCode.MatchString(id) {
		return nil, false
	}
	return s.readImage(id)
}

func verifyMedia(db *sql.DB) error {
	files, err := showcase.Images()
	if err != nil {
		return err
	}
	for name, data := range files {
		var saved []byte
		if err = db.QueryRow("SELECT png FROM product_images WHERE artwork_key=?", name).Scan(&saved); err != nil {
			return err
		}
		if sha256.Sum256(data) != sha256.Sum256(saved) {
			return badStore
		}
	}
	return nil
}

// Authorization, contacts, addresses, private notes, and credentials stay inside
// the authenticated ciphertext. Queryable stock and order data are a projection
// committed atomically with it and must never be edited out of band.
func writeShowcase(db *sql.DB, key cipher.AEAD, revision int64, st state, previous knowledgeState) error {
	if st.ShowcaseBatch != ShowcaseBatch {
		return badStore
	}
	library := st.Knowledge
	st.Knowledge.Contents = nil // encrypted per article in this transaction
	sealed, err := sealedSnapshot(key, st)
	if err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if revision == 0 {
		previous = knowledgeState{} // initial import may already contain articles
		if _, err = tx.Exec(schemaSQL); err != nil {
			return err
		}
		if _, err = tx.Exec("INSERT INTO dataset VALUES(1,?,1,?)", ShowcaseBatch, sealed); err != nil {
			return err
		}
		images, err := showcase.Images()
		if err != nil {
			return err
		}
		for id, b := range images {
			digest := sha256.Sum256(b)
			if _, err = tx.Exec("INSERT INTO product_images VALUES (?,?,?)", id, hex.EncodeToString(digest[:]), b); err != nil {
				return err
			}
		}
	} else {
		result, err := tx.Exec("UPDATE dataset SET revision=revision+1,sealed_state=? WHERE singleton=1 AND batch=? AND revision=?", sealed, ShowcaseBatch, revision)
		if err != nil {
			return err
		}
		if n, err := result.RowsAffected(); err != nil || n != 1 {
			return badStore
		}
		if _, err = tx.Exec("DELETE FROM inbox; DELETE FROM order_items; DELETE FROM orders; DELETE FROM customers; DELETE FROM products;"); err != nil {
			return err
		}
	}
	if err = library.persist(tx, key, previous); err != nil {
		return err
	}
	if err = projectRows(tx, st); err != nil {
		return err
	}
	return tx.Commit()
}
func timestamp(t time.Time) any {
	if t.IsZero() {
		return nil
	}
	return t.UTC().Format(time.RFC3339Nano)
}
func projectRows(tx *sql.Tx, st state) error {
	for _, p := range st.Products {
		if _, err := tx.Exec("INSERT INTO products VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", p.ID, p.Name, p.Origin, p.Category, p.Process, p.Roast, p.Flavor, p.WeightGrams, p.PriceFen, p.Available, st.forSale(p.ID), p.ArtworkKey); err != nil {
			return err
		}
	}
	for _, c := range st.Customers {
		if _, err := tx.Exec("INSERT INTO customers VALUES(?,?,?)", c.ID, c.SalesID, c.Version); err != nil {
			return err
		}
	}
	for _, r := range st.Orders {
		o := r.Order
		if _, err := tx.Exec("INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?)", o.ID, o.CustomerID, o.SalesID, o.Status, o.TotalFen, r.FreightFen, timestamp(o.CreatedAt), timestamp(r.PaidAt), timestamp(r.ShippedAt)); err != nil {
			return err
		}
		for pos, l := range o.Items {
			if _, err := tx.Exec("INSERT INTO order_items VALUES(?,?,?,?,?)", o.ID, pos, l.SKUID, l.Quantity, l.PriceFen); err != nil {
				return err
			}
		}
	}
	for user, rows := range st.Inboxes {
		for _, m := range rows {
			if _, err := tx.Exec("INSERT INTO inbox VALUES(?,?,?,?)", user, m.ID, m.OrderID, st.Team.Read[m.ID]); err != nil {
				return err
			}
		}
	}
	return nil
}
