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
	CategoryID  string             `json:"categoryId,omitempty"`
	Description string             `json:"description,omitempty"`
	Attributes  []ProductAttribute `json:"attributes,omitempty"`
	Tags        []string           `json:"tags,omitempty"`
	InitialSpec *Spec              `json:"initialSpec,omitempty"`
	Name        string             `json:"name"`
	Origin      string             `json:"origin"`
	Category    string             `json:"category"`
	Roast       string             `json:"roast"`
	Flavor      string             `json:"flavor"`
	MainImage   string             `json:"mainImage"`
	SpecIDs     []string           `json:"specIds,omitempty"`
	Version     int                `json:"version,omitempty"`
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
	SpecName      string `json:"specName,omitempty"`
	Stock         *int   `json:"stock,omitempty"`
	PreviousStock *int   `json:"previousStock,omitempty"`
	Code          string `json:"code"`
	WeightGrams   int    `json:"weightGrams"`
	PriceFen      int64  `json:"priceFen"`
	Threshold     int    `json:"threshold"`
	Version       int    `json:"version,omitempty"`
}
type catalogEntry struct {
	Bean    Bean
	Visible bool
}
type skuEntry struct {
	StockEpoch int
	BeanID     string
	Spec       Spec
}

// Product is the single source of truth for sellable quantities. Catalog
// metadata adds the grouping and independent price, visibility and stock versions.
type CatalogState struct {
	Categories map[string]ProductCategory
	Beans      map[string]catalogEntry
	Specs      map[string]skuEntry
	Ledger     map[string][]movementRecord
	Changes    map[string]stockSubmission
	Revisions  map[string]int
	Settings   Settings
	Jobs       map[string]exportJob
}

func (st *state) catalogIndex() CatalogState {
	index := st.Catalog
	if index.Categories == nil {
		index.Categories = map[string]ProductCategory{coffeeCategory: defaultCategory}
	}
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
	row.Bean = row.Bean.view()
	details := BeanDetail{ID: id, Visible: row.Visible, Bean: row.Bean, SKUs: make([]Product, 0, len(row.Bean.SpecIDs))}
	for _, skuID := range row.Bean.SpecIDs {
		if p, ok := st.product(skuID); ok {
			sku := p.view()
			sku.ProductID = id
			details.SKUs = append(details.SKUs, sku)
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
		if actor.Role == Admin {
			results = append(results, s.data.ownerView(index, id))
		} else {
			results = append(results, s.data.beanView(index, id))
		}
	}
	return results, nil
}

func (st *state) ownerView(index CatalogState, id string) BeanDetail {
	detail := st.beanView(index, id)
	for i, sku := range detail.SKUs {
		spec := index.Specs[sku.ID].Spec
		detail.SKUs[i] = sku.editable(spec)
	}
	return detail
}

func (p Product) editable(spec Spec) Product {
	// Existing snapshots can predate normalization on save.
	if p.Unlimited {
		spec.Threshold = 0
	}
	p.Threshold, p.SpecVersion, p.SpecCode = spec.Threshold, spec.Version, spec.Code
	return p
}

func (b Bean) view() Bean {
	b.CategoryID = categoryID(b.CategoryID)
	b.Attributes = slices.Clone(b.Attributes)
	b.Tags = slices.Clone(b.Tags)
	b.SpecIDs = slices.Clone(b.SpecIDs)
	b.InitialSpec = nil
	return b
}

func (p Product) view() Product {
	if p.ProductID == "" {
		p.ProductID = p.ID
	}
	p.CategoryID = categoryID(p.CategoryID)
	p.Attributes = slices.Clone(p.Attributes)
	p.Tags = slices.Clone(p.Tags)
	return p
}

func (b Bean) valid() bool {
	if !textWithin(strings.TrimSpace(b.Name), 1, maxName) || !textWithin(strings.TrimSpace(b.Category), 1, maxName) ||
		!validDescription(b.Description) || b.Version < 0 || len(b.Attributes) > maxLabels {
		return false
	}
	// Coffee clients mirror these custom attribute values into legacy fields.
	for _, v := range []string{b.Origin, b.Roast, b.Flavor} {
		if !textWithin(v, 0, maxAttributeValue) {
			return false
		}
	}
	return textWithin(b.MainImage, 0, maxName)
}

func (b *Bean) normalize(index CatalogState) bool {
	if !b.valid() {
		return false
	}
	b.CategoryID = categoryID(b.CategoryID)
	category, ok := index.Categories[b.CategoryID]
	if !ok {
		return false
	}
	if b.CategoryID != coffeeCategory {
		b.Category = category.Name
	}
	b.Tags, ok = cleanLabels(b.Tags)
	if !ok {
		return false
	}
	b.Attributes = slices.Clone(b.Attributes)
	names := make([]string, 0, len(b.Attributes))
	for i, pair := range b.Attributes {
		pair.Name = strings.TrimSpace(pair.Name)
		pair.Value = strings.TrimSpace(pair.Value)
		if !textWithin(pair.Value, 1, maxAttributeValue) {
			return false
		}
		b.Attributes[i] = pair
		names = append(names, pair.Name)
	}
	_, ok = cleanLabels(names)
	return ok
}

func (b Bean) populate(p *Product) {
	p.Name, p.Origin, p.Category, p.Roast, p.Flavor = b.Name, b.Origin, b.Category, b.Roast, b.Flavor
	p.ArtworkKey = b.MainImage
	p.CategoryID, p.Description, p.Attributes, p.Tags = b.CategoryID, b.Description, b.Attributes, b.Tags
}
func (s *Service) CreateBean(actor User, b Bean) (BeanDetail, error) {
	if actor.Role != Admin {
		return BeanDetail{}, Forbidden
	}
	if !b.valid() || b.Version > initialVersion || len(b.SpecIDs) != 0 ||
		(b.CategoryID != "") != (b.InitialSpec != nil) || (b.InitialSpec != nil && strings.TrimSpace(b.InitialSpec.SpecName) == "") {
		return BeanDetail{}, InvalidInput
	}
	return commit(s, func(st *state) (BeanDetail, error) {
		if b.MainImage != "" && !st.fileOK(actor, b.MainImage, productAsset) {
			return BeanDetail{}, InvalidInput
		}
		st.Catalog = st.catalogIndex()
		if !b.normalize(st.Catalog) {
			return BeanDetail{}, InvalidInput
		}
		id := newID()
		first := b.InitialSpec
		b.InitialSpec = nil
		b.Version = initialVersion
		st.Catalog.Beans[id] = catalogEntry{Bean: b}
		st.audit(actor, createBeanAction, id, s.now())
		if first != nil {
			if _, err := st.saveSKU(actor, id, first.Code, *first, true, s.now()); err != nil {
				return BeanDetail{}, err
			}
		}
		return st.ownerView(st.Catalog, id), nil
	})
}

// Only legacy requests editing a plain coffee product may omit the version.
// A managed coffee product still has a named SKU, even if the caller drops
// categoryId from its payload.
func (index CatalogState) legacyBean(b Bean) bool {
	if categoryID(b.CategoryID) != coffeeCategory || b.Description != "" || len(b.Attributes) != 0 || len(b.Tags) != 0 {
		return false
	}
	for _, skuID := range b.SpecIDs {
		if index.Specs[skuID].Spec.SpecName != "" {
			return false
		}
	}
	return true
}

func (s *Service) UpdateBean(actor User, id string, b Bean) (BeanDetail, error) {
	if actor.Role != Admin {
		return BeanDetail{}, Forbidden
	}
	if !b.valid() || b.InitialSpec != nil {
		return BeanDetail{}, InvalidInput
	}
	return commit(s, func(st *state) (BeanDetail, error) {
		st.Catalog = st.catalogIndex()
		entry, ok := st.Catalog.Beans[id]
		if !ok {
			return BeanDetail{}, NotFound
		}
		if b.Version == 0 && (b.CategoryID != "" || !st.Catalog.legacyBean(entry.Bean)) {
			return BeanDetail{}, InvalidInput
		}
		if b.Version != 0 && entry.Bean.Version != b.Version {
			return BeanDetail{}, InvalidStatus
		}
		if b.CategoryID == "" {
			b.CategoryID, b.Description, b.Tags, b.Attributes = entry.Bean.CategoryID, entry.Bean.Description, entry.Bean.Tags, entry.Bean.Attributes
		}
		if !b.normalize(st.Catalog) {
			return BeanDetail{}, InvalidInput
		}
		if b.MainImage != "" && b.MainImage != entry.Bean.MainImage && !st.fileOK(actor, b.MainImage, productAsset) {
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
		return st.ownerView(st.Catalog, id), nil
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
