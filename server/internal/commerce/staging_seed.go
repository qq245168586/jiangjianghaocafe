package commerce

import (
	_ "embed"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"strings"
	"time"
)

// ShowcaseBatch identifies the single fixture installed in a staging database.
const ShowcaseBatch = "coffee-showcase-v1"

const (
	showcaseMerchantEnv = "CAFE_MOCK_WECHAT_MERCHANT_ID"
	showcasePaymentLag  = 2 * time.Minute
	showcaseShippingLag = 2 * time.Hour
)

//go:embed staging_seed.json
var showcaseJSON []byte

var errShowcasePresent = errors.New("showcase already installed")

// SeedShowcase merges fixtures with the staging snapshot. The marker lives in
// the same transaction so retries cannot revive expired or edited records.
func (s *Service) SeedShowcase() error {
	var seed fixture
	if err := json.Unmarshal(showcaseJSON, &seed); err != nil {
		return err
	}
	_, err := commit(s, func(st *state) (struct{}, error) {
		return struct{}{}, s.installShowcase(st, seed)
	})
	if errors.Is(err, errShowcasePresent) {
		return nil
	}
	return err
}

func (s *Service) installShowcase(st *state, seed fixture) error {
	switch st.ShowcaseBatch {
	case ShowcaseBatch:
		return errShowcasePresent
	case "":
	default:
		return InvalidStatus
	}
	if err := st.addShowcaseProducts(seed.Products); err != nil {
		return err
	}
	for _, row := range seed.Customers {
		if _, exists := st.Customers[row.ID]; exists || row.ID == "" {
			return InvalidStatus
		}
		if _, err := s.register(st, row.ID, row.Registration); err != nil {
			return err
		}
	}
	now := s.now()
	merchant := os.Getenv(showcaseMerchantEnv)
	if merchant == "" {
		merchant = ShowcaseBatch
	}
	for _, row := range seed.History {
		customer := st.Customers[row.CustomerID]
		p, ok := st.product(row.SKUID)
		_, duplicate := st.Orders[row.ID]
		if !ok || duplicate || row.ID == "" || customer.ID == "" || row.Quantity <= 0 {
			return InvalidInput
		}
		created := now.Add(-time.Duration(row.HoursAgo)*time.Hour - time.Duration(row.MinutesAgo)*time.Minute)
		o := buildOrder(row.ID, customer, created, []Line{p.line(row.Quantity)})
		o.Status, o.Shipment = row.Status, row.Shipment
		received := now.Add(-time.Duration(row.ReceivedHoursAgo) * time.Hour)
		if err := st.addShowcaseOrder(orderRecord{Order: o, ShipTo: customer}, now, received, merchant); err != nil {
			return err
		}
		s.notify(st, o)
	}
	for _, inboxes := range []map[string][]Message{st.Inboxes, st.Fulfillment.BuyerInbox} {
		for _, inbox := range inboxes {
			slices.SortStableFunc(inbox, func(a, b Message) int { return b.CreatedAt.Compare(a.CreatedAt) })
		}
	}
	st.ShowcaseBatch = ShowcaseBatch
	return nil
}

func (st *state) addShowcaseProducts(products []Product) error {
	// Build only the incoming index from scratch. Rebuilding the entire catalog
	// would reset existing visibility, SKU groups and optimistic edit versions.
	st.Catalog = st.catalogIndex()
	incoming := (&state{Products: products}).catalogIndex()
	if st.Catalog.Specs == nil || len(incoming.Specs) != len(products) {
		return InvalidInput
	}
	for _, p := range products {
		bean, sku := incoming.Beans[p.ID], incoming.Specs[p.ID]
		if !bean.Bean.valid() || !sku.Spec.valid() || p.ArtworkKey != p.ID || p.Available < 1 || p.Available > maxShelfBags {
			return InvalidInput
		}
		_, hasBean := st.Catalog.Beans[p.ID]
		_, hasSpec := st.Catalog.Specs[p.ID]
		if _, exists := st.product(p.ID); exists || hasBean || hasSpec {
			return InvalidStatus
		}
		for _, existing := range st.Catalog.Specs {
			if strings.EqualFold(existing.Spec.Code, sku.Spec.Code) {
				return InvalidStatus
			}
		}
		st.Products = append(st.Products, p)
		st.Catalog.Beans[p.ID], st.Catalog.Specs[p.ID] = bean, sku
	}
	return nil
}

func (st *state) addShowcaseOrder(record orderRecord, now, received time.Time, merchant string) error {
	o := record.Order
	// Opening inventory is net of past sales. Hold only pending payments so the
	// normal expiry or cancellation path returns that stock exactly once.
	switch o.Status {
	case Unpaid:
		if now.Before(o.CreatedAt) || !now.Before(o.CreatedAt.Add(reservationTTL)) {
			return InvalidInput
		}
		item := o.Items[0]
		if _, err := st.reserve([]LineRequest{{SKUID: item.SKUID, Quantity: item.Quantity, ExpectedPriceFen: item.PriceFen}}); err != nil {
			return err
		}
		st.recordMovement(item.SKUID, -item.Quantity, "RESERVE", BuyerID, o.CreatedAt)
	case Closed:
	case ToShip, Shipped, Completed:
		record.PaidAt = o.CreatedAt.Add(showcasePaymentLag)
		tx := "mock-" + o.ID
		if _, exists := st.Payments[tx]; exists || record.PaidAt.After(now) {
			return InvalidStatus
		}
		st.Payments[tx] = Receipt{OrderID: o.ID, TransactionID: tx, MerchantID: merchant, Currency: CNY, AmountFen: o.TotalFen, Success: true}
	default:
		return InvalidInput
	}
	if o.Status == Shipped || o.Status == Completed {
		record.ShippedAt = o.CreatedAt.Add(showcaseShippingLag)
		if !validShipment(o.Shipment) || record.ShippedAt.After(now) {
			return InvalidInput
		}
		st.notifyBuyer(o, record.ShippedAt)
	}
	if o.Status == Completed {
		if !received.After(record.ShippedAt) || received.After(now) {
			return InvalidInput
		}
		st.complete(record, received)
	} else {
		st.Orders[o.ID] = record
	}
	return nil
}
