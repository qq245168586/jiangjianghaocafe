package commerce

import (
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"
)

const (
	schemaVersion     = 1
	dataDirectoryMode = 0700
	snapshotPattern   = ".cafe-*"
)

var errSnapshot = errors.New("invalid development snapshot")

type orderRecord struct {
	Order             Order
	ShipTo            Customer // Immutable at submission. Never returned from list endpoints.
	PaidAt, ShippedAt time.Time
}

type ownershipChange struct {
	CustomerID, From, To, By string
	At                       time.Time
}

type submission struct {
	OrderID string
	Digest  [sha256.Size]byte
}

type registrationRecord struct {
	CustomerID string
	Original   Registration
}

type state struct {
	Schema        int
	Customers     map[string]Customer
	Registrations map[string]registrationRecord // normalized credit code => original form
	Transfers     []ownershipChange
	Products      []Product
	Orders        map[string]orderRecord
	Submissions   map[string]submission
	Payments      map[string]Receipt
	Inboxes       map[string][]Message
}

// Transactions replace values, never edit published item or inbox slices.
func (s *state) clone() state {
	next := *s
	next.Customers = maps.Clone(s.Customers)
	next.Registrations = maps.Clone(s.Registrations)
	next.Transfers = slices.Clone(s.Transfers)
	next.Products = slices.Clone(s.Products)
	next.Orders = maps.Clone(s.Orders)
	next.Submissions = maps.Clone(s.Submissions)
	next.Payments = maps.Clone(s.Payments)
	next.Inboxes = maps.Clone(s.Inboxes)
	return next
}

// Service is a single-process development store. Account bindings are immutable.
type Service struct {
	mu       sync.RWMutex
	data     state
	users    map[string]User
	bindings map[string]string
	now      func() time.Time
	save     func(state) error
}

func (s *Service) User(id string) (User, bool) {
	user, ok := s.users[id]
	return user, ok
}

func commit[T any](s *Service, fn func(*state) (T, error)) (T, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := s.data.clone()
	result, err := fn(&next)
	if err != nil {
		return result, err
	}
	if err := s.save(next); err != nil {
		var zero T
		return zero, InternalError
	}
	s.data = next
	return result, nil
}

// Save in the same directory to make publication by rename atomic.
func writeSnapshot(path string, data state, aead cipher.AEAD) error {
	if path == "" {
		return nil
	}
	payload, err := sealedSnapshot(aead, data)
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, dataDirectoryMode); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, snapshotPattern)
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(payload)
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), path)
}

func readSnapshot(path string, destination *state, aead cipher.AEAD) error {
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	plain, err := openSnapshot(aead, raw)
	if err != nil {
		return err
	}
	defer clear(plain)
	var data state
	if err := json.Unmarshal(plain, &data); err != nil {
		return errSnapshot
	}
	if data.Schema != schemaVersion || data.Customers == nil || data.Registrations == nil ||
		data.Orders == nil || data.Submissions == nil || data.Products == nil ||
		data.Inboxes == nil || data.Payments == nil {
		return errSnapshot
	}
	// A truncated customer index would defeat global duplicate checking.
	if len(data.Registrations) != len(data.Customers) {
		return errSnapshot
	}
	indexed := make(map[string]bool)
	for code, reg := range data.Registrations {
		normalized, ok := NormalizeCreditCode(reg.Original.CreditCode)
		c := data.Customers[reg.CustomerID]
		if !ok || code != normalized || c.ID == "" || c.ID != reg.CustomerID || indexed[c.ID] || !phoneFormat.MatchString(c.Phone) {
			return errSnapshot
		}
		indexed[c.ID] = true
	}
	*destination = data
	return nil
}

func newID() string {
	const entropyBytes = 16
	var buffer [entropyBytes]byte
	if _, err := rand.Read(buffer[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(buffer[:])
}
