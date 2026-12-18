package commerce

import (
	_ "embed"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"time"
)

const (
	AdminID        = "admin"
	SalesID        = "sales"
	OrderManagerID = "orders"
	BuyerID        = "buyer"
	GuestID        = "guest"
)

//go:embed demo.json
var sample []byte

//go:embed scenarios.json
var scenarios []byte

type fixture struct {
	Users     []User
	Mobiles   map[string]string
	Bindings  map[string]string
	Customers []struct {
		ID string
		Registration
	}
	Products []Product
	History  []struct {
		ID, CustomerID, SKUID                            string
		Quantity, HoursAgo, MinutesAgo, ReceivedHoursAgo int
		Status                                           Status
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
		otp:  os.Getenv("CAFE_MOCK_OTP"),
		now:  func() time.Time { return time.Now().UTC() },
		save: func(st state) error { return writeSnapshot(path, st, aead) },
	}
	initialize := func(st *state) {
		if st.Users == nil {
			st.Users = make(map[string]User)
		}
		for _, u := range demo.Users {
			if _, exists := st.Users[u.ID]; !exists {
				st.Users[u.ID] = u
			}
		}
		if st.Bindings == nil {
			st.Bindings = demo.Bindings
		}
		st.initTeam(demo.Mobiles)
	}
	if path != "" {
		err := readSnapshot(path, &s.data, aead)
		if err == nil {
			initialize(&s.data)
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
	initialize(&st)
	for _, row := range demo.Customers {
		if _, err := s.register(&st, row.ID, row.Registration); err != nil {
			return nil, err
		}
	}
	if os.Getenv("CAFE_MOCK_SCENARIOS") == "1" {
		var extra fixture
		if err := json.Unmarshal(scenarios, &extra); err != nil {
			return nil, err
		}
		demo.History = append(demo.History, extra.History...)
	}
	now := s.now()
	merchant := os.Getenv("CAFE_MOCK_WECHAT_MERCHANT_ID")
	for _, row := range demo.History {
		customer := st.Customers[row.CustomerID]
		product, ok := st.product(row.SKUID)
		_, duplicate := st.Orders[row.ID]
		if !ok || customer.ID == "" || row.ID == "" || duplicate || row.Quantity <= 0 {
			return nil, InvalidInput
		}
		t := now.Add(-time.Duration(row.HoursAgo)*time.Hour - time.Duration(row.MinutesAgo)*time.Minute)
		o := buildOrder(row.ID, customer, t, []Line{product.line(row.Quantity)})
		o.Status, o.Shipment = row.Status, row.Shipment
		record := orderRecord{Order: o, ShipTo: customer}
		// Opening stock already reflects historical sales. Only live reservations
		// need a hold so that cancellation or expiry can safely release it.
		switch row.Status {
		case Unpaid:
			if _, err := st.reserve([]LineRequest{{SKUID: row.SKUID, Quantity: row.Quantity, ExpectedPriceFen: product.PriceFen}}); err != nil {
				return nil, err
			}
			st.recordMovement(row.SKUID, -row.Quantity, "RESERVE", BuyerID, t)
		case Closed:
		case ToShip, Shipped, Completed:
			record.PaidAt = t
		default:
			return nil, InvalidInput
		}
		if row.Status == Shipped || row.Status == Completed {
			record.ShippedAt = t
		}
		if row.Status == Completed {
			received := now.Add(-time.Duration(row.ReceivedHoursAgo) * time.Hour)
			if !received.After(record.ShippedAt) || received.After(now) {
				return nil, InvalidInput
			}
			st.complete(record, received)
		} else {
			st.Orders[o.ID] = record
		}
		if merchant != "" && !record.PaidAt.IsZero() {
			tx := "mock-" + o.ID
			st.Payments[tx] = Receipt{OrderID: o.ID, TransactionID: tx, MerchantID: merchant, Currency: CNY, AmountFen: o.TotalFen, Success: true}
		}
		s.notify(&st, o)
	}
	for _, inbox := range st.Inboxes {
		slices.SortFunc(inbox, func(a, b Message) int { return b.CreatedAt.Compare(a.CreatedAt) })
	}
	s.data = st
	if err := s.save(st); err != nil {
		return nil, err
	}
	return s, nil
}
