package commerce

import (
	_ "embed"
	"encoding/json"
	"errors"
	"os"
	"time"
)

const (
	AdminID = "admin"
	SalesID = "sales"
	BuyerID = "buyer"
)

//go:embed demo.json
var sample []byte

type fixture struct {
	Users     []User
	Bindings  map[string]string
	Customers []struct {
		ID string
		Registration
	}
	Products []Product
	History  []struct {
		ID, CustomerID, SKUID string
		Quantity, HoursAgo    int
		Status                Status
		Shipment
	}
}

// OpenDemo loads only local, invented customers. No external identity provider is enabled.
func OpenDemo(path string) (*Service, error) {
	aead, err := snapshotCipher(path)
	if err != nil {
		return nil, err
	}
	var demo fixture
	if err := json.Unmarshal(sample, &demo); err != nil {
		return nil, err
	}
	s := &Service{
		users: make(map[string]User), bindings: demo.Bindings,
		now:  func() time.Time { return time.Now().UTC() },
		save: func(st state) error { return writeSnapshot(path, st, aead) },
	}
	for _, u := range demo.Users {
		s.users[u.ID] = u
	}
	if path != "" {
		err := readSnapshot(path, &s.data, aead)
		if err == nil {
			return s, nil
		}
		if !errors.Is(err, os.ErrNotExist) {
			return nil, err
		}
	}
	st := state{
		Schema: schemaVersion, Customers: make(map[string]Customer), Registrations: make(map[string]registrationRecord),
		Products: demo.Products, Orders: make(map[string]orderRecord), Submissions: make(map[string]submission),
		Payments: make(map[string]Receipt), Inboxes: make(map[string][]Message),
	}
	for _, row := range demo.Customers {
		if _, err := s.register(&st, row.ID, row.Registration); err != nil {
			return nil, err
		}
	}
	for _, row := range demo.History {
		customer := st.Customers[row.CustomerID]
		product, ok := st.product(row.SKUID)
		if !ok || customer.ID == "" {
			return nil, InvalidInput
		}
		t := s.now().Add(-time.Duration(row.HoursAgo) * time.Hour)
		o := buildOrder(row.ID, customer, t, []Line{product.line(row.Quantity)})
		o.Status, o.Shipment = row.Status, row.Shipment
		record := orderRecord{Order: o, ShipTo: customer, PaidAt: t}
		if row.Status == Shipped {
			record.ShippedAt = t
		}
		st.Orders[o.ID] = record
		s.notify(&st, o)
	}
	s.data = st
	if err := s.save(st); err != nil {
		return nil, err
	}
	return s, nil
}
