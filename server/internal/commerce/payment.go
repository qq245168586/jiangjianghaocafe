package commerce

import (
	"context"
	"time"
)

const (
	CNY            = "CNY"
	reservationTTL = 30 * time.Minute
)

// Receipt is an internal value returned by a verified payment channel.
// It is intentionally absent from all HTTP request types.
type Receipt struct {
	OrderID, TransactionID, MerchantID, Currency string
	AmountFen                                    int64
	Success                                      bool
}

// PaymentSource must authenticate the upstream response before returning it.
type PaymentSource interface {
	Lookup(ctx context.Context, orderID string) (Receipt, error)
}

// Reconcile is for a trusted server worker only. No live payment source is configured locally.
func (s *Service) Reconcile(ctx context.Context, source PaymentSource, merchant, orderID string) error {
	if source == nil || merchant == "" || orderID == "" {
		return InvalidInput
	}
	receipt, err := source.Lookup(ctx, orderID)
	if err != nil {
		return err
	}
	if !receipt.Success || receipt.TransactionID == "" || receipt.Currency != CNY ||
		receipt.MerchantID != merchant || receipt.OrderID != orderID {
		return InvalidInput
	}
	_, err = commit(s, func(st *state) (struct{}, error) {
		var empty struct{}
		row, ok := st.Orders[orderID]
		if !ok {
			return empty, NotFound
		}
		if receipt.AmountFen <= 0 || receipt.AmountFen != row.Order.TotalFen {
			return empty, InvalidInput
		}
		if previous, seen := st.Payments[receipt.TransactionID]; seen {
			if previous != receipt {
				return empty, IdempotencyConflict
			}
			return empty, nil
		}
		if row.Order.Status != Unpaid {
			return empty, InvalidStatus
		}
		// Available was reduced at reservation. Converting the hold to a sale
		// must not decrement available a second time.
		row.Order.Status, row.PaidAt = ToShip, s.now()
		st.Orders[orderID] = row
		st.Payments[receipt.TransactionID] = receipt
		st.notifyBuyer(row.Order, s.now())
		st.audit(User{ID: "wechat"}, "onPayment", orderID, s.now())
		return empty, nil
	})
	return err
}

// ExpireDemo applies only when payment initiation is disabled. A live channel
// must query and close the provider's order before releasing any reservation.
func (s *Service) ExpireDemo() error {
	cutoff := s.now().Add(-reservationTTL)
	s.mu.RLock()
	expired := false
	for _, row := range s.data.Orders {
		if row.Order.Status == Unpaid && !row.Order.CreatedAt.After(cutoff) {
			expired = true
			break
		}
	}
	s.mu.RUnlock()
	if !expired {
		return nil
	}
	_, err := commit(s, func(st *state) (int, error) {
		for id, row := range st.Orders {
			if row.Order.Status != Unpaid || row.Order.CreatedAt.After(cutoff) {
				continue
			}
			for _, line := range row.Order.Items {
				p, ok := st.product(line.SKUID)
				if !ok {
					return 0, InternalError
				}
				p.Available += line.Quantity
				st.recordMovement(line.SKUID, line.Quantity, "EXPIRE", "timer", s.now())
			}
			row.Order.Status = Closed
			st.Orders[id] = row
		}
		return 0, nil
	})
	return err
}
