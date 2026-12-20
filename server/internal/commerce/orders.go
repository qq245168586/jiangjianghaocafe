package commerce

import (
	"crypto/sha256"
	"encoding/json"
	"slices"
	"strings"
	"time"
)

const (
	maxSubmissionKey = 128
	maxOrderLines    = 100
	maxCarrier       = 64
	maxTrackingNo    = 100
)

func (s *Service) Products() []Product {
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]Product, 0)
	for _, p := range s.data.Products {
		if s.data.forSale(p.ID) {
			view := p.view()
			if sku, ok := s.data.Catalog.Specs[p.ID]; ok {
				view.ProductID = sku.BeanID
			}
			result = append(result, view)
		}
	}
	return result
}
func (st *state) product(id string) (*Product, bool) {
	for i := range st.Products {
		if st.Products[i].ID == id {
			return &st.Products[i], true
		}
	}
	return nil, false
}
func (p Product) line(quantity int) Line {
	return Line{SpecName: p.SpecName, ArtworkKey: p.ArtworkKey, SKUID: p.ID, Name: p.Name, Quantity: quantity, PriceFen: p.PriceFen, WeightGrams: p.WeightGrams}
}

func (st *state) activeStaff(actor User) bool {
	current, ok := st.activeUser(actor.ID)
	return ok && current.Role == actor.Role && current.Role.IsStaff()
}

func (st *state) visible(actor User, o Order) bool {
	if actor.Role.IsStaff() && !st.activeStaff(actor) {
		return false
	}
	switch actor.Role {
	case Admin, OrderManager:
		return true
	case Sales:
		return o.SalesID == actor.ID
	case Buyer:
		return o.CustomerID == st.Bindings[actor.ID] && o.CustomerID != "" && !st.beforeClientCutover(o)
	default:
		return false
	}
}

func (o Order) copy() Order {
	o.Items = slices.Clone(o.Items)
	return o
}

func (s *Service) Orders(actor User) []Order {
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]Order, 0)
	for _, row := range s.data.Orders {
		if s.data.visible(actor, row.Order) {
			result = append(result, row.Order.copy())
		}
	}
	slices.SortFunc(result, func(a, b Order) int { return b.CreatedAt.Compare(a.CreatedAt) })
	return result
}

func (s *Service) Order(actor User, id string) (Order, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	row, ok := s.data.Orders[id]
	if !ok || !s.data.visible(actor, row.Order) {
		return Order{}, NotFound
	}
	return row.Order.copy(), nil
}

func (s *Service) Messages(actor User) ([]Message, error) {
	if !actor.Role.IsSeller() {
		return nil, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	// The same order has separate notification IDs for its owner and each
	// administrator. Only expose receipts from this account's inbox.
	rows := append([]Message{}, s.data.Inboxes[actor.ID]...)
	for i := range rows {
		rows[i].Read = s.data.Team.Read[rows[i].ID]
	}
	return rows, nil
}

// notify iterates the account set once, even when an administrator owns the order.
func (s *Service) notify(st *state, o Order) map[string]string {
	recipients := make(map[string]string)
	for _, u := range st.Users {
		if _, ok := st.activeUser(u.ID); !ok {
			continue
		}
		if u.Role != Admin && (u.Role != Sales || u.ID != o.SalesID) {
			continue
		}
		message := Message{ID: newID(), OrderID: o.ID, CustomerName: o.CustomerName, TotalFen: o.TotalFen, CreatedAt: o.CreatedAt}
		st.Inboxes[u.ID] = append([]Message{message}, st.Inboxes[u.ID]...)
		recipients[u.ID] = message.ID
	}
	return recipients
}

func buildOrder(id string, c Customer, t time.Time, items []Line) Order {
	o := Order{ID: id, CustomerID: c.ID, CustomerName: c.Name, SalesID: c.SalesID, SalesName: c.SalesName,
		CreatedAt: t, Status: Unpaid, Items: items}
	for _, line := range items {
		o.TotalFen += line.PriceFen * int64(line.Quantity)
	}
	return o
}

// reserve mutates only the private transaction. Available excludes reserved bags.
// Duplicate lines are merged after each line passes the same price and stock checks.
func (st *state) reserve(requests []LineRequest) ([]Line, error) {
	positions := make(map[string]int)
	items := make([]Line, 0, len(requests))
	for _, line := range requests {
		p, ok := st.product(line.SKUID)
		if !ok || !st.forSale(line.SKUID) || line.Quantity <= 0 || line.ExpectedPriceFen <= 0 {
			return nil, InvalidInput
		}
		if p.PriceFen != line.ExpectedPriceFen {
			return nil, PriceChanged
		}
		if p.Unlimited {
			if line.Quantity > maxShelfBags {
				return nil, InvalidInput
			}
			if i, ok := positions[p.ID]; ok && line.Quantity > maxShelfBags-items[i].Quantity {
				return nil, InvalidInput
			}
		} else {
			if line.Quantity > p.Available {
				return nil, InsufficientStock
			}
			p.Available -= line.Quantity
		}
		if i, ok := positions[p.ID]; ok {
			items[i].Quantity += line.Quantity
			continue
		}
		positions[p.ID] = len(items)
		items = append(items, p.line(line.Quantity))
	}
	return items, nil
}

func (s *Service) Submit(actor User, key string, input OrderRequest) (Order, error) {
	if actor.Role != Buyer {
		return Order{}, Forbidden
	}
	key = strings.TrimSpace(key)
	if !textWithin(key, 1, maxSubmissionKey) || len(input.Items) == 0 ||
		len(input.Items) > maxOrderLines || input.CustomerVersion < initialVersion {
		return Order{}, InvalidInput
	}
	payload, err := json.Marshal(input)
	if err != nil {
		return Order{}, InvalidInput
	}
	digest := sha256.Sum256(payload)
	scope := actor.ID + "/" + key
	return commit(s, func(st *state) (Order, error) {
		cid := st.Bindings[actor.ID]
		if cid == "" {
			return Order{}, Forbidden
		}
		if previous, ok := st.Submissions[scope]; ok {
			if !st.visible(actor, st.Orders[previous.OrderID].Order) {
				return Order{}, Forbidden
			}
			if previous.Digest != digest {
				return Order{}, IdempotencyConflict
			}
			return st.Orders[previous.OrderID].Order.copy(), nil
		}
		customer, ok := st.Customers[cid]
		if !ok {
			return Order{}, Forbidden
		}
		if seller, active := st.activeUser(customer.SalesID); !active || !seller.Role.IsSeller() {
			return Order{}, InvalidStatus
		}
		if customer.Version != input.CustomerVersion {
			return Order{}, CustomerChanged
		}
		items, err := st.reserve(input.Items)
		if err != nil {
			return Order{}, err
		}
		o := buildOrder(newID(), customer, s.now(), items)
		freight, err := st.freight(customer)
		if err != nil {
			return Order{}, err
		}
		const safeJSON = 1<<53 - 1
		if o.TotalFen <= 0 || freight < 0 || freight > safeJSON-o.TotalFen {
			return Order{}, InvalidInput
		}
		o.TotalFen += freight
		row := orderRecord{Order: o, ShipTo: customer, FreightFen: freight}
		for _, item := range items {
			p, _ := st.product(item.SKUID)
			epoch := st.Catalog.Specs[item.SKUID].StockEpoch
			if p.Unlimited {
				epoch = untrackedStock
			}
			if epoch != 0 {
				if row.StockEpochs == nil {
					row.StockEpochs = map[string]int{}
				}
				row.StockEpochs[item.SKUID] = epoch
			}
			if !p.Unlimited {
				st.recordMovement(item.SKUID, -item.Quantity, "RESERVE", actor.ID, o.CreatedAt)
			}
		}
		st.Orders[o.ID] = row
		st.audit(actor, "placeOrder", o.ID, o.CreatedAt)
		st.Submissions[scope] = submission{OrderID: o.ID, Digest: digest}
		// Seed imports create inbox history only. Only a new checkout queues alerts.
		for owner, message := range s.notify(st, o) {
			s.queuePush(st, owner, message)
		}
		return o.copy(), nil
	})
}

func (s *Service) Ship(actor User, id string, in Shipment) (Order, error) {
	if !actor.Role.CanShip() {
		return Order{}, Forbidden
	}
	in.Carrier, in.TrackingNo = strings.TrimSpace(in.Carrier), strings.TrimSpace(in.TrackingNo)
	if !textWithin(in.Carrier, 1, maxCarrier) || !textWithin(in.TrackingNo, 1, maxTrackingNo) {
		return Order{}, InvalidInput
	}
	return commit(s, func(st *state) (Order, error) {
		// Recheck the identity under the same lock as shipment and case status.
		if !st.activeStaff(actor) {
			return Order{}, Forbidden
		}
		row, ok := st.Orders[id]
		if !ok {
			return Order{}, NotFound
		}
		if row.Order.Status == Shipped && row.Order.Shipment == in {
			return row.Order.copy(), nil
		}
		if row.Order.Status != ToShip || row.PaidAt.IsZero() || st.shipmentBlocked(id) {
			return Order{}, InvalidStatus
		}
		row.Order.Shipment, row.Order.Status, row.ShippedAt = in, Shipped, s.now()
		st.Orders[id] = row
		st.notifyBuyer(row.Order, s.now())
		st.audit(actor, "ship", id, s.now())
		return row.Order.copy(), nil
	})
}
