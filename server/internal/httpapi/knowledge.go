package httpapi

import (
	"net/http"
	"yuroast.local/server/internal/commerce"
)

const (
	knowledgeRoot     = staff + "/knowledge"
	knowledgeSearch   = knowledgeRoot + "/search"
	folderCollection  = knowledgeRoot + "/folders"
	folderItem        = folderCollection + "/{id}"
	articleCollection = knowledgeRoot + "/articles"
	articleItem       = articleCollection + "/{id}"
	deletionAction    = "/delete"
	// Only authenticated article writes permit large, escaped JSON documents.
	maxArticleBody = 6 << 20
)

type knowledgeQuery struct {
	Query string `json:"query"`
}
type knowledgeDelete struct {
	Version int `json:"version"`
}

func (a *api) registerKnowledge() {
	a.route(get+knowledgeRoot, sellerOnly, func(actor commerce.User, _ *http.Request) (any, error) { return a.service.Knowledge(actor) })
	a.route(get+articleItem, sellerOnly, func(actor commerce.User, r *http.Request) (any, error) {
		return a.service.Article(actor, r.PathValue(resourceID))
	})
	a.route(post+knowledgeSearch, sellerOnly, withBody(func(actor commerce.User, _ *http.Request, q knowledgeQuery) (any, error) {
		return a.service.SearchKnowledge(actor, q.Query)
	}))
	folder := withBody(func(actor commerce.User, r *http.Request, in commerce.FolderInput) (any, error) {
		return a.service.SaveFolder(actor, r.PathValue(resourceID), in)
	})
	article := func(actor commerce.User, r *http.Request) (any, error) {
		in, err := readLimited[commerce.ArticleInput](r, maxArticleBody)
		if err != nil {
			return nil, err
		}
		return a.service.SaveArticle(actor, r.PathValue(resourceID), in)
	}
	a.route(post+folderCollection, adminOnly, folder)
	a.route(put+folderItem, adminOnly, folder)
	a.route(post+articleCollection, adminOnly, article)
	a.route(put+articleItem, adminOnly, article)
	a.route(post+folderItem+deletionAction, adminOnly, withBody(func(actor commerce.User, r *http.Request, in knowledgeDelete) (any, error) {
		return a.service.DeleteFolder(actor, r.PathValue(resourceID), in.Version)
	}))
	a.route(post+articleItem+deletionAction, adminOnly, withBody(func(actor commerce.User, r *http.Request, in knowledgeDelete) (any, error) {
		return a.service.DeleteArticle(actor, r.PathValue(resourceID), in.Version)
	}))
}
