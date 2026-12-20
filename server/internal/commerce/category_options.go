package commerce

import (
	"slices"
	"strings"
)

const (
	maxAttributeChoices = 10
	maxChoiceLength     = 32
	choiceSeparator     = '、'
)

// Options are suggestions for the editor. Existing product attributes remain
// free text and never depend on a category's future template.
type CategoryAttributeOptions struct {
	Name     string   `json:"name"`
	Values   []string `json:"values"`
	Multiple bool     `json:"multiple,omitempty"`
}

func attributeName(names []string, name string) string {
	name = strings.TrimSpace(name)
	for _, existing := range names {
		if strings.EqualFold(existing, name) {
			return existing
		}
	}
	return ""
}

func cleanAttributeOptions(names []string, groups []CategoryAttributeOptions) ([]CategoryAttributeOptions, bool) {
	if len(groups) > len(names) {
		return nil, false
	}
	out := make([]CategoryAttributeOptions, 0, len(groups))
	seen := make(map[string]bool, len(groups))
	for _, group := range groups {
		group.Name = attributeName(names, group.Name)
		if group.Name == "" || seen[group.Name] {
			return nil, false
		}
		seen[group.Name] = true
		values, ok := cleanBoundedLabels(group.Values, maxAttributeChoices, maxChoiceLength)
		if !ok || group.Multiple && slices.ContainsFunc(values, func(value string) bool {
			return strings.ContainsRune(value, choiceSeparator)
		}) {
			return nil, false
		}
		group.Values = values
		out = append(out, group)
	}
	return out, true
}

// Project only groups with surviving names, including when an older client
// edits a category. A read never mutates the snapshot or the shared defaults.
func (c ProductCategory) optionsFor(names []string) *[]CategoryAttributeOptions {
	groups := c.AttributeOptions
	if groups == nil && c.ID == coffeeCategory {
		groups = defaultCategory.AttributeOptions
	}
	out := make([]CategoryAttributeOptions, 0, len(names))
	if groups != nil {
		for _, group := range *groups {
			if group.Name = attributeName(names, group.Name); group.Name != "" {
				group.Values = slices.Clone(group.Values)
				out = append(out, group)
			}
		}
	}
	return &out
}
