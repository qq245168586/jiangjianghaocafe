package commerce

import (
	_ "embed"
	"encoding/json"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	coffeeCategory       = "coffee"
	maxCategoryName      = 64
	maxAttributeValue    = 128
	maxDescription       = 2000
	maxLabels            = 20
	newCategoryAction    = "category.create"
	editCategoryAction   = "category.update"
	deleteCategoryAction = "category.delete"
	deletedCategoryState = "DELETED"
)

type ProductAttribute struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type CategoryInput struct {
	Name           string   `json:"name"`
	Description    string   `json:"description,omitempty"`
	AttributeNames []string `json:"attributeNames"`
	// nil is a pre-options request or snapshot. [] explicitly clears the template.
	AttributeOptions *[]CategoryAttributeOptions `json:"attributeOptions,omitempty"`
	Tags             []string                    `json:"tags"`
	Version          int                         `json:"version,omitempty"`
}

type ProductCategory struct {
	ID string `json:"id"`
	CategoryInput
}

//go:embed categories.json
var defaultCategoryJSON []byte

var defaultCategory = func() ProductCategory {
	var c CategoryInput
	if err := json.Unmarshal(defaultCategoryJSON, &c); err != nil {
		panic(err)
	}
	c.Version = initialVersion
	return ProductCategory{ID: coffeeCategory, CategoryInput: c}
}()

// Missing IDs belong to the legacy coffee catalog. Preserve their finer
// category label (e.g. SOE) independently of this grouping.
func categoryID(id string) string {
	if id == "" {
		return coffeeCategory
	}
	return id
}

func (c ProductCategory) view() ProductCategory {
	c.AttributeNames = slices.Clone(c.AttributeNames)
	c.AttributeOptions = c.optionsFor(c.AttributeNames)
	c.Tags = slices.Clone(c.Tags)
	return c
}

func (s *Service) Categories(actor User) ([]ProductCategory, error) {
	if !actor.Role.IsSeller() {
		return nil, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	index := s.data.catalogIndex()
	rows := []ProductCategory{index.Categories[coffeeCategory].view()}
	for id, row := range index.Categories {
		if id != coffeeCategory {
			rows = append(rows, row.view())
		}
	}
	slices.SortFunc(rows[1:], func(a, b ProductCategory) int { return strings.Compare(a.Name, b.Name) })
	return rows, nil
}

func validDescription(v string) bool {
	return utf8.RuneCountInString(v) <= maxDescription && strings.IndexFunc(v, func(r rune) bool {
		return unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t'
	}) < 0
}

func cleanLabels(values []string) ([]string, bool) {
	return cleanBoundedLabels(values, maxLabels, maxCategoryName)
}

func cleanBoundedLabels(values []string, limit, length int) ([]string, bool) {
	if len(values) > limit {
		return nil, false
	}
	out := make([]string, 0, len(values))
	for _, raw := range values {
		v := strings.TrimSpace(raw)
		if !textWithin(v, 1, length) {
			return nil, false
		}
		for _, other := range out {
			if strings.EqualFold(v, other) {
				return nil, false
			}
		}
		out = append(out, v)
	}
	return out, true
}

func (s *Service) CreateCategory(actor User, in CategoryInput) (ProductCategory, error) {
	return s.saveCategory(actor, "", in)
}

func (s *Service) UpdateCategory(actor User, id string, in CategoryInput) (ProductCategory, error) {
	if id == "" {
		return ProductCategory{}, InvalidInput
	}
	return s.saveCategory(actor, id, in)
}

func (s *Service) saveCategory(actor User, id string, in CategoryInput) (ProductCategory, error) {
	if actor.Role != Admin {
		return ProductCategory{}, Forbidden
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Description = strings.TrimSpace(in.Description)
	var validNames, validTags bool
	in.AttributeNames, validNames = cleanLabels(in.AttributeNames)
	in.Tags, validTags = cleanLabels(in.Tags)
	if !validNames || !validTags || !textWithin(in.Name, 1, maxCategoryName) || !validDescription(in.Description) ||
		in.Version < 0 || (id == "" && in.Version > initialVersion) || (id != "" && in.Version < initialVersion) {
		return ProductCategory{}, InvalidInput
	}
	if in.AttributeOptions != nil {
		groups, ok := cleanAttributeOptions(in.AttributeNames, *in.AttributeOptions)
		if !ok {
			return ProductCategory{}, InvalidInput
		}
		in.AttributeOptions = &groups
	}
	return commit(s, func(st *state) (ProductCategory, error) {
		st.Catalog = st.catalogIndex()
		categories := st.Catalog.Categories
		for key, row := range categories {
			if key != id && strings.EqualFold(row.Name, in.Name) {
				return ProductCategory{}, InvalidStatus
			}
		}
		action := newCategoryAction
		if id == "" {
			id = newID()
			in.Version = initialVersion
		} else {
			existing, ok := categories[id]
			if !ok {
				return ProductCategory{}, NotFound
			}
			if existing.Version != in.Version {
				return ProductCategory{}, InvalidStatus
			}
			if in.AttributeOptions == nil {
				in.AttributeOptions = existing.optionsFor(in.AttributeNames)
			}
			in.Version++
			action = editCategoryAction
			if existing.Name != in.Name {
				st.renameCategory(existing, in.Name)
			}
		}
		row := ProductCategory{ID: id, CategoryInput: in}
		categories[id] = row
		st.audit(actor, action, id, s.now())
		return row.view(), nil
	})
}

func (st *state) renameCategory(previous ProductCategory, name string) {
	for key, row := range st.Catalog.Beans {
		if categoryID(row.Bean.CategoryID) != previous.ID || row.Bean.Category != previous.Name {
			continue
		}
		row.Bean.Category = name
		row.Bean.Version++
		st.Catalog.Beans[key] = row
		for _, sku := range row.Bean.SpecIDs {
			if p, ok := st.product(sku); ok {
				p.Category = name
			}
		}
	}
}

func (s *Service) DeleteCategory(actor User, id string) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	return commit(s, func(st *state) (Ack, error) {
		st.Catalog = st.catalogIndex()
		previous, ok := st.Catalog.Categories[id]
		if !ok {
			return Ack{}, NotFound
		}
		if id == coffeeCategory {
			return Ack{}, InvalidStatus
		}
		for _, row := range st.Catalog.Beans {
			if row.Bean.CategoryID == id {
				return Ack{}, InvalidStatus
			}
		}
		delete(st.Catalog.Categories, id)
		st.audit(actor, deleteCategoryAction, id, s.now())
		return Ack{ID: id, State: deletedCategoryState, Version: previous.Version + 1}, nil
	})
}
