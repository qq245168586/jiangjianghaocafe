package commerce

import (
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	prepareAction      = "preparePay"
	cancelAction       = "cancelOrder"
	followupAction     = "followup"
	printAction        = "printCopy"
	correctAction      = "correctShipment"
	receiveAction      = "receive"
	invoiceAction      = "invoice"
	issueAction        = "issueInvoice"
	invoiceRequested   = "REQUESTED"
	invoiceIssued      = "ISSUED"
	noteAdded          = "RECORDED"
	syntheticPackage   = "prepay_id=mock_"
	syntheticSignature = "MOCK"
)

func (st *state) notifyBuyer(o Order, at time.Time) {
	// Scope by customer, never expose another customer's messages after a rebinding.
	inbox := mapFor(&st.Fulfillment.BuyerInbox)
	msg := Message{ID: newID(), OrderID: o.ID, CustomerName: o.CustomerName, TotalFen: o.TotalFen, CreatedAt: at}
	inbox[o.CustomerID] = append([]Message{msg}, inbox[o.CustomerID]...)
}

func (s *Service) BuyerMessages(actor User) ([]Message, error) {
	if actor.Role != Buyer {
		return nil, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	cid := s.data.Bindings[actor.ID]
	if cid == "" {
		return nil, Forbidden
	}
	inbox := []Message{}
	for _, m := range s.data.Fulfillment.BuyerInbox[cid] {
		if _, err := s.data.scopedOrder(actor, m.OrderID); err == nil {
			inbox = append(inbox, m)
		}
	}
	return inbox, nil
}

// No external charge is ever submitted here. A synthetic token deliberately
// cannot be used with WeChat. Only authenticated callbacks settle an order.
func (s *Service) PreparePay(actor User, id, key string) (PayParams, error) {
	if actor.Role != Buyer {
		return PayParams{}, Forbidden
	}
	return commit(s, func(st *state) (PayParams, error) {
		row, err := st.scopedOrder(actor, id)
		if err != nil {
			return PayParams{}, err
		}
		prev, save, err := st.replay(actor, prepareAction, id, key, nil)
		if err != nil {
			return PayParams{}, err
		}
		now := s.now()
		if row.Order.Status != Unpaid || !now.Before(row.Order.CreatedAt.Add(reservationTTL)) {
			return PayParams{}, InvalidStatus
		}
		attempt, exists := st.Fulfillment.Attempts[id]
		if prev != "" || exists {
			if prev == "" {
				save(id)
			}
			return attempt, nil
		}
		attempt = PayParams{TimeStamp: strconv.FormatInt(now.Unix(), 10), NonceStr: newID(), Package: syntheticPackage + newID(), SignType: syntheticSignature, PaySign: newID()}
		mapFor(&st.Fulfillment.Attempts)[id] = attempt
		save(id)
		st.audit(actor, prepareAction, id, now)
		return attempt, nil
	})
}

func (s *Service) PaymentState(actor User, id string) (PayState, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	row, err := s.data.scopedOrder(actor, id)
	if err != nil {
		return PayState{}, err
	}
	status := PayState{OrderID: id, Status: row.Order.Status}
	if !row.PaidAt.IsZero() {
		status.PaidAt = &row.PaidAt
		status.PaidFen = row.Order.TotalFen
	}
	return status, nil
}

func (s *Service) CancelOrder(actor User, id string) (Ack, error) {
	if actor.Role != Buyer {
		return Ack{}, Forbidden
	}
	return commit(s, func(st *state) (Ack, error) {
		row, err := st.scopedOrder(actor, id)
		if err != nil {
			return Ack{}, err
		}
		if !row.PaidAt.IsZero() || row.Order.Status != Unpaid {
			return Ack{}, InvalidStatus
		}
		// The mock never sends a debit request: local settlement and cancellation
		// share this lock. A real provider requires query and close before release.
		delete(st.Fulfillment.Attempts, id)
		for _, line := range row.Order.Items {
			p, ok := st.product(line.SKUID)
			if !ok {
				return Ack{}, InternalError
			}
			p.Available += line.Quantity
			st.recordMovement(line.SKUID, line.Quantity, cancelAction, actor.ID, s.now())
		}
		row.Order.Status = Closed
		st.Orders[id] = row
		st.audit(actor, cancelAction, id, s.now())
		st.notifyBuyer(row.Order, s.now())
		return Ack{ID: id, State: string(Closed), Version: initialVersion}, nil
	})
}

func (s *Service) Parcel(actor User, id string) (Parcel, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	row, err := s.data.scopedOrder(actor, id)
	if err != nil {
		return Parcel{}, err
	}
	if row.Order.TrackingNo == "" || row.Order.Carrier == "" {
		return Parcel{}, InvalidStatus
	}
	events := []TrackingEvent{{At: row.ShippedAt, Text: string(Shipped)}}
	if at, ok := s.data.Fulfillment.CompletedAt[id]; ok {
		events = append(events, TrackingEvent{At: at, Text: string(Completed)})
	}
	return Parcel{Carrier: row.Order.Carrier, TrackingNo: row.Order.TrackingNo, History: events}, nil
}

func validShipment(in Shipment) bool {
	return textWithin(strings.TrimSpace(in.Carrier), 1, maxCarrier) && textWithin(strings.TrimSpace(in.TrackingNo), 1, maxTrackingNo)
}
func validMemo(memo string) bool { return textWithin(strings.TrimSpace(memo), 1, maxMemo) }

func (s *Service) CorrectShipment(actor User, id string, b Correction) (Order, error) {
	if actor.Role != Admin {
		return Order{}, Forbidden
	}
	waybill := Shipment{Carrier: strings.TrimSpace(b.Carrier), TrackingNo: strings.TrimSpace(b.TrackingNo)}
	if !validShipment(waybill) || !validMemo(b.Reason) || b.Version < initialVersion {
		return Order{}, InvalidInput
	}
	return commit(s, func(st *state) (Order, error) {
		row, err := st.scopedOrder(actor, id)
		if err != nil {
			return Order{}, err
		}
		corrections := mapFor(&st.Fulfillment.Corrections)
		if row.Order.Status != Shipped || b.Version != initialVersion+len(corrections[id]) || waybill == row.Order.Shipment {
			return Order{}, InvalidStatus
		}
		row.Order.Shipment = waybill
		st.Orders[id] = row
		corrections[id] = append(corrections[id], b)
		st.audit(actor, correctAction, id, s.now())
		st.notifyBuyer(row.Order, s.now())
		return row.Order.copy(), nil
	})
}

func (st *state) eligibleToReceive(row orderRecord) bool {
	if row.Order.Status != Shipped || st.shipmentBlocked(row.Order.ID) {
		return false
	}
	refundedFen, _ := st.refundTotals(row.Order.ID)
	return refundedFen < row.Order.TotalFen
}

func (st *state) complete(row orderRecord, at time.Time) Order {
	row.Order.Status = Completed
	st.Orders[row.Order.ID] = row
	mapFor(&st.Fulfillment.CompletedAt)[row.Order.ID] = at
	st.notifyBuyer(row.Order, at)
	return row.Order.copy()
}

func (s *Service) Receive(actor User, id string) (Order, error) {
	if actor.Role != Buyer {
		return Order{}, Forbidden
	}
	return commit(s, func(st *state) (Order, error) {
		row, err := st.scopedOrder(actor, id)
		if err != nil {
			return Order{}, err
		}
		if !st.eligibleToReceive(row) {
			return Order{}, InvalidStatus
		}
		now := s.now()
		st.audit(actor, receiveAction, id, now)
		return st.complete(row, now), nil
	})
}

func (s *Service) AutoReceive() error {
	now := s.now()
	due := func(st *state, row orderRecord) bool {
		return !row.ShippedAt.IsZero() && !row.ShippedAt.Add(autoReceiptDelay).After(now) && st.eligibleToReceive(row)
	}
	s.mu.RLock()
	anyDue := false
	for _, row := range s.data.Orders {
		if due(&s.data, row) {
			anyDue = true
			break
		}
	}
	s.mu.RUnlock()
	if !anyDue {
		return nil
	}
	_, err := commit(s, func(st *state) (int, error) {
		n := 0
		for _, row := range st.Orders {
			if due(st, row) {
				st.complete(row, now)
				n++
			}
		}
		return n, nil
	})
	return err
}

func (s *Service) Followup(actor User, id string, b Note) (Ack, error) {
	if !actor.Role.IsSeller() {
		return Ack{}, Forbidden
	}
	if !validMemo(b.Note) {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		if _, err := st.scopedOrder(actor, id); err != nil {
			return Ack{}, err
		}
		entries := mapFor(&st.Fulfillment.Notes)
		note := orderNote{ID: newID(), Actor: actor.ID, Content: b.Note, CreatedAt: s.now()}
		entries[id] = append(entries[id], note)
		st.audit(actor, followupAction, id, note.CreatedAt)
		return Ack{ID: note.ID, State: noteAdded, Version: initialVersion}, nil
	})
}

func (s *Service) PrintCopy(actor User, id string) (Order, error) {
	if !actor.Role.IsSeller() {
		return Order{}, Forbidden
	}
	return commit(s, func(st *state) (Order, error) {
		row, err := st.scopedOrder(actor, id)
		if err != nil {
			return Order{}, err
		}
		st.audit(actor, printAction, id, s.now())
		return row.Order.copy(), nil
	})
}

var taxNumber = regexp.MustCompile(`^[A-Za-z0-9]{18}$`)

func (s *Service) RequestInvoice(actor User, id string, b Invoice) (Ack, error) {
	if actor.Role != Buyer {
		return Ack{}, Forbidden
	}
	address, err := mail.ParseAddress(b.Email)
	if err != nil || address.Address != b.Email || !textWithin(b.Email, 3, 254) || !taxNumber.MatchString(b.TaxID) || !textWithin(strings.TrimSpace(b.Title), 1, maxName) {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		row, err := st.scopedOrder(actor, id)
		if err != nil {
			return Ack{}, err
		}
		if row.Order.Status == Closed {
			return Ack{}, InvalidStatus
		}
		entries := mapFor(&st.Fulfillment.Invoices)
		current, exists := entries[id]
		if !exists {
			current.ID = newID()
		}
		if current.Result.Number != "" {
			return Ack{}, InvalidStatus
		}
		if current.Input != b {
			current.Version++
		}
		current.Input = b
		entries[id] = current
		st.audit(actor, invoiceAction, id, s.now())
		return Ack{ID: current.ID, State: invoiceRequested, Version: current.Version}, nil
	})
}

func (st *state) invoiceFor(orderID string) (title, taxID, email, number string, exists bool) {
	inv, ok := st.Fulfillment.Invoices[orderID]
	if !ok {
		return "", "", "", "", false
	}
	return inv.Input.Title, inv.Input.TaxID, inv.Input.Email, inv.Result.Number, true
}

func (s *Service) IssueInvoice(actor User, id string, b Issue) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	issuedAt, err := time.Parse(time.RFC3339, b.IssuedAt)
	if err != nil || issuedAt.After(s.now()) || !textWithin(strings.TrimSpace(b.Number), 1, maxReference) {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		orderID := ""
		for oid, inv := range st.Fulfillment.Invoices {
			if inv.ID == id {
				orderID = oid
			}
			if inv.ID != id && inv.Result.Number == b.Number {
				return Ack{}, InvalidStatus
			}
		}
		if orderID == "" {
			return Ack{}, NotFound
		}
		row := st.Orders[orderID]
		inv := st.Fulfillment.Invoices[orderID]
		if row.PaidAt.IsZero() || row.Order.Status == Closed || inv.Result.Number != "" {
			return Ack{}, InvalidStatus
		}
		inv.Result = b
		inv.Version++
		st.Fulfillment.Invoices[orderID] = inv
		st.audit(actor, issueAction, id, s.now())
		return Ack{ID: inv.ID, State: invoiceIssued, Version: inv.Version}, nil
	})
}
