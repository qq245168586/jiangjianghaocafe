package httpapi

import (
	"io"
	"net/http"

	"yuroast.local/server/internal/commerce"
)

const (
	clientStores    = "/stores"
	clientAddresses = "/addresses"
	clientDetail    = customersPath + "/{id}"
	commonFiles     = version + "/common/files"
	mockStorage     = "/mock-storage/"
	mockToken       = "token"
)

func (a *api) registerClients() {
	a.route(get+mini+salesPath+"/{code}", buyerOnly, func(actor commerce.User, r *http.Request) (any, error) {
		return a.service.ResolveClientSales(actor, r.PathValue("code"))
	})
	a.route(post+mini+customersPath, buyerOnly, withBody(func(actor commerce.User, _ *http.Request, in commerce.Enroll) (any, error) {
		return a.service.EnrollClient(actor, in)
	}))
	a.route(post+mini+"/invitations/accept", buyerOnly, withBody(func(actor commerce.User, _ *http.Request, in commerce.Join) (any, error) {
		return a.service.AcceptClientInvite(actor, in)
	}))
	a.route(get+mini+clientAddresses, buyerOnly, func(actor commerce.User, _ *http.Request) (any, error) {
		return a.service.BuyerStores(actor)
	})
	a.route(post+mini+clientAddresses, buyerOnly, withBody(func(actor commerce.User, _ *http.Request, in commerce.Address) (any, error) {
		return a.service.NewClientStore(actor, "", in)
	}))
	a.route(put+mini+clientAddresses+"/{id}", buyerOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.Address) (any, error) {
		return a.service.ChangeClientStore(actor, r.PathValue(resourceID), in)
	}))
	permit := withBody(func(actor commerce.User, r *http.Request, in commerce.Permit) (any, error) {
		return a.service.SaveClientPermit(actor, r.PathValue(resourceID), in)
	})
	a.route(post+mini+clientStores+"/{id}/permits", buyerOnly, permit)
	a.route(put+staff+clientStores+"/{id}/permit", sellerOnly, permit)
	a.route(get+staff+clientDetail, sellerOnly, func(actor commerce.User, r *http.Request) (any, error) {
		return a.service.ClientDetail(actor, r.PathValue(resourceID))
	})
	a.route(http.MethodPatch+" "+staff+clientDetail, sellerOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.ContactUpdate) (any, error) {
		return a.service.EditClient(actor, r.PathValue(resourceID), in)
	}))
	a.route(post+staff+clientDetail+"/licenses", sellerOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.CredentialChange) (any, error) {
		return a.service.ReplaceClientLicense(actor, r.PathValue(resourceID), in)
	}))
	a.route(post+staff+clientDetail+clientStores, sellerOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.Address) (any, error) {
		return a.service.NewClientStore(actor, r.PathValue(resourceID), in)
	}))
	a.route(post+staff+clientDetail+"/invitations", sellerOnly, withBody(func(actor commerce.User, r *http.Request, in commerce.Invitation) (any, error) {
		out, err := a.service.ClientInvite(actor, r.PathValue(resourceID), in)
		if err == nil {
			out.URL = a.localURL(r, "/docs#invite-"+out.InviteID)
		}
		return out, err
	}))
	a.route(remove+staff+clientDetail+"/buyers/{buyerId}", sellerOnly, func(actor commerce.User, r *http.Request) (any, error) {
		return a.service.RevokeClientBuyer(actor, r.PathValue(resourceID), r.PathValue("buyerId"))
	})
	a.registerClientFiles()
}

func (a *api) registerClientFiles() {
	signed := func(role commerce.Role) bool { return role.IsSeller() || role == commerce.Buyer }
	a.route(post+commonFiles, signed, withBody(func(actor commerce.User, r *http.Request, in commerce.Upload) (any, error) {
		out, err := a.service.BeginClientUpload(actor, in)
		if err == nil {
			out.UploadURL = a.localURL(r, mockStorage+out.UploadURL)
		}
		return out, err
	}))
	a.route(get+commonFiles+"/{id}/link", signed, func(actor commerce.User, r *http.Request) (any, error) {
		out, err := a.service.ClientFileLink(actor, r.PathValue(resourceID))
		if err == nil {
			out.URL = a.localURL(r, mockStorage+out.URL)
		}
		return out, err
	})
	a.route(post+commonFiles+"/{id}/ocr", signed, func(actor commerce.User, r *http.Request) (any, error) {
		if r.ContentLength != 0 || len(r.TransferEncoding) > 0 {
			return nil, commerce.InvalidInput
		}
		return a.service.ClientOCR(actor, r.PathValue(resourceID))
	})
	// The local object store accepts one-use bearer capability URLs rather than
	// ambient credentials. Capabilities are bound to method, actor, scope and expiry.
	a.mux.HandleFunc(put+mockStorage+"{"+mockToken+"}", func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, commerce.ClientUploadMaxBytes))
		defer clear(raw)
		if err != nil {
			reply(w, nil, commerce.InvalidInput)
			return
		}
		if err = a.service.PutClientBytes(r.PathValue(mockToken), r.Header.Get(contentType), raw); err != nil {
			reply(w, nil, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	a.mux.HandleFunc(get+mockStorage+"{"+mockToken+"}", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			reply(w, nil, commerce.InvalidInput)
			return
		}
		raw, kind, err := a.service.GetClientBytes(r.PathValue(mockToken))
		if err != nil {
			reply(w, nil, err)
			return
		}
		defer clear(raw)
		w.Header().Set(contentType, kind)
		w.Header().Set("Content-Disposition", "attachment")
		w.Header().Set("Referrer-Policy", "no-referrer")
		_, _ = w.Write(raw)
	})
}
