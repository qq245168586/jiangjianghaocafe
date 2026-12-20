package commerce

import (
	"cmp"
	"slices"
	"strings"
	"time"
)

const (
	folderNameLimit        = 48
	articleTitleLimit      = 120
	knowledgeFolderLimit   = 512
	knowledgeArticleLimit  = 2048
	knowledgeContentBudget = 32 << 20
	folderWrite            = "knowledge.folder.save"
	articleWrite           = "knowledge.article.save"
	folderDelete           = "knowledge.folder.delete"
	articleDelete          = "knowledge.article.delete"
)

// The summary index is sufficient to navigate the tree. Article text and JPEGs
// are returned only on the authenticated document route.
type FolderInput struct {
	Name     string `json:"name"`
	ParentID string `json:"parentId"`
	Version  int    `json:"version"`
}
type KnowledgeFolder struct {
	ID string `json:"id"`
	FolderInput
}

type ArticleInput struct {
	Title    string `json:"title"`
	FolderID string `json:"folderId"`
	Content  string `json:"content"`
	Version  int    `json:"version"`
}
type ArticleSummary struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	FolderID  string    `json:"folderId"`
	Version   int       `json:"version"`
	UpdatedAt time.Time `json:"updatedAt"`
	UpdatedBy string    `json:"updatedBy"`
}
type KnowledgeArticle struct {
	ArticleSummary
	Content string `json:"content"`
}
type KnowledgeTree struct {
	Folders  []KnowledgeFolder `json:"folders"`
	Articles []ArticleSummary  `json:"articles"`
}
type KnowledgeRemoval struct {
	ID string `json:"id"`
}

type knowledgeState struct {
	Folders  map[string]KnowledgeFolder `json:",omitempty"`
	Articles map[string]ArticleSummary  `json:",omitempty"`
	Contents map[string]string          `json:",omitempty"`
	// Immutable plain text per document, reconstructed on restart.
	index map[string]string
}

func (s *Service) Knowledge(actor User) (KnowledgeTree, error) {
	if !actor.Role.IsSeller() {
		return KnowledgeTree{}, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	k := s.data.Knowledge
	out := KnowledgeTree{Folders: make([]KnowledgeFolder, 0, len(k.Folders)), Articles: make([]ArticleSummary, 0, len(k.Articles))}
	for _, f := range k.Folders {
		out.Folders = append(out.Folders, f)
	}
	for _, a := range k.Articles {
		out.Articles = append(out.Articles, a)
	}
	slices.SortFunc(out.Folders, func(a, b KnowledgeFolder) int {
		return cmp.Or(strings.Compare(a.Name, b.Name), strings.Compare(a.ID, b.ID))
	})
	slices.SortFunc(out.Articles, recentArticle)
	return out, nil
}

func recentArticle(a, b ArticleSummary) int {
	return cmp.Or(b.UpdatedAt.Compare(a.UpdatedAt), strings.Compare(a.ID, b.ID))
}

func (s *Service) Article(actor User, id string) (KnowledgeArticle, error) {
	if !actor.Role.IsSeller() {
		return KnowledgeArticle{}, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	k := s.data.Knowledge
	summary, ok := k.Articles[id]
	if !ok {
		return KnowledgeArticle{}, NotFound
	}
	return KnowledgeArticle{summary, k.Contents[id]}, nil
}

// An empty target means create and requires version zero. Existing resources
// always have positive versions, including in delete requests.
func knowledgeVersion(id string, expected, current int) error {
	if id == "" && expected == 0 {
		return nil
	}
	if id == "" || expected < initialVersion {
		return InvalidInput
	}
	if current == 0 {
		return NotFound
	}
	if current != expected {
		return InvalidStatus
	}
	return nil
}

func (s *Service) SaveFolder(actor User, id string, in FolderInput) (KnowledgeFolder, error) {
	if actor.Role != Admin {
		return KnowledgeFolder{}, Forbidden
	}
	in.Name = strings.TrimSpace(in.Name)
	if !textWithin(in.Name, 1, folderNameLimit) {
		return KnowledgeFolder{}, InvalidInput
	}
	return commit(s, func(st *state) (KnowledgeFolder, error) {
		k := &st.Knowledge
		if err := knowledgeVersion(id, in.Version, k.Folders[id].Version); err != nil {
			return KnowledgeFolder{}, err
		}
		// Walking the destination's parents rejects moves into any descendant.
		for cursor := in.ParentID; cursor != ""; {
			if cursor == id {
				return KnowledgeFolder{}, InvalidInput
			}
			parent, ok := k.Folders[cursor]
			if !ok {
				return KnowledgeFolder{}, NotFound
			}
			cursor = parent.ParentID
		}
		for key, f := range k.Folders {
			if key != id && f.ParentID == in.ParentID && strings.EqualFold(f.Name, in.Name) {
				return KnowledgeFolder{}, InvalidStatus
			}
		}
		if id == "" {
			if len(k.Folders) >= knowledgeFolderLimit {
				return KnowledgeFolder{}, InvalidStatus
			}
			id = newID()
		}
		if k.Folders == nil {
			k.Folders = make(map[string]KnowledgeFolder)
		}
		in.Version++
		folder := KnowledgeFolder{id, in}
		k.Folders[id] = folder
		st.audit(actor, folderWrite, id, s.now())
		return folder, nil
	})
}

func (s *Service) SaveArticle(actor User, id string, in ArticleInput) (KnowledgeArticle, error) {
	if actor.Role != Admin {
		return KnowledgeArticle{}, Forbidden
	}
	in.Title = strings.TrimSpace(in.Title)
	if !textWithin(in.Title, 1, articleTitleLimit) {
		return KnowledgeArticle{}, InvalidInput
	}
	text, valid := documentText(in.Content)
	if !valid {
		return KnowledgeArticle{}, InvalidInput
	}
	return commit(s, func(st *state) (KnowledgeArticle, error) {
		k := &st.Knowledge
		if err := knowledgeVersion(id, in.Version, k.Articles[id].Version); err != nil {
			return KnowledgeArticle{}, err
		}
		if _, ok := k.Folders[in.FolderID]; !ok && in.FolderID != "" {
			return KnowledgeArticle{}, NotFound
		}
		size := len(in.Content) - len(k.Contents[id])
		for _, body := range k.Contents {
			size += len(body)
		}
		if size > knowledgeContentBudget {
			return KnowledgeArticle{}, InvalidStatus
		}
		if id == "" {
			if len(k.Articles) >= knowledgeArticleLimit {
				return KnowledgeArticle{}, InvalidStatus
			}
			id = newID()
		}
		if k.Articles == nil {
			k.Articles = make(map[string]ArticleSummary)
			k.Contents = make(map[string]string)
			k.index = make(map[string]string)
		}
		at := s.now().UTC()
		summary := ArticleSummary{id, in.Title, in.FolderID, in.Version + 1, at, actor.Name}
		k.Articles[id], k.Contents[id], k.index[id] = summary, in.Content, text
		st.audit(actor, articleWrite, id, at)
		return KnowledgeArticle{summary, in.Content}, nil
	})
}

func (s *Service) DeleteFolder(actor User, id string, version int) (KnowledgeRemoval, error) {
	if actor.Role != Admin {
		return KnowledgeRemoval{}, Forbidden
	}
	if id == "" {
		return KnowledgeRemoval{}, InvalidInput
	}
	return commit(s, func(st *state) (KnowledgeRemoval, error) {
		k := &st.Knowledge
		if err := knowledgeVersion(id, version, k.Folders[id].Version); err != nil {
			return KnowledgeRemoval{}, err
		}
		for _, item := range k.Folders {
			if item.ParentID == id {
				return KnowledgeRemoval{}, InvalidStatus
			}
		}
		for _, item := range k.Articles {
			if item.FolderID == id {
				return KnowledgeRemoval{}, InvalidStatus
			}
		}
		delete(k.Folders, id)
		st.audit(actor, folderDelete, id, s.now())
		return KnowledgeRemoval{id}, nil
	})
}

func (s *Service) DeleteArticle(actor User, id string, version int) (KnowledgeRemoval, error) {
	if actor.Role != Admin {
		return KnowledgeRemoval{}, Forbidden
	}
	if id == "" {
		return KnowledgeRemoval{}, InvalidInput
	}
	return commit(s, func(st *state) (KnowledgeRemoval, error) {
		k := &st.Knowledge
		if err := knowledgeVersion(id, version, k.Articles[id].Version); err != nil {
			return KnowledgeRemoval{}, err
		}
		delete(k.Articles, id)
		delete(k.Contents, id)
		delete(k.index, id)
		st.audit(actor, articleDelete, id, s.now())
		return KnowledgeRemoval{id}, nil
	})
}
