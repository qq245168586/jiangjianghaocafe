package commerce

import (
	"slices"
	"strings"
	"time"
)

const (
	caseAction       = "newCase"
	returnAction     = "requestReturn"
	parcelAction     = "returnParcel"
	inspectionAction = "inspect"
	closeAction      = "closeCase"
	refundAction     = "refund"
	settleAction     = "onRefund"
	restockReturned  = "RETURN_INSPECTED"
	restockUnshipped = "UNSHIPPED_REFUND"
)

// Pauses dispatch and automatic receipt while an order has an unsettled case.
func (st *state) shipmentBlocked(orderID string) bool {
	for _, row := range st.Fulfillment.Cases {
		if row.Case.OrderID == orderID && row.Case.Status != caseClosed && row.Case.Status != refunded {
			return true
		}
	}
	return false
}

func (st *state) caseByActor(actor User, id string) (serviceEntry, error) {
	if actor.Role != Buyer && actor.Role != Admin {
		return serviceEntry{}, Forbidden
	}
	entry, ok := st.Fulfillment.Cases[id]
	if !ok {
		return serviceEntry{}, NotFound
	}
	if _, err := st.scopedOrder(actor, entry.Case.OrderID); err != nil {
		return serviceEntry{}, err
	}
	return entry, nil
}

func (s *Service) CaseDetail(actor User, id string) (ServiceCase, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	row, err := s.data.caseByActor(actor, id)
	if err != nil {
		return ServiceCase{}, err
	}
	return row.Case.view(), nil
}

func (s *Service) Cases(actor User) ([]ServiceCase, error) {
	if actor.Role != Admin {
		return nil, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]ServiceCase, 0, len(s.data.Fulfillment.Cases))
	for _, entry := range s.data.Fulfillment.Cases {
		result = append(result, entry.Case.view())
	}
	slices.SortFunc(result, func(a, b ServiceCase) int { return strings.Compare(a.ID, b.ID) })
	return result, nil
}

func (st *state) remainingUnits(o Order) map[string]int {
	allowed := make(map[string]int)
	for _, line := range o.Items {
		allowed[line.SKUID] += line.Quantity
	}
	for _, row := range st.Fulfillment.Cases {
		if row.Case.OrderID != o.ID || row.Case.Status == caseClosed {
			continue
		}
		for _, line := range row.Case.Items {
			allowed[line.SKUID] -= line.Quantity
		}
	}
	return allowed
}

// This contract has no discounts: the immutable sale unit price is always in
// integer fen. Restrict at the SKU level to prevent over-refunds after repricing.
func (st *state) requestedGoods(o Order, items []ReturnItem) (fen, grams int64, err error) {
	allowed := st.remainingUnits(o)
	lines := map[string]Line{}
	for _, line := range o.Items {
		lines[line.SKUID] = line
	}
	seen := map[string]bool{}
	for _, item := range items {
		line, ok := lines[item.SKUID]
		if !ok || seen[item.SKUID] || item.Quantity <= 0 {
			return 0, 0, InvalidInput
		}
		if item.Quantity > allowed[item.SKUID] {
			return 0, 0, InvalidStatus
		}
		seen[item.SKUID] = true
		fen += line.PriceFen * int64(item.Quantity)
		grams += int64(line.WeightGrams) * int64(item.Quantity)
	}
	return fen, grams, nil
}

func (st *state) validateWindow(o Order, kind caseKind, now time.Time) error {
	switch o.Status {
	case ToShip:
		if kind != moneyOnly || st.shipmentBlocked(o.ID) {
			return InvalidStatus
		}
	case Shipped:
		// The timer checks for outstanding cases again under the write lock.
	case Completed:
		at := st.Fulfillment.CompletedAt[o.ID]
		if at.IsZero() {
			at = st.Orders[o.ID].ShippedAt
		}
		if at.IsZero() || now.After(at.Add(afterSaleWindow)) {
			return InvalidStatus
		}
	default:
		return InvalidStatus
	}
	return nil
}

func (s *Service) NewCase(actor User, id, key string, b ReturnRequest) (ServiceCase, error) {
	if actor.Role != Buyer {
		return ServiceCase{}, Forbidden
	}
	if (b.Type != moneyOnly && b.Type != merchandiseReturn) || !validMemo(b.Reason) || len(b.Items) == 0 || len(b.Items) > maxOrderLines || len(b.Files) > maxPictures {
		return ServiceCase{}, InvalidInput
	}
	return commit(s, func(st *state) (ServiceCase, error) {
		row, err := st.scopedOrder(actor, id)
		if err != nil {
			return ServiceCase{}, err
		}
		prior, save, err := st.replay(actor, caseAction, id, key, b)
		if err != nil {
			return ServiceCase{}, err
		}
		if prior != "" {
			return st.Fulfillment.Cases[prior].Case.view(), nil
		}
		now := s.now()
		if row.PaidAt.IsZero() {
			return ServiceCase{}, InvalidStatus
		}
		if err := st.validateWindow(row.Order, b.Type, now); err != nil {
			return ServiceCase{}, err
		}
		for _, ref := range b.Files {
			if !st.fileOK(actor, ref, caseAttachment) {
				return ServiceCase{}, Forbidden
			}
		}
		for _, ref := range b.Files {
			st.attachClientFile(row.Order.CustomerID, ref)
		}
		goods, grams, err := st.requestedGoods(row.Order, b.Items)
		if err != nil {
			return ServiceCase{}, err
		}
		requested := goods
		if row.Order.Status == ToShip {
			if goods != row.Order.TotalFen-row.FreightFen {
				return ServiceCase{}, InvalidStatus
			}
			requested = row.Order.TotalFen
		}
		c := ServiceCase{ID: newID(), OrderID: id, Status: waiting, RequestedFen: requested, Items: slices.Clone(b.Items), Version: initialVersion}
		entry := serviceEntry{Case: c, Type: b.Type, Reason: b.Reason, Files: slices.Clone(b.Files), GoodsFen: goods, Grams: grams}
		mapFor(&st.Fulfillment.Cases)[c.ID] = entry
		save(c.ID)
		st.audit(actor, caseAction, c.ID, now)
		st.notifyBuyer(row.Order, now)
		return c.view(), nil
	})
}

func (st *state) stepCase(actor User, entry serviceEntry, next caseStatus, action string, now time.Time) Ack {
	entry.Case.Status = next
	entry.Case.Version++
	st.Fulfillment.Cases[entry.Case.ID] = entry
	st.audit(actor, action, entry.Case.ID, now)
	st.notifyBuyer(st.Orders[entry.Case.OrderID].Order, now)
	return Ack{ID: entry.Case.ID, State: string(next), Version: entry.Case.Version}
}

func (s *Service) RequestReturn(actor User, id string, b Note) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	if !validMemo(b.Note) {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		entry, err := st.caseByActor(actor, id)
		if err != nil {
			return Ack{}, err
		}
		if entry.Case.Status != waiting || entry.Type != merchandiseReturn || entry.Inspected {
			return Ack{}, InvalidStatus
		}
		now := s.now()
		entry.ReturnNote = b.Note
		entry.ReturnUntil = now.Add(afterSaleWindow)
		return st.stepCase(actor, entry, returning, returnAction, now), nil
	})
}

func (s *Service) ReturnParcel(actor User, id string, b Shipment) (ServiceCase, error) {
	if actor.Role != Buyer {
		return ServiceCase{}, Forbidden
	}
	if !validShipment(b) {
		return ServiceCase{}, InvalidInput
	}
	return commit(s, func(st *state) (ServiceCase, error) {
		entry, err := st.caseByActor(actor, id)
		if err != nil {
			return ServiceCase{}, err
		}
		now := s.now()
		if entry.Case.Status != returning || now.After(entry.ReturnUntil) {
			return ServiceCase{}, InvalidStatus
		}
		entry.Return = b
		st.stepCase(actor, entry, inspecting, parcelAction, now)
		return st.Fulfillment.Cases[id].Case.view(), nil
	})
}

func (st *state) restockGoods(orderID string, items []ReturnItem, reason, actor string, now time.Time) error {
	row, ok := st.Orders[orderID]
	if !ok {
		return InternalError
	}
	for _, item := range items {
		if err := st.restoreStock(row, item.SKUID, item.Quantity, reason, actor, now); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) Inspect(actor User, id string, b Inspection) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	if b.Version < initialVersion || len(b.Restock) > maxOrderLines || (b.Note != "" && !validMemo(b.Note)) {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		entry, err := st.caseByActor(actor, id)
		if err != nil {
			return Ack{}, err
		}
		if entry.Case.Status != inspecting || entry.Case.Version != b.Version || entry.Inspected {
			return Ack{}, InvalidStatus
		}
		allowed := map[string]int{}
		for _, item := range entry.Case.Items {
			allowed[item.SKUID] = item.Quantity
		}
		for _, item := range b.Restock {
			if item.Quantity <= 0 || item.Quantity > allowed[item.SKUID] {
				return Ack{}, InvalidInput
			}
			delete(allowed, item.SKUID)
		}
		now := s.now()
		if err := st.restockGoods(entry.Case.OrderID, b.Restock, restockReturned, actor.ID, now); err != nil {
			return Ack{}, err
		}
		entry.Inspected = true
		b.Restock = slices.Clone(b.Restock)
		entry.Inspection = b
		return st.stepCase(actor, entry, waiting, inspectionAction, now), nil
	})
}

func (s *Service) CloseCase(actor User, id string, b Reason) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	if !validMemo(b.Reason) || b.Version < initialVersion {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		entry, err := st.caseByActor(actor, id)
		if err != nil {
			return Ack{}, err
		}
		// Once received and re-stocked, do not release the return entitlement
		// by closing the case: that would let the same unit enter stock twice.
		if entry.Case.Version != b.Version || entry.Inspected ||
			(entry.Case.Status != waiting && entry.Case.Status != returning && entry.Case.Status != inspecting) {
			return Ack{}, InvalidStatus
		}
		entry.CloseReason = b.Reason
		return st.stepCase(actor, entry, caseClosed, closeAction, s.now()), nil
	})
}

func (st *state) refundTotals(orderID string) (int64, int64) {
	var total, shipping int64
	for _, refund := range st.Fulfillment.Refunds {
		if refund.OrderID == orderID {
			total += refund.AmountFen
			shipping += refund.FreightFen
		}
	}
	return total, shipping
}

// A refund request stores a local intent only. Its stock and financial effects
// are never inferred from the browser, the boss's action, or a timed retry.
func (s *Service) StartRefund(actor User, id, key string, b Refund) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	if b.Version < initialVersion || b.FreightFen < 0 || strings.TrimSpace(b.Proof) == "" {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		entry, err := st.caseByActor(actor, id)
		if err != nil {
			return Ack{}, err
		}
		previous, save, err := st.replay(actor, refundAction, id, key, b)
		if err != nil {
			return Ack{}, err
		}
		c := entry.Case
		if previous != "" {
			return Ack{ID: previous, State: string(c.Status), Version: c.Version}, nil
		}
		if c.Status != waiting || c.Version != b.Version || (entry.Type == merchandiseReturn && !entry.Inspected) {
			return Ack{}, InvalidStatus
		}
		row := st.Orders[c.OrderID]
		allocated, shipping := st.refundTotals(c.OrderID)
		if row.PaidAt.IsZero() || shipping > row.FreightFen || b.FreightFen > row.FreightFen-shipping ||
			(row.Order.Status == ToShip && b.FreightFen != row.FreightFen) {
			return Ack{}, InvalidStatus
		}
		amount := entry.GoodsFen + b.FreightFen
		if amount <= 0 || amount > row.Order.TotalFen-allocated {
			return Ack{}, InvalidStatus
		}
		now := s.now()
		if !st.useProof(b.Proof, StepUp, "", actor.ID, now) {
			return Ack{}, Forbidden
		}
		ref := newID()
		mapFor(&st.Fulfillment.Refunds)[ref] = RefundRecord{OrderID: c.OrderID, CaseID: id, AmountFen: amount, FreightFen: b.FreightFen, Grams: entry.Grams}
		save(ref)
		entry.Case.RequestedFen = amount
		result := st.stepCase(actor, entry, refunding, refundAction, now)
		result.ID = ref
		return result, nil
	})
}

// VerifiedRefund is an internal projection produced by the TLS webhook
// receiver. No direct order or case route accepts this type as input.
type VerifiedRefund struct {
	ID, ProviderID, TransactionID, MerchantID, OrderID, Currency string
	TotalFen, RefundFen                                          int64
}

func (s *Service) SettleRefund(event VerifiedRefund) error {
	if event.ID == "" || event.ProviderID == "" || event.TransactionID == "" || event.MerchantID == "" ||
		event.OrderID == "" || event.Currency != CNY || event.TotalFen <= 0 || event.RefundFen <= 0 {
		return InvalidInput
	}
	_, err := commit(s, func(st *state) (Ack, error) {
		original, ok := st.Payments[event.TransactionID]
		if !ok || !original.Success || original.OrderID != event.OrderID || original.MerchantID != event.MerchantID ||
			original.AmountFen != event.TotalFen || original.Currency != event.Currency {
			return Ack{}, InvalidInput
		}
		refund, ok := st.Fulfillment.Refunds[event.ID]
		if !ok || refund.OrderID != event.OrderID || refund.AmountFen != event.RefundFen {
			return Ack{}, InvalidInput
		}
		if !refund.SuccessAt.IsZero() {
			if refund.ProviderID != event.ProviderID {
				return Ack{}, IdempotencyConflict
			}
			return Ack{}, nil
		}
		for _, other := range st.Fulfillment.Refunds {
			if other.ProviderID == event.ProviderID {
				return Ack{}, IdempotencyConflict
			}
		}
		entry, ok := st.Fulfillment.Cases[refund.CaseID]
		if !ok || entry.Case.OrderID != event.OrderID || entry.Case.Status != refunding || entry.Case.RequestedFen != refund.AmountFen {
			return Ack{}, InvalidStatus
		}
		row, ok := st.Orders[event.OrderID]
		if !ok || row.PaidAt.IsZero() || row.Order.TotalFen != event.TotalFen {
			return Ack{}, InvalidStatus
		}
		now := s.now()
		actor := User{ID: settleAction}
		if row.Order.Status == ToShip {
			if refund.AmountFen != event.TotalFen {
				return Ack{}, InvalidStatus
			}
			if err := st.restockGoods(entry.Case.OrderID, entry.Case.Items, restockUnshipped, actor.ID, now); err != nil {
				return Ack{}, err
			}
			row.Order.Status = Closed
			st.Orders[event.OrderID] = row
		}
		refund.ProviderID, refund.SuccessAt = event.ProviderID, now
		st.Fulfillment.Refunds[event.ID] = refund
		return st.stepCase(actor, entry, refunded, settleAction, now), nil
	})
	return err
}
