package httpapi

import (
	"net/http"

	"yuroast.local/server/internal/commerce"
)

const (
	version        = "/api/v1"
	staff          = version + "/staff"
	mini           = version + "/mini"
	sessionsPath   = "/sessions"
	ordersPath     = "/orders"
	orderPath      = ordersPath + "/{id}"
	customersPath  = "/customers"
	healthPath     = "/healthz"
	healthOK       = "ok"
	remove         = http.MethodDelete + " "
	logoutPath     = version + "/common/sessions/current"
	get            = http.MethodGet + " "
	post           = http.MethodPost + " "
	put            = http.MethodPut + " "
	resourceID     = "id"
	productsPath   = "/products"
	customerPath   = "/customer"
	salesPath      = "/sales"
	assignmentPath = customersPath + "/{id}" + salesPath
	shipmentPath   = orderPath + "/shipment"
	messagesPath   = "/messages"
	fallbackPath   = "/"
)

type audience func(commerce.Role) bool

func staffOnly(role commerce.Role) bool    { return role.IsStaff() }
func sellerOnly(role commerce.Role) bool   { return role.IsSeller() }
func shippingOnly(role commerce.Role) bool { return role.CanShip() }
func buyerOnly(role commerce.Role) bool    { return role == commerce.Buyer }
func adminOnly(role commerce.Role) bool    { return role == commerce.Admin }

type api struct {
	mux         *http.ServeMux
	service     *commerce.Service
	auth        *sessions
	credentials *credentialGate
	sameOrigin  bool
}

type action func(commerce.User, *http.Request) (any, error)

func (a *api) route(pattern string, check audience, fn action) {
	a.mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		var actor commerce.User
		if check != nil {
			user, err := a.auth.authenticate(r, check)
			if err != nil {
				reply(w, nil, err)
				return
			}
			actor = user
		}
		result, err := fn(actor, r)
		reply(w, result, err)
	})
}

func withBody[T any](fn func(commerce.User, *http.Request, T) (any, error)) action {
	return func(actor commerce.User, r *http.Request) (any, error) {
		body, err := read[T](r)
		if err != nil {
			return nil, err
		}
		return fn(actor, r, body)
	}
}

// New enables developer-only test identities and optionally signed test callbacks.
func New(service *commerce.Service, c Credentials) (http.Handler, error) {
	a, err := newAPI(service, c)
	if err != nil {
		return nil, err
	}
	a.auth.enableDevelopmentGuest(c)
	if err := a.registerPaymentCallbacks(); err != nil {
		return nil, err
	}
	return localOnly(a.mux, ""), nil
}

func newAPI(service *commerce.Service, c Credentials) (*api, error) {
	auth, err := newSessions(c)
	if err != nil {
		return nil, err
	}
	gate, err := newCredentialGate()
	if err != nil {
		return nil, err
	}
	a := &api{mux: http.NewServeMux(), service: service, auth: auth, credentials: gate}
	a.route(get+healthPath, nil, func(_ commerce.User, _ *http.Request) (any, error) {
		return struct {
			Status string `json:"status"`
		}{healthOK}, nil
	})
	a.route(get+loginChallengePath, nil, gate.issue)
	a.route(post+staff+sessionsPath, nil, withCredential(gate, loginPurpose, func(r *http.Request, b staffLogin) (any, error) {
		return a.login(r, b.Account, b.Password, staffOnly)
	}))
	a.route(post+mini+sessionsPath, nil, withBody(func(_ commerce.User, r *http.Request, b miniLogin) (any, error) {
		return a.login(r, a.auth.buyerID(b.Code), b.Code, buyerOnly)
	}))
	a.route(remove+logoutPath, nil, func(_ commerce.User, r *http.Request) (any, error) {
		return a.auth.revoke(r)
	})
	if err := auth.restore(service); err != nil {
		return nil, err
	}
	a.route(post+refreshPath, nil, auth.refresh)
	a.registerTeam()
	a.registerCatalog()
	a.registerKnowledge()
	a.registerClients()
	a.registerFulfillment()
	a.registerMini()
	a.registerStaff()
	a.mux.HandleFunc(fallbackPath, func(w http.ResponseWriter, _ *http.Request) { reply(w, nil, commerce.NotFound) })
	return a, nil
}

func (a *api) registerMini() {
	a.route(get+mini+productsPath, nil, func(_ commerce.User, _ *http.Request) (any, error) {
		return a.service.Products(), nil
	})
	a.route(get+mini+customerPath, buyerOnly, func(actor commerce.User, _ *http.Request) (any, error) {
		return a.service.Customer(actor)
	})
	a.registerOrderReads(mini, buyerOnly)
	a.route(post+mini+ordersPath, buyerOnly, withBody(func(actor commerce.User, r *http.Request, b commerce.OrderRequest) (any, error) {
		return a.service.Submit(actor, r.Header.Get(idempotencyHeader), b)
	}))
}

func (a *api) registerOrderReads(prefix string, allow audience) {
	a.route(get+prefix+ordersPath, allow, func(actor commerce.User, _ *http.Request) (any, error) {
		return a.service.Orders(actor), nil
	})
	a.route(get+prefix+orderPath, allow, func(actor commerce.User, r *http.Request) (any, error) {
		return a.service.Order(actor, r.PathValue(resourceID))
	})
}

func (a *api) registerStaff() {
	a.registerOrderReads(staff, staffOnly)
	a.route(get+staff+salesPath, sellerOnly, func(actor commerce.User, _ *http.Request) (any, error) {
		return a.service.Salespeople(actor)
	})
	a.route(get+staff+customersPath, sellerOnly, func(actor commerce.User, _ *http.Request) (any, error) {
		return a.service.Customers(actor)
	})
	a.route(post+staff+customersPath, sellerOnly, withBody(func(actor commerce.User, _ *http.Request, b commerce.Registration) (any, error) {
		c, err := a.service.Register(actor, b)
		return c.StaffView(), err
	}))
	a.route(put+staff+assignmentPath, adminOnly, withBody(func(actor commerce.User, r *http.Request, b commerce.Transfer) (any, error) {
		c, err := a.service.Transfer(actor, r.PathValue(resourceID), b)
		return c.StaffView(), err
	}))
	a.route(post+staff+shipmentPath, shippingOnly, withBody(func(actor commerce.User, r *http.Request, b commerce.Shipment) (any, error) {
		return a.service.Ship(actor, r.PathValue(resourceID), b)
	}))
	a.route(get+staff+messagesPath, sellerOnly, func(actor commerce.User, _ *http.Request) (any, error) {
		return a.service.Messages(actor)
	})
}
