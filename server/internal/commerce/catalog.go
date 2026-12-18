package commerce

import (
	"regexp"
	"slices"
	"strings"
)

// Bounds keep a full 100-line basket within exact JSON integer precision.
const (
	maxBagPriceFen    = 10_000_000
	maxBagGrams       = 1_000_000
	maxShelfBags      = 1_000_000
	productAsset      = "PRODUCT"
	createBeanAction  = "catalog.create"
	editBeanAction    = "catalog.update"
	publishBeanAction = "catalog.visibility"
	saveSpecAction    = "catalog.spec"
	visibleState      = "VISIBLE"
	hiddenState       = "HIDDEN"
)

var skuCode = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$`)

type Bean struct {
	Name      string   `json:"name"`
	Origin    string   `json:"origin"`
	Category  string   `json:"category"`
	Roast     string   `json:"roast"`
	Flavor    string   `json:"flavor"`
	MainImage string   `json:"mainImage"`
	SpecIDs   []string `json:"specIds,omitempty"`
	Version   int      `json:"version,omitempty"`
}
type BeanDetail struct {
	ID      string    `json:"id"`
	Bean    Bean      `json:"bean"`
	Visible bool      `json:"visible"`
	SKUs    []Product `json:"skus"`
}
type Publish struct {
	Visible bool `json:"visible"`
	Version int  `json:"version"`
}
type Spec struct {
	Code        string `json:"code"`
	WeightGrams int    `json:"weightGrams"`
	PriceFen    int64  `json:"priceFen"`
	Threshold   int    `json:"threshold"`
	Version     int    `json:"version,omitempty"`
}
type catalogEntry struct {
	Bean    Bean
	Visible bool
}
type skuEntry struct {
	BeanID string
	Spec   Spec
}

// Product is the single source of truth for sellable quantities. Catalog
// metadata adds the grouping and independent price, visibility and stock versions.
type CatalogState struct {
	Beans     map[string]catalogEntry
	Specs     map[string]skuEntry
	Ledger    map[string][]movementRecord
	Changes   map[string]stockSubmission
	Revisions map[string]int
	Settings  Settings
	Jobs      map[string]exportJob
}

func (st *state) catalogIndex() CatalogState {
	index := st.Catalog
	if index.Beans != nil {
		return index
	}
	// Old encrypted fixtures contain one SKU per bean. Adapt without mutating
	// under the read lock, and persist at the first product edit.
	index.Beans = make(map[string]catalogEntry, len(st.Products))
	index.Specs = make(map[string]skuEntry, len(st.Products))
	for _, p := range st.Products {
		index.Beans[p.ID] = catalogEntry{Visible: true, Bean: Bean{
			Name: p.Name, Origin: p.Origin, Category: p.Category, Roast: p.Roast, Flavor: p.Flavor, MainImage: p.ArtworkKey,
			SpecIDs: []string{p.ID}, Version: initialVersion,
		}}
		index.Specs[p.ID] = skuEntry{BeanID: p.ID, Spec: Spec{
			Code: p.ID, PriceFen: p.PriceFen, WeightGrams: p.WeightGrams, Version: initialVersion,
		}}
	}
	return index
}
func (st *state) forSale(skuID string) bool {
	if st.Catalog.Beans == nil {
		_, ok := st.product(skuID)
		return ok
	}
	entry, ok := st.Catalog.Specs[skuID]
	return ok && st.Catalog.Beans[entry.BeanID].Visible
}
func (st *state) beanView(index CatalogState, id string) BeanDetail {
	row := index.Beans[id]
	row.Bean.SpecIDs = slices.Clone(row.Bean.SpecIDs)
	details := BeanDetail{ID: id, Visible: row.Visible, Bean: row.Bean, SKUs: make([]Product, 0, len(row.Bean.SpecIDs))}
	for _, skuID := range row.Bean.SpecIDs {
		if p, ok := st.product(skuID); ok {
			details.SKUs = append(details.SKUs, *p)
		}
	}
	return details
}
func (s *Service) ProductDetail(id string) (BeanDetail, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	index := s.data.catalogIndex()
	if sku, ok := index.Specs[id]; ok {
		id = sku.BeanID
	}
	if !index.Beans[id].Visible {
		return BeanDetail{}, NotFound
	}
	return s.data.beanView(index, id), nil
}
func (s *Service) Catalog(actor User) ([]BeanDetail, error) {
	if !actor.Role.IsSeller() {
		return nil, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	index := s.data.catalogIndex()
	ids := make([]string, 0, len(index.Beans))
	for id, b := range index.Beans {
		if b.Visible || actor.Role == Admin {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	results := make([]BeanDetail, 0, len(ids))
	for _, id := range ids {
		detail := s.data.beanView(index, id)
		if actor.Role == Admin {
			for i, sku := range detail.SKUs {
				spec := index.Specs[sku.ID].Spec
				detail.SKUs[i].Threshold = spec.Threshold
				detail.SKUs[i].SpecVersion = spec.Version
				detail.SKUs[i].SpecCode = spec.Code
			}
		}
		results = append(results, detail)
	}
	return results, nil
}

func (b Bean) valid() bool {
	for _, v := range []string{b.Name, b.Origin, b.Category, b.Roast, b.Flavor, b.MainImage} {
		if !textWithin(strings.TrimSpace(v), 1, maxName) {
			return false
		}
	}
	return b.Version >= 0
}
func (b Bean) populate(p *Product) {
	p.Name, p.Origin, p.Category, p.Roast, p.Flavor = b.Name, b.Origin, b.Category, b.Roast, b.Flavor
	p.ArtworkKey = b.MainImage
}
func (s *Service) CreateBean(actor User, b Bean) (BeanDetail, error) {
	if actor.Role != Admin {
		return BeanDetail{}, Forbidden
	}
	if !b.valid() || b.Version > initialVersion || len(b.SpecIDs) != 0 {
		return BeanDetail{}, InvalidInput
	}
	return commit(s, func(st *state) (BeanDetail, error) {
		if !st.fileOK(actor, b.MainImage, productAsset) {
			return BeanDetail{}, InvalidInput
		}
		st.Catalog = st.catalogIndex()
		id := newID()
		b.Version = initialVersion
		st.Catalog.Beans[id] = catalogEntry{Bean: b}
		st.audit(actor, createBeanAction, id, s.now())
		return st.beanView(st.Catalog, id), nil
	})
}
func (s *Service) UpdateBean(actor User, id string, b Bean) (BeanDetail, error) {
	if actor.Role != Admin {
		return BeanDetail{}, Forbidden
	}
	if !b.valid() {
		return BeanDetail{}, InvalidInput
	}
	return commit(s, func(st *state) (BeanDetail, error) {
		st.Catalog = st.catalogIndex()
		entry, ok := st.Catalog.Beans[id]
		if !ok {
			return BeanDetail{}, NotFound
		}
		if b.Version != 0 && entry.Bean.Version != b.Version {
			return BeanDetail{}, InvalidStatus
		}
		if b.MainImage != entry.Bean.MainImage && !st.fileOK(actor, b.MainImage, productAsset) {
			return BeanDetail{}, InvalidInput
		}
		// Prevent cross-product SKU reassignment through a metadata update.
		if b.SpecIDs != nil && !slices.Equal(b.SpecIDs, entry.Bean.SpecIDs) {
			return BeanDetail{}, InvalidInput
		}
		b.SpecIDs = entry.Bean.SpecIDs
		b.Version = entry.Bean.Version + 1
		for _, skuID := range b.SpecIDs {
			p, ok := st.product(skuID)
			if !ok {
				return BeanDetail{}, InternalError
			}
			b.populate(p)
		}
		entry.Bean = b
		st.Catalog.Beans[id] = entry
		st.audit(actor, editBeanAction, id, s.now())
		return st.beanView(st.Catalog, id), nil
	})
}
func (s *Service) PublishBean(actor User, id string, in Publish) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	if in.Version < initialVersion {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		st.Catalog = st.catalogIndex()
		entry, ok := st.Catalog.Beans[id]
		if !ok {
			return Ack{}, NotFound
		}
		if entry.Bean.Version != in.Version || in.Visible && len(entry.Bean.SpecIDs) == 0 {
			return Ack{}, InvalidStatus
		}
		if entry.Visible != in.Visible {
			entry.Visible = in.Visible
			entry.Bean.Version++
			st.Catalog.Beans[id] = entry
			st.audit(actor, publishBeanAction, id, s.now())
		}
		status := hiddenState
		if in.Visible {
			status = visibleState
		}
		return Ack{ID: id, State: status, Version: entry.Bean.Version}, nil
	})
}

func (spec Spec) valid() bool {
	return skuCode.MatchString(spec.Code) && spec.WeightGrams >= 1 && spec.WeightGrams <= maxBagGrams &&
		spec.PriceFen >= 1 && spec.PriceFen <= maxBagPriceFen && spec.Threshold >= 0 && spec.Threshold <= maxShelfBags && spec.Version >= 0
}
func (s *Service) EditSKU(actor User, id, skuID string, spec Spec) (Product, error) {
	if actor.Role != Admin {
		return Product{}, Forbidden
	}
	if !spec.valid() || !skuCode.MatchString(skuID) {
		return Product{}, InvalidInput
	}
	return commit(s, func(st *state) (Product, error) {
		st.Catalog = st.catalogIndex()
		entry, ok := st.Catalog.Beans[id]
		if !ok {
			return Product{}, NotFound
		}
		previous, exists := st.Catalog.Specs[skuID]
		if exists && previous.BeanID != id {
			return Product{}, NotFound
		}
		for key, other := range st.Catalog.Specs {
			if key != skuID && strings.EqualFold(spec.Code, other.Spec.Code) {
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
			if spec.Version > initialVersion {
				return Product{}, InvalidStatus
			}
			st.Products = append(st.Products, Product{ID: skuID})
			p = &st.Products[len(st.Products)-1]
			entry.Bean.SpecIDs = append(entry.Bean.SpecIDs, skuID)
		} else if spec.Version != previous.Spec.Version {
			// A request without a revision is a create. It must never replace
			// a SKU that another manager just added under the same identifier.
			return Product{}, InvalidStatus
		}
		spec.Version = previous.Spec.Version + 1
		entry.Bean.Version++
		entry.Bean.populate(p)
		p.WeightGrams, p.PriceFen = spec.WeightGrams, spec.PriceFen
		st.Catalog.Specs[skuID] = skuEntry{BeanID: id, Spec: spec}
		st.Catalog.Beans[id] = entry
		st.audit(actor, saveSpecAction, skuID, s.now())
		return *p, nil
	})
}
