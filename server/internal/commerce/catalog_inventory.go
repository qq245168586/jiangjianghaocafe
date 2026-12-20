package commerce

import (
	"crypto/sha256"
	"encoding/json"
	"strings"
	"time"
)

const (
	adjustAction         = "stock.adjust"
	overflowPendingCount = "OVERFLOW_PENDING_COUNT"
	maxStockReason       = 240
	maxBatch             = 100
)

type InventoryChange struct {
	QuantityDelta int    `json:"quantityDelta"`
	Reason        string `json:"reason"`
	Batch         string `json:"batch,omitempty"`
	RoastDate     string `json:"roastDate,omitempty"`
	Version       int    `json:"version"`
}
type Movement struct {
	ID            string    `json:"id"`
	SKUID         string    `json:"skuId"`
	QuantityDelta int       `json:"quantityDelta"`
	Reason        string    `json:"reason"`
	At            time.Time `json:"at"`
	Operator      string    `json:"operator"`
}
type movementRecord struct {
	Movement         Movement
	Batch, RoastDate string
}
type stockSubmission struct {
	Digest [sha256.Size]byte
	Result Movement
}

// Include reservations, expiry, cancellation and returns in the same append-only
// ledger. Callers own the product mutation and insert the ledger entry atomically.
func (st *state) recordMovement(skuID string, delta int, reason, actor string, at time.Time) {
	st.addMovement(Movement{ID: newID(), SKUID: skuID, QuantityDelta: delta, Reason: reason, At: at, Operator: actor}, "", "")
}
func (st *state) addMovement(m Movement, batch, roastDate string) {
	if st.Catalog.Ledger == nil {
		st.Catalog.Ledger = make(map[string][]movementRecord)
	}
	st.Catalog.Ledger[m.SKUID] = append(st.Catalog.Ledger[m.SKUID], movementRecord{Movement: m, Batch: batch, RoastDate: roastDate})
}
func (s *Service) Movements(actor User, skuID string) ([]Movement, error) {
	rows, _, err := s.StockLedger(actor, skuID)
	return rows, err
}

// StockLedger reads the manual adjustment revision and movement list under one
// lock. Reservations and cancellations add rows without advancing this version.
func (s *Service) StockLedger(actor User, skuID string) ([]Movement, int, error) {
	if actor.Role != Admin {
		return nil, 0, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if _, ok := s.data.product(skuID); !ok {
		return nil, 0, NotFound
	}
	records := s.data.Catalog.Ledger[skuID]
	result := make([]Movement, len(records))
	for i, row := range records {
		result[len(result)-1-i] = row.Movement
	}
	return result, s.data.Catalog.Revisions[skuID] + initialVersion, nil
}

// Until dispatch, cancellation, expiry or a verified full refund may
// release the entire reservation. Payment alone does not free that space.
func (st *state) lockedBags(skuID string) int {
	locked := 0
	for _, row := range st.Orders {
		if row.Order.Status == Unpaid || row.Order.Status == ToShip {
			for _, line := range row.Order.Items {
				if line.SKUID == skuID && st.tracksStock(row, skuID) {
					locked += line.Quantity
				}
			}
		}
	}
	return locked
}
func (in InventoryChange) valid(at time.Time) bool {
	if in.RoastDate != "" {
		roast, err := time.ParseInLocation(time.DateOnly, in.RoastDate, salesZone)
		if err != nil || roast.After(at) {
			return false
		}
	}
	return in.Version >= 1 && in.QuantityDelta != 0 && textWithin(strings.TrimSpace(in.Reason), 1, maxStockReason) && textWithin(in.Batch, 0, maxBatch)
}
func (s *Service) AdjustStock(actor User, id, key string, in InventoryChange) (Movement, error) {
	if actor.Role != Admin {
		return Movement{}, Forbidden
	}
	key = strings.TrimSpace(key)
	if !textWithin(key, 1, maxSubmissionKey) || !in.valid(s.now()) {
		return Movement{}, InvalidInput
	}
	raw, err := json.Marshal(struct {
		SKU    string
		Change InventoryChange
	}{id, in})
	if err != nil {
		return Movement{}, InvalidInput
	}
	digest := sha256.Sum256(raw)
	scope := actor.ID + "/" + key
	return commit(s, func(st *state) (Movement, error) {
		index := &st.Catalog
		if prev, ok := index.Changes[scope]; ok {
			if prev.Digest != digest {
				return Movement{}, IdempotencyConflict
			}
			return prev.Result, nil
		}
		p, ok := st.product(id)
		if !ok {
			return Movement{}, NotFound
		}
		// Manual adjustments use their own sequence; ordinary checkout activity
		// is rechecked against current available bags inside this transaction.
		if p.Unlimited || index.Revisions[id]+initialVersion != in.Version {
			return Movement{}, InvalidStatus
		}
		if in.QuantityDelta < -p.Available {
			return Movement{}, InsufficientStock
		}
		if in.QuantityDelta > 0 && in.QuantityDelta > maxShelfBags-p.Available-st.lockedBags(id) {
			return Movement{}, InvalidInput
		}
		m := Movement{ID: newID(), SKUID: id, QuantityDelta: in.QuantityDelta, Reason: in.Reason, At: s.now(), Operator: actor.ID}
		if index.Changes == nil {
			index.Changes = map[string]stockSubmission{}
		}
		if index.Revisions == nil {
			index.Revisions = map[string]int{}
		}
		index.Revisions[id]++
		p.Available += in.QuantityDelta
		st.addMovement(m, in.Batch, in.RoastDate)
		index.Changes[scope] = stockSubmission{Digest: digest, Result: m}
		st.audit(actor, adjustAction, id, m.At)
		return m, nil
	})
}

// Legacy rows have epoch zero. An order made without stock tracking can
// never create stock when cancelled, even if the SKU has changed modes.
const untrackedStock = -1

func (st *state) tracksStock(row orderRecord, id string) bool {
	return row.StockEpochs[id] == st.Catalog.Specs[id].StockEpoch
}

func (st *state) restoreStock(row orderRecord, id string, quantity int, reason, actor string, now time.Time) error {
	p, ok := st.product(id)
	if !ok {
		return InternalError
	}
	if p.Unlimited || !st.tracksStock(row, id) {
		return nil
	}
	room := maxShelfBags - p.Available
	// An inspection is discretionary new stock, not a release of held units.
	if reason == restockReturned && quantity > room-st.lockedBags(id) {
		return InvalidStatus
	}
	st.recordMovement(id, quantity, reason, actor, now)
	if quantity > room {
		// A legacy snapshot may already be overcommitted. Never block a
		// verified refund. Move excess units out of saleable inventory for
		// a manual count, keeping both movements in the same transaction.
		st.recordMovement(id, room-quantity, overflowPendingCount, actor, now)
		quantity = room
	}
	p.Available += quantity
	return nil
}
