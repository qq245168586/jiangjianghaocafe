package commerce

import (
	"cmp"
	"slices"
	"strings"
	"unicode/utf8"
)

const (
	knowledgeQueryLimit = 80
	excerptLimit        = 180
	titleWeight         = 4
)

type KnowledgeHit struct {
	ArticleSummary
	Snippet   string `json:"snippet"`
	relevance int
}
type KnowledgeResults struct {
	Hits []KnowledgeHit `json:"hits"`
}

func (s *Service) SearchKnowledge(actor User, query string) (KnowledgeResults, error) {
	if !actor.Role.IsSeller() {
		return KnowledgeResults{}, Forbidden
	}
	if utf8.RuneCountInString(query) > knowledgeQueryLimit {
		return KnowledgeResults{}, InvalidInput
	}
	result := KnowledgeResults{Hits: []KnowledgeHit{}}
	terms := strings.Fields(strings.ToLower(query))
	if len(terms) == 0 {
		return result, nil
	}
	slices.Sort(terms)
	terms = slices.Compact(terms)
	// Published states are immutable. A concurrent commit publishes new maps,
	// so searching a consistent snapshot need not block checkout or shipping.
	s.mu.RLock()
	k := s.data.Knowledge
	s.mu.RUnlock()
	for id, summary := range k.Articles {
		if hit, ok := findTerms(summary, k.index[id], terms); ok {
			result.Hits = append(result.Hits, hit)
		}
	}
	slices.SortFunc(result.Hits, func(a, b KnowledgeHit) int {
		return cmp.Or(cmp.Compare(b.relevance, a.relevance), recentArticle(a.ArticleSummary, b.ArticleSummary))
	})
	return result, nil
}

// Every term must appear somewhere in this article. Prefer matches in titles,
// then the line or table row containing the most distinct query terms.
func findTerms(summary ArticleSummary, text string, terms []string) (KnowledgeHit, bool) {
	title := strings.ToLower(summary.Title)
	matches := make([]bool, len(terms))
	score := 0
	for i, term := range terms {
		if strings.Contains(title, term) {
			matches[i] = true
			score += titleWeight
		}
	}
	var best string
	bestCount, position := 0, 0
	for line := range strings.Lines(text) {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if best == "" {
			best = line
		}
		lowered := strings.ToLower(line)
		count, offset := 0, len(lowered)
		for i, term := range terms {
			if start := strings.Index(lowered, term); start >= 0 {
				matches[i] = true
				count++
				offset = min(offset, start)
			}
		}
		if count > bestCount {
			best, bestCount, position = line, count, utf8.RuneCountInString(lowered[:offset])
			if count == len(terms) {
				break
			}
		}
	}
	if slices.Contains(matches, false) {
		return KnowledgeHit{}, false
	}
	return KnowledgeHit{summary, knowledgeExcerpt(best, position), score + bestCount}, true
}

func knowledgeExcerpt(text string, position int) string {
	if utf8.RuneCountInString(text) <= excerptLimit {
		return text
	}
	start := max(0, position-(excerptLimit-knowledgeQueryLimit)/2)
	end := start + excerptLimit
	var out strings.Builder
	if start > 0 {
		out.WriteRune('…')
	}
	i := 0
	for _, r := range text {
		if i == end {
			out.WriteRune('…')
			break
		}
		if i >= start {
			out.WriteRune(r)
		}
		i++
	}
	return out.String()
}
