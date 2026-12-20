package commerce

import (
	"strings"
	"time"
)

const (
	maxSpecName    = 64
	setStockAction = "SET_STOCK"
)

func (spec Spec) valid() bool {
	if !skuCode.MatchString(spec.Code) || spec.WeightGrams < 0 || spec.WeightGrams > maxBagGrams ||
		spec.PriceFen < 1 || spec.PriceFen > maxBagPriceFen || spec.Threshold < 0 || spec.Threshold > maxShelfBags || spec.Version < 0 {
		return false
	}
	if spec.SpecName == "" {
		return spec.WeightGrams > 0 && spec.Stock == nil && spec.PreviousStock == nil
	}
	return textWithin(strings.TrimSpace(spec.SpecName), 1, maxSpecName) &&
		(spec.Stock == nil || *spec.Stock >= 0 && *spec.Stock <= maxShelfBags) &&
		(spec.PreviousStock == nil || *spec.PreviousStock >= 0 && *spec.PreviousStock <= maxShelfBags)
}

func (s *Service) EditSKU(actor User, id, skuID string, spec Spec) (Product, error) {
	if actor.Role != Admin {
		return Product{}, Forbidden
	}
	return commit(s, func(st *state) (Product, error) {
		st.Catalog = st.catalogIndex()
		return st.saveSKU(actor, id, skuID, spec, false, s.now())
	})
}

// A new product and its initial SKU use the same transaction and bean version.
func (st *state) saveSKU(actor User, id, skuID string, spec Spec, initial bool, now time.Time) (Product, error) {
	if !spec.valid() || !skuCode.MatchString(skuID) {
		return Product{}, InvalidInput
	}
	spec.SpecName = strings.TrimSpace(spec.SpecName)
	entry, ok := st.Catalog.Beans[id]
	if !ok {
		return Product{}, NotFound
	}
	previous, exists := st.Catalog.Specs[skuID]
	if exists && previous.BeanID != id {
		if initial {
			return Product{}, InvalidStatus
		}
		return Product{}, NotFound
	}
	if exists && spec.Version != previous.Spec.Version || !exists && spec.Version > initialVersion {
		return Product{}, InvalidStatus
	}
	for key, other := range st.Catalog.Specs {
		if key == skuID {
			continue
		}
		if strings.EqualFold(spec.Code, other.Spec.Code) || (spec.SpecName != "" && other.BeanID == id && strings.EqualFold(other.Spec.SpecName, spec.SpecName)) {
			return Product{}, InvalidStatus
		}
	}
	p, found := st.product(skuID)
	if exists != found {
		return Product{}, InternalError
	}
	if !exists {
		if _, used := st.Catalog.Beans[skuID]; used && skuID != id {
			return Product{}, InvalidStatus
		}
		if spec.PreviousStock != nil {
			return Product{}, InvalidInput
		}
		st.Products = append(st.Products, Product{ID: skuID})
		p = &st.Products[len(st.Products)-1]
		entry.Bean.SpecIDs = append(entry.Bean.SpecIDs, skuID)
	}
	if spec.SpecName != "" {
		if exists && !p.Unlimited && (spec.PreviousStock == nil || *spec.PreviousStock != p.Available) {
			return Product{}, InvalidStatus
		}
		if p.Unlimited && spec.PreviousStock != nil {
			return Product{}, InvalidStatus
		}
		if err := st.setSpecStock(p, spec.Stock, &previous, exists, actor.ID, now); err != nil {
			return Product{}, err
		}
		p.SpecName = spec.SpecName
	} else {
		// Legacy edits never switch the mode or reset a custom variant's label.
		spec.SpecName = p.SpecName
	}
	if p.Unlimited {
		spec.Threshold = 0
	}
	spec.Stock, spec.PreviousStock = nil, nil
	spec.Version = previous.Spec.Version + 1
	if !initial {
		entry.Bean.Version++
	}
	entry.Bean.populate(p)
	p.ProductID = id
	p.WeightGrams, p.PriceFen = spec.WeightGrams, spec.PriceFen
	previous.BeanID, previous.Spec = id, spec
	st.Catalog.Specs[skuID] = previous
	st.Catalog.Beans[id] = entry
	st.audit(actor, saveSpecAction, skuID, now)
	return p.view().editable(spec), nil
}

func (st *state) setSpecStock(p *Product, stock *int, previous *skuEntry, exists bool, operator string, at time.Time) error {
	next := 0
	if stock != nil {
		next = *stock
		if next > p.Available && next > maxShelfBags-st.lockedBags(p.ID) {
			return InvalidInput
		}
	}
	switching := p.Unlimited != (stock == nil)
	if exists && switching {
		previous.StockEpoch++
	}
	delta := next - p.Available
	if exists && (switching || delta != 0) {
		if st.Catalog.Revisions == nil {
			st.Catalog.Revisions = map[string]int{}
		}
		st.Catalog.Revisions[p.ID]++
	}
	if delta != 0 {
		st.recordMovement(p.ID, delta, setStockAction, operator, at)
	}
	p.Available, p.Unlimited = next, stock == nil
	return nil
}
