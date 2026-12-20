package httpapi

import (
	"net/http"
	"net/url"
	"time"

	"yuroast.local/server/internal/commerce"
)

const (
	categoryList       = staff + "/categories"
	categoryPath       = categoryList + "/{id}"
	catalogCollection  = staff + "/catalog"
	catalogItem        = catalogCollection + "/{id}"
	catalogVisibility  = catalogItem + "/visibility"
	catalogSku         = catalogItem + "/skus/{skuId}"
	catalogSkuID       = "skuId"
	stockHistory       = staff + "/skus/{id}/movements"
	stockVersionHeader = "X-Stock-Version"
	salesReport        = staff + "/reports/sales"
	exportCollection   = staff + "/exports"
	settingsRoute      = staff + "/settings"
	quotesRoute        = mini + "/quotes"
	exportDownload     = "/mock-exports/"
	dateFrom           = "from"
	dateTo             = "to"
	salesFilter        = "salesId"
)

type catalogLink struct {
	URL       string    `json:"url"`
	ExpiresAt time.Time `json:"expiresAt"`
}

func (a *api) registerCatalog() {
	a.route(get+categoryList, sellerOnly, func(actor commerce.User, _ *http.Request) (any, error) {
		return a.service.Categories(actor)
	})
	a.route(post+categoryList, adminOnly, withBody(func(actor commerce.User, _ *http.Request, in commerce.CategoryInput) (any, error) {
		return a.service.CreateCategory(actor, in)
	}))
	a.route(put+categoryPath, adminOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.CategoryInput) (any, error) {
		return a.service.UpdateCategory(actor, r.PathValue(resourceID), in)
	}))
	a.route(remove+categoryPath, adminOnly, func(actor commerce.User, r *http.Request) (any, error) {
		return a.service.DeleteCategory(actor, r.PathValue(resourceID))
	})
	a.route(get+mini+productsPath+"/{id}", nil, func(_ commerce.User, r *http.Request) (any, error) {
		return a.service.ProductDetail(r.PathValue(resourceID))
	})
	a.route(post+quotesRoute, buyerOnly, withBody(func(actor commerce.User, _ *http.Request, in commerce.VerifyQuote) (any, error) {
		return a.service.Quote(actor, in)
	}))
	a.route(get+catalogCollection, sellerOnly, func(actor commerce.User, _ *http.Request) (any, error) {
		return a.service.Catalog(actor)
	})
	a.route(post+catalogCollection, adminOnly, withBody(func(actor commerce.User, _ *http.Request, in commerce.Bean) (any, error) {
		return a.service.CreateBean(actor, in)
	}))
	a.route(put+catalogItem, adminOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.Bean) (any, error) {
		return a.service.UpdateBean(actor, r.PathValue(resourceID), in)
	}))
	a.route(put+catalogVisibility, adminOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.Publish) (any, error) {
		return a.service.PublishBean(actor, r.PathValue(resourceID), in)
	}))
	a.route(put+catalogSku, adminOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.Spec) (any, error) {
		return a.service.EditSKU(actor, r.PathValue(resourceID), r.PathValue(catalogSkuID), in)
	}))
	a.route(post+stockHistory, adminOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.InventoryChange) (any, error) {
		return a.service.AdjustStock(actor, r.PathValue(resourceID), r.Header.Get(idempotencyHeader), in)
	}))
	a.route(get+stockHistory, adminOnly, func(actor commerce.User, r *http.Request) (any, error) {
		rows, version, err := a.service.StockLedger(actor, r.PathValue(resourceID))
		return versionedResponse{body: rows, header: stockVersionHeader, version: version}, err
	})
	a.route(get+settingsRoute, adminOnly, func(actor commerce.User, _ *http.Request) (any, error) {
		return a.service.Settings(actor)
	})
	a.route(put+settingsRoute, adminOnly, withBody(func(actor commerce.User, _ *http.Request, in commerce.Settings) (any, error) {
		return a.service.SaveSettings(actor, in)
	}))
	a.route(get+salesReport, sellerOnly, a.salesReport)
	a.route(post+exportCollection, sellerOnly, withBody(func(actor commerce.User, _ *http.Request, in commerce.ExportRequest) (any, error) {
		return a.service.Export(actor, in)
	}))
	a.route(get+exportCollection+"/{id}", sellerOnly, func(actor commerce.User, r *http.Request) (any, error) {
		token, expiry, err := a.service.ExportLink(actor, r.PathValue(resourceID))
		if err != nil {
			return nil, err
		}
		return catalogLink{URL: a.localURL(r, exportDownload+token), ExpiresAt: expiry}, nil
	})
	a.mux.HandleFunc(get+exportDownload+"{token}", a.downloadCSV)
}

func (a *api) salesReport(actor commerce.User, r *http.Request) (any, error) {
	query, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return nil, commerce.InvalidInput
	}
	for key, values := range query {
		if (key != dateFrom && key != dateTo && key != salesFilter) || len(values) != 1 || values[0] == "" {
			return nil, commerce.InvalidInput
		}
	}
	return a.service.Reports(actor, query.Get(dateFrom), query.Get(dateTo), query.Get(salesFilter))
}

func (a *api) downloadCSV(w http.ResponseWriter, r *http.Request) {
	data, err := a.service.DownloadCSV(r.PathValue("token"))
	if err != nil {
		reply(w, nil, err)
		return
	}
	defer clear(data)
	w.Header().Set(contentType, "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="export.csv"`)
	w.Header().Set("Referrer-Policy", "no-referrer")
	_, _ = w.Write(data)
}
