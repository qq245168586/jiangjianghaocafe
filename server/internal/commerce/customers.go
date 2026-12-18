package commerce

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxName        = 120
	maxPerson      = 40
	minContact     = 2
	phonePrefix    = 3
	phoneSuffix    = 4
	maxReference   = 128
	minAddress     = 5
	maxAddress     = 120
	initialVersion = 1
	redacted       = "****"
)

var phoneFormat = regexp.MustCompile(`^(1[3-9][0-9]{9}|0[0-9]{2,3}-?[0-9]{7,8})$`)

func textWithin(v string, min, max int) bool {
	n := utf8.RuneCountInString(v)
	return min <= n && n <= max && strings.IndexFunc(v, unicode.IsControl) < 0
}

func (s *Service) Salespeople(actor User) ([]User, error) {
	if !actor.Role.IsSeller() {
		return nil, Forbidden
	}
	if actor.Role == Sales {
		return []User{actor}, nil
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]User, 0)
	for _, u := range s.data.Users {
		if _, ok := s.data.activeUser(u.ID); ok && u.Role.IsSeller() {
			result = append(result, u)
		}
	}
	slices.SortFunc(result, func(a, b User) int { return strings.Compare(a.ID, b.ID) })
	return result, nil
}

// StaffView consistently limits list and mutation responses. It never mutates
// the buyer's delivery information stored with the order.
func (c Customer) StaffView() Customer {
	if len(c.Phone) >= phonePrefix+phoneSuffix {
		c.Phone = c.Phone[:phonePrefix] + redacted + c.Phone[len(c.Phone)-phoneSuffix:]
	} else {
		c.Phone = redacted
	}
	if first, _ := utf8.DecodeRuneInString(c.Contact); first != utf8.RuneError {
		c.Contact = string(first) + redacted
	} else {
		c.Contact = redacted
	}
	c.Address = redacted
	return c
}

func (s *Service) Customers(actor User) ([]Customer, error) {
	if !actor.Role.IsSeller() {
		return nil, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]Customer, 0)
	for _, c := range s.data.Customers {
		if actor.Role == Admin || c.SalesID == actor.ID {
			result = append(result, c.StaffView())
		}
	}
	slices.SortFunc(result, func(a, b Customer) int { return strings.Compare(a.ID, b.ID) })
	return result, nil
}

func (s *Service) Customer(actor User) (Customer, error) {
	if actor.Role != Buyer {
		return Customer{}, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	c, ok := s.data.Customers[s.data.Bindings[actor.ID]]
	if !ok {
		return Customer{}, Forbidden
	}
	return c, nil
}

func (s *Service) Register(actor User, input Registration) (Customer, error) {
	if !actor.Role.IsSeller() {
		return Customer{}, Forbidden
	}
	if input.SalesID == "" {
		input.SalesID = actor.ID
	}
	if actor.Role == Sales && actor.ID != input.SalesID {
		return Customer{}, Forbidden
	}
	return commit(s, func(st *state) (Customer, error) {
		ref := strings.TrimSpace(input.LicenseRef)
		if strings.HasPrefix(ref, "upload-") && !st.fileOK(actor, ref, "LICENSE") {
			return Customer{}, InvalidInput
		}
		c, err := s.register(st, newID(), input)
		if err == nil {
			st.attachClientFile(c.ID, ref)
			st.audit(actor, "createCustomer", c.ID, s.now())
		}
		return c, err
	})
}

func (s *Service) register(st *state, id string, input Registration) (Customer, error) {
	input.Name = strings.TrimSpace(input.Name)
	input.OperatorName = strings.TrimSpace(input.OperatorName)
	input.Contact = strings.TrimSpace(input.Contact)
	input.Phone = strings.TrimSpace(input.Phone)
	input.Address = strings.TrimSpace(input.Address)
	input.LicenseRef = strings.TrimSpace(input.LicenseRef)
	seller, _ := st.activeUser(input.SalesID)
	code, ok := NormalizeCreditCode(input.CreditCode)
	if !ok || !seller.Role.IsSeller() || !textWithin(input.Name, 1, maxName) ||
		!textWithin(input.Contact, minContact, maxPerson) || !phoneFormat.MatchString(input.Phone) ||
		!textWithin(input.Address, minAddress, maxAddress) || !textWithin(input.LicenseRef, 1, maxReference) ||
		(input.Type != Company && input.Type != SoleTrader) ||
		((input.Type == SoleTrader || input.OperatorName != "") && !textWithin(input.OperatorName, 1, maxPerson)) {
		return Customer{}, InvalidInput
	}
	if _, exists := st.Registrations[code]; exists {
		return Customer{}, DuplicateCustomer
	}
	c := Customer{ID: id, Name: input.Name, SalesID: seller.ID, SalesName: seller.Name,
		Contact: input.Contact, Phone: input.Phone, Address: input.Address, Version: initialVersion}
	st.Registrations[code] = registrationRecord{CustomerID: id, Original: input}
	st.Customers[id] = c
	return c, nil
}

func (s *Service) Transfer(actor User, id string, change Transfer) (Customer, error) {
	if actor.Role != Admin {
		return Customer{}, Forbidden
	}
	return commit(s, func(st *state) (Customer, error) {
		seller, _ := st.activeUser(change.SalesID)
		if !seller.Role.IsSeller() || change.Version < initialVersion {
			return Customer{}, InvalidInput
		}
		c, ok := st.Customers[id]
		if !ok {
			return Customer{}, NotFound
		}
		if c.Version != change.Version {
			return Customer{}, CustomerChanged
		}
		if c.SalesID == seller.ID {
			return c, nil
		}
		st.Transfers = append(st.Transfers, ownershipChange{CustomerID: id, From: c.SalesID, To: seller.ID, By: actor.ID, At: s.now()})
		c.SalesID, c.SalesName = seller.ID, seller.Name
		c.Version++
		st.Customers[id] = c
		st.audit(actor, "transfer", id, s.now())
		return c, nil
	})
}
