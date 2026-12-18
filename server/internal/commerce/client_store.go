package commerce

import (
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

type Address struct {
	StoreName string `json:"storeName"`
	Contact   string `json:"contact"`
	Phone     string `json:"phone"`
	Province  string `json:"province"`
	City      string `json:"city"`
	District  string `json:"district"`
	Detail    string `json:"detail"`
	IsDefault bool   `json:"isDefault"`
}
type Store struct {
	ID      string  `json:"id"`
	Address Address `json:"address"`
	Version int     `json:"version"`
}
type clientStore struct {
	CustomerID   string
	Store        Store
	ReviewPermit bool
}
type Permit struct {
	Kind       string `json:"kind"`
	Number     string `json:"number"`
	FileRef    string `json:"fileRef"`
	ValidUntil string `json:"validUntil,omitempty"`
	Version    int    `json:"version,omitempty"`
}

const (
	missingRegion    = "-"
	firstStorePrefix = "store-"
	maxRegion        = 60
	clientFiling     = "FILING"
)

// Registration v1 provides only a display string. Split known fixture
// regions only, retaining unfamiliar addresses intact for manual editing.
func initialAddress(c Customer) Address {
	a := Address{StoreName: c.Name, Contact: c.Contact, Phone: c.Phone, Province: missingRegion, City: missingRegion, District: missingRegion, Detail: c.Address, IsDefault: true}
	for _, region := range clientFixtures.Regions {
		prefix := region.Province + region.City + region.District
		if detail, ok := strings.CutPrefix(c.Address, prefix); ok && utf8.RuneCountInString(detail) >= minAddress {
			a.Province, a.City, a.District, a.Detail = region.Province, region.City, region.District, detail
			break
		}
	}
	return a
}

func (a Address) full() string {
	if a.Province == missingRegion && a.City == missingRegion && a.District == missingRegion {
		return a.Detail
	}
	return a.Province + a.City + a.District + a.Detail
}

func (a Address) normalized() (Address, error) {
	for _, p := range []*string{&a.StoreName, &a.Contact, &a.Phone, &a.Province, &a.City, &a.District, &a.Detail} {
		*p = strings.TrimSpace(*p)
	}
	if !textWithin(a.StoreName, 1, maxName) || !textWithin(a.Contact, minContact, maxPerson) || !phoneFormat.MatchString(a.Phone) || !textWithin(a.Province, 1, maxRegion) || !textWithin(a.City, 1, maxRegion) || !textWithin(a.District, 1, maxRegion) || !textWithin(a.Detail, minAddress, maxAddress) {
		return Address{}, InvalidInput
	}
	return a, nil
}

func firstClientStore(c Customer) Store {
	return Store{ID: firstStorePrefix + c.ID, Address: initialAddress(c), Version: initialVersion}
}
func (st *state) materializeStores(c Customer) {
	base := firstClientStore(c)
	if _, exists := st.Clients.Stores[base.ID]; !exists {
		clientMap(&st.Clients.Stores)[base.ID] = clientStore{CustomerID: c.ID, Store: base}
	}
}

// storeFor is read-only even for a client without persisted Store rows.
func (st *state) storeFor(customerID, storeID string) (Store, bool) {
	c, ok := st.Customers[customerID]
	if !ok {
		return Store{}, false
	}
	if storeID != "" {
		if row, found := st.Clients.Stores[storeID]; found {
			if row.CustomerID != customerID {
				return Store{}, false
			}
			return row.Store, true
		}
	} else {
		for _, row := range st.Clients.Stores {
			if row.CustomerID == customerID && row.Store.Address.IsDefault {
				return row.Store, true
			}
		}
	}
	if storeID == "" || storeID == firstStorePrefix+customerID {
		return firstClientStore(c), true
	}
	return Store{}, false
}

func (s *Service) BuyerStores(actor User) ([]Store, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	c, ok := s.data.Customers[s.data.Bindings[actor.ID]]
	if actor.Role != Buyer || !ok {
		return nil, Forbidden
	}
	result := make([]Store, 0)
	for _, row := range s.data.Clients.Stores {
		if row.CustomerID == c.ID {
			result = append(result, row.Store)
		}
	}
	if len(result) == 0 {
		return []Store{firstClientStore(c)}, nil
	}
	slices.SortFunc(result, func(a, b Store) int {
		if a.Address.IsDefault != b.Address.IsDefault {
			if a.Address.IsDefault {
				return -1
			}
			return 1
		}
		return strings.Compare(a.ID, b.ID)
	})
	return result, nil
}

func (st *state) applyClientAddress(c Customer, row clientStore) {
	store := row.Store
	if store.Address.IsDefault {
		for id, other := range st.Clients.Stores {
			if other.CustomerID == c.ID && id != store.ID && other.Store.Address.IsDefault {
				other.Store.Address.IsDefault = false
				other.Store.Version++
				st.Clients.Stores[id] = other
			}
		}
		c.Phone, c.Contact, c.Address = store.Address.Phone, store.Address.Contact, store.Address.full()
		c.Version++
		st.Customers[c.ID] = c
	}
	st.Clients.Stores[store.ID] = row
}

func (s *Service) NewClientStore(actor User, customerID string, in Address) (Store, error) {
	return commit(s, func(st *state) (Store, error) {
		var c Customer
		var err error
		if actor.Role == Buyer {
			if customerID != "" {
				return Store{}, Forbidden
			}
			c = st.Customers[st.Bindings[actor.ID]]
			if c.ID == "" {
				return Store{}, Forbidden
			}
		} else {
			c, err = st.staffClient(actor, customerID)
			if err != nil {
				return Store{}, err
			}
		}
		a, err := in.normalized()
		if err != nil {
			return Store{}, err
		}
		st.materializeStores(c)
		store := Store{ID: newID(), Address: a, Version: initialVersion}
		st.applyClientAddress(c, clientStore{CustomerID: c.ID, Store: store})
		st.audit(actor, "newStore", store.ID, s.now())
		if actor.Role.IsStaff() {
			view := Customer{Phone: a.Phone, Contact: a.Contact}.StaffView()
			store.Address.Phone, store.Address.Contact, store.Address.Detail = view.Phone, view.Contact, redacted
		}
		return store, nil
	})
}

func (s *Service) ChangeClientStore(actor User, id string, in Address) (Store, error) {
	if actor.Role != Buyer {
		return Store{}, Forbidden
	}
	return commit(s, func(st *state) (Store, error) {
		c, ok := st.Customers[st.Bindings[actor.ID]]
		if !ok {
			return Store{}, Forbidden
		}
		st.materializeStores(c)
		row, ok := st.Clients.Stores[id]
		if !ok || row.CustomerID != c.ID {
			return Store{}, NotFound
		}
		a, err := in.normalized()
		if err != nil {
			return Store{}, err
		}
		// A different store can become default by selecting it, never by
		// clearing the only default and leaving v1 checkout without a destination.
		a.IsDefault = a.IsDefault || row.Store.Address.IsDefault
		row.Store.Address = a
		row.Store.Version++
		st.applyClientAddress(c, row)
		st.audit(actor, "editAddress", id, s.now())
		return row.Store, nil
	})
}

func (s *Service) SaveClientPermit(actor User, id string, in Permit) (Ack, error) {
	return commit(s, func(st *state) (Ack, error) {
		if cid, ok := strings.CutPrefix(id, firstStorePrefix); ok {
			if c, ok := st.Customers[cid]; ok {
				st.materializeStores(c)
			}
		}
		row, ok := st.Clients.Stores[id]
		if !ok {
			return Ack{}, NotFound
		}
		if actor.Role == Buyer {
			if st.Bindings[actor.ID] != row.CustomerID {
				return Ack{}, NotFound
			}
		} else if _, err := st.staffClient(actor, row.CustomerID); err != nil {
			return Ack{}, err
		}
		in.Number = strings.TrimSpace(in.Number)
		if (in.Kind != clientLicense && in.Kind != clientFiling) || !textWithin(in.Number, 1, maxReference) || !st.fileOK(actor, in.FileRef, clientPermit) || in.Version < 0 {
			return Ack{}, InvalidInput
		}
		if in.ValidUntil != "" {
			if _, err := time.Parse(time.DateOnly, in.ValidUntil); err != nil {
				return Ack{}, InvalidInput
			}
		}
		permits := clientMap(&st.Clients.Permits)
		current := len(permits[id])
		if (current != 0 && current != in.Version) || (current == 0 && in.Version > initialVersion) {
			return Ack{}, CustomerChanged
		}
		in.Version = current + 1
		permits[id] = append(permits[id], in)
		st.attachClientFile(row.CustomerID, in.FileRef)
		row.ReviewPermit = false
		st.Clients.Stores[id] = row
		st.audit(actor, "savePermit", id, s.now())
		return Ack{ID: id, State: clientUpdated, Version: in.Version}, nil
	})
}
