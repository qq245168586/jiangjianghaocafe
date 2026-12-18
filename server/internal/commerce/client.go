package commerce

import (
	"strings"
	"time"
)

// ClientState is part of the same encrypted snapshot and transaction as
// Customers. Nil maps also support older snapshots with no client extensions.
type ClientState struct {
	Revocations     map[string]int
	Stores          map[string]clientStore
	Permits         map[string][]Permit
	Credentials     map[string][]licenseChange
	ProtectedOrders map[string]bool
	Invites         map[string]clientInvite
	Files           map[string]clientFile
	Access          map[string]fileAccess
}

type licenseChange struct {
	Previous, Current Registration
	Reason, Actor     string
	ChangedAt         time.Time
}

type clientInvite struct {
	CustomerID, SalesID, Mobile string
	Version                     int
	ExpiresAt                   time.Time
}

type SalesInfo struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type Invitation struct {
	Mobile  string `json:"mobile"`
	Version int    `json:"version"`
}
type InviteLink struct {
	InviteID  string    `json:"inviteId"`
	URL       string    `json:"url"`
	ExpiresAt time.Time `json:"expiresAt"`
}
type Join struct {
	InviteID string `json:"inviteId"`
	Proof    string `json:"proof"`
}
type Enroll struct {
	SalesCode string       `json:"salesCode"`
	Proof     string       `json:"proof"`
	Profile   BuyerProfile `json:"profile"`
}

// A buyer must never be allowed to specify a registration's salesId.
type BuyerProfile struct {
	Type         Subject `json:"type"`
	Name         string  `json:"name"`
	OperatorName string  `json:"operatorName,omitempty"`
	CreditCode   string  `json:"creditCode"`
	LicenseRef   string  `json:"licenseRef"`
	Contact      string  `json:"contact"`
	Phone        string  `json:"phone"`
	Address      string  `json:"address"`
}
type ContactUpdate struct {
	Version int    `json:"version"`
	Name    string `json:"name"`
	Contact string `json:"contact"`
	Phone   string `json:"phone"`
	Address string `json:"address"`
}
type CredentialChange struct {
	Version      int     `json:"version"`
	Name         string  `json:"name"`
	Type         Subject `json:"type"`
	OperatorName string  `json:"operatorName,omitempty"`
	LicenseRef   string  `json:"licenseRef"`
	Reason       string  `json:"reason"`
}

const (
	clientInviteLifetime = 24 * time.Hour
	maxClientReason      = 300
	clientRevoked        = "REVOKED"
	clientUpdated        = "UPDATED"
)

func clientMap[T any](m *map[string]T) map[string]T {
	if *m == nil {
		*m = make(map[string]T)
	}
	return *m
}

func (st *state) staffClient(actor User, id string) (Customer, error) {
	if !actor.Role.IsSeller() {
		return Customer{}, Forbidden
	}
	c, ok := st.Customers[id]
	if !ok || (actor.Role == Sales && c.SalesID != actor.ID) {
		return Customer{}, NotFound
	}
	return c, nil
}

func (s *Service) ClientDetail(actor User, id string) (Customer, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	c, err := s.data.staffClient(actor, id)
	if err != nil {
		return Customer{}, err
	}
	return c.StaffView(), nil
}

func (st *state) resolveClientSales(code string) (SalesInfo, error) {
	code = strings.TrimSpace(code)
	if uid, ok := clientFixtures.SalesCodes[strings.ToUpper(code)]; ok {
		code = uid
	}
	u, ok := st.activeUser(code)
	if !ok || !u.Role.IsSeller() {
		return SalesInfo{}, NotFound
	}
	return SalesInfo{ID: u.ID, Name: u.Name}, nil
}

func (s *Service) ResolveClientSales(actor User, code string) (SalesInfo, error) {
	if actor.Role != Buyer {
		return SalesInfo{}, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.data.resolveClientSales(code)
}

func (s *Service) EnrollClient(actor User, in Enroll) (Customer, error) {
	if actor.Role != Buyer {
		return Customer{}, Forbidden
	}
	return commit(s, func(st *state) (Customer, error) {
		if st.Bindings[actor.ID] != "" {
			return Customer{}, InvalidStatus
		}
		seller, err := st.resolveClientSales(in.SalesCode)
		if err != nil {
			return Customer{}, err
		}
		p := in.Profile
		p.Phone = strings.TrimSpace(p.Phone)
		if !st.fileOK(actor, p.LicenseRef, clientLicense) {
			return Customer{}, InvalidInput
		}
		if !st.useProof(in.Proof, Bind, p.Phone, "", s.now()) {
			return Customer{}, Forbidden
		}
		c, err := s.register(st, newID(), Registration{Type: p.Type, Name: p.Name, OperatorName: p.OperatorName, CreditCode: p.CreditCode, LicenseRef: p.LicenseRef, Contact: p.Contact, Phone: p.Phone, Address: p.Address, SalesID: seller.ID})
		if err != nil {
			return Customer{}, err
		}
		st.attachClientFile(c.ID, p.LicenseRef)
		st.Bindings[actor.ID] = c.ID
		st.audit(actor, "enroll", c.ID, s.now())
		return c, nil
	})
}

func (s *Service) ClientInvite(actor User, id string, in Invitation) (InviteLink, error) {
	return commit(s, func(st *state) (InviteLink, error) {
		c, err := st.staffClient(actor, id)
		if err != nil {
			return InviteLink{}, err
		}
		if in.Version < initialVersion || !phoneFormat.MatchString(in.Mobile) || len(in.Mobile) != 11 || !strings.HasPrefix(in.Mobile, "1") {
			return InviteLink{}, InvalidInput
		}
		if c.Version != in.Version {
			return InviteLink{}, CustomerChanged
		}
		if _, ok := st.activeUser(c.SalesID); !ok {
			return InviteLink{}, InvalidStatus
		}
		now := s.now()
		for key, req := range st.Clients.Invites {
			if !now.Before(req.ExpiresAt) || (req.CustomerID == id && req.Mobile == in.Mobile) {
				delete(st.Clients.Invites, key)
			}
		}
		token := newID()
		req := clientInvite{CustomerID: id, SalesID: c.SalesID, Mobile: in.Mobile, Version: in.Version, ExpiresAt: now.Add(clientInviteLifetime)}
		clientMap(&st.Clients.Invites)[token] = req
		st.audit(actor, "invite", id, now)
		return InviteLink{InviteID: token, ExpiresAt: req.ExpiresAt}, nil
	})
}

func (s *Service) AcceptClientInvite(actor User, in Join) (Customer, error) {
	if actor.Role != Buyer {
		return Customer{}, Forbidden
	}
	return commit(s, func(st *state) (Customer, error) {
		if st.Bindings[actor.ID] != "" {
			return Customer{}, InvalidStatus
		}
		now := s.now()
		invitation, ok := st.Clients.Invites[in.InviteID]
		if !ok || !now.Before(invitation.ExpiresAt) {
			return Customer{}, NotFound
		}
		c, ok := st.Customers[invitation.CustomerID]
		if !ok || c.Version != invitation.Version || c.SalesID != invitation.SalesID {
			return Customer{}, CustomerChanged
		}
		if _, ok := st.activeUser(c.SalesID); !ok {
			return Customer{}, InvalidStatus
		}
		if !st.useProof(in.Proof, Bind, invitation.Mobile, "", now) {
			return Customer{}, Forbidden
		}
		delete(st.Clients.Invites, in.InviteID)
		st.Bindings[actor.ID] = c.ID
		st.audit(actor, "acceptInvite", c.ID, now)
		return c, nil
	})
}

func (st *state) cutBuyer(id string) {
	delete(st.Bindings, id)
	clientMap(&st.Clients.Revocations)[id]++
}

func (s *Service) RevokeClientBuyer(actor User, id, buyerID string) (Ack, error) {
	return commit(s, func(st *state) (Ack, error) {
		c, err := st.staffClient(actor, id)
		if err != nil {
			return Ack{}, err
		}
		if st.Bindings[buyerID] != id {
			return Ack{}, NotFound
		}
		st.cutBuyer(buyerID)
		c.Version++ // Invalidates all outstanding invitations atomically.
		st.Customers[id] = c
		st.audit(actor, "revokeBuyer", id, s.now())
		return Ack{ID: buyerID, State: clientRevoked, Version: c.Version}, nil
	})
}

func (s *Service) EditClient(actor User, id string, in ContactUpdate) (Customer, error) {
	return commit(s, func(st *state) (Customer, error) {
		c, err := st.staffClient(actor, id)
		if err != nil {
			return Customer{}, err
		}
		name, contact, phone, address := strings.TrimSpace(in.Name), strings.TrimSpace(in.Contact), strings.TrimSpace(in.Phone), strings.TrimSpace(in.Address)
		if in.Version < initialVersion || !textWithin(name, 1, maxName) || !textWithin(contact, minContact, maxPerson) || !phoneFormat.MatchString(phone) || !textWithin(address, minAddress, maxAddress) {
			return Customer{}, InvalidInput
		}
		if c.Version != in.Version {
			return Customer{}, CustomerChanged
		}
		st.materializeStores(c)
		c.Name, c.Contact, c.Phone, c.Address = name, contact, phone, address
		c.Version++
		st.Customers[id] = c
		// Preserve the selected store id and existing structured data where possible.
		for key, row := range st.Clients.Stores {
			if row.CustomerID != id || !row.Store.Address.IsDefault {
				continue
			}
			a := row.Store.Address
			if a.full() != address {
				a = initialAddress(c)
				a.StoreName = row.Store.Address.StoreName
			}
			a.Contact, a.Phone = contact, phone
			row.Store.Address = a
			row.Store.Version++
			st.Clients.Stores[key] = row
		}
		st.audit(actor, "editCustomer", id, s.now())
		return c.StaffView(), nil
	})
}

func (st *state) beforeClientCutover(o Order) bool { return st.Clients.ProtectedOrders[o.ID] }

func (st *state) revokePreviousPrincipal(id string) {
	for uid, cid := range st.Bindings {
		if cid == id {
			st.cutBuyer(uid)
		}
	}
	for oid, record := range st.Orders {
		if record.Order.CustomerID == id {
			clientMap(&st.Clients.ProtectedOrders)[oid] = true
		}
	}
	for ref, file := range st.Clients.Files {
		if file.CustomerID == id {
			file.Historical = true
			st.Clients.Files[ref] = file
		}
	}
	for sid, row := range st.Clients.Stores {
		if row.CustomerID == id {
			row.ReviewPermit = true
			st.Clients.Stores[sid] = row
		}
	}
}

func (s *Service) ReplaceClientLicense(actor User, id string, in CredentialChange) (Ack, error) {
	return commit(s, func(st *state) (Ack, error) {
		c, err := st.staffClient(actor, id)
		if err != nil {
			return Ack{}, err
		}
		name, operatorName, reason := strings.TrimSpace(in.Name), strings.TrimSpace(in.OperatorName), strings.TrimSpace(in.Reason)
		if in.Version < initialVersion || !textWithin(name, 1, maxName) || !textWithin(reason, 1, maxClientReason) || (in.Type != SoleTrader && in.Type != Company) || ((in.Type == SoleTrader || operatorName != "") && !textWithin(operatorName, 1, maxPerson)) || !st.fileOK(actor, in.LicenseRef, clientLicense) {
			return Ack{}, InvalidInput
		}
		if c.Version != in.Version {
			return Ack{}, CustomerChanged
		}
		for code, reg := range st.Registrations {
			if reg.CustomerID != id {
				continue
			}
			previous := reg.Original
			next := previous
			next.Name, next.Type, next.OperatorName, next.LicenseRef = name, in.Type, operatorName, in.LicenseRef
			next.SalesID, next.Phone, next.Contact, next.Address = c.SalesID, c.Phone, c.Contact, c.Address
			if next.Type != previous.Type || next.OperatorName != previous.OperatorName {
				st.revokePreviousPrincipal(id)
			}
			changes := clientMap(&st.Clients.Credentials)
			changes[id] = append(changes[id], licenseChange{Previous: previous, Current: next, Reason: reason, Actor: actor.ID, ChangedAt: s.now()})
			reg.Original = next
			st.Registrations[code] = reg // Credit code and customer ID never change.
			st.attachClientFile(id, in.LicenseRef)
			c.Name = name
			c.Version++
			st.Customers[id] = c
			st.audit(actor, "replaceLicense", id, s.now())
			return Ack{ID: id, State: clientUpdated, Version: c.Version}, nil
		}
		return Ack{}, InternalError
	})
}
