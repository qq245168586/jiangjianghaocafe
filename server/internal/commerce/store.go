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

	"yuroast.local/server/internal/push"
)

const (
	schemaVersion     = 1
	dataDirectoryMode = 0700
	snapshotPattern   = ".cafe-*"
)

var errSnapshot = errors.New("invalid development snapshot")

type orderRecord struct {
	StockEpochs       map[string]int `json:",omitempty"`
	Order             Order
	ShipTo            Customer // Immutable at submission. Never returned from list endpoints.
	PaidAt, ShippedAt time.Time
	FreightFen        int64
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
	pending       []pushJob
	ShowcaseBatch string `json:",omitempty"`
	Users         map[string]User
	Bindings      map[string]string
	Clients       ClientState
	Catalog       CatalogState
	Knowledge     knowledgeState
	Fulfillment   FulfillmentState
	Team          TeamState
	Ephemeral     verificationState `json:"-"`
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

// The test store publishes a complete private copy on successful commit. The
// round trip also detaches nested maps/slices in extensions and tests their
// persistence shape. Verification grants, device bindings and push jobs stay in memory.
func (st *state) clone() (state, error) {
	var next state
	// Library values are immutable strings and metadata. Detach just their
	// maps so checkout does not marshal every document and JPEG in the library.
	base := *st
	base.Knowledge = knowledgeState{}
	raw, err := json.Marshal(base)
	if err != nil {
		return next, err
	}
	defer clear(raw)
	if err = json.Unmarshal(raw, &next); err != nil {
		return next, err
	}
	next.pending = slices.Clone(st.pending)
	next.Knowledge = knowledgeState{
		Folders:  maps.Clone(st.Knowledge.Folders),
		Articles: maps.Clone(st.Knowledge.Articles),
		Contents: maps.Clone(st.Knowledge.Contents),
		index:    maps.Clone(st.Knowledge.index),
	}
	next.Team.Devices = maps.Clone(st.Team.Devices)
	next.Ephemeral = st.Ephemeral.clone()
	return next, nil
}

// Service is the single-process transactional store for the test deployment.
type Service struct {
	sender    push.Provider
	otp       string
	mu        sync.RWMutex
	data      state
	readImage func(string) ([]byte, bool)

	now  func() time.Time
	save func(state) error
}

func (s *Service) User(id string) (User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.data.activeUser(id)
}

func commit[T any](s *Service, fn func(*state) (T, error)) (T, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	next, cloneErr := s.data.clone()
	if cloneErr != nil {
		var zero T
		return zero, InternalError
	}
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
	if err = decodeSnapshot(raw, destination, aead); err != nil {
		return err
	}
	return destination.Knowledge.reindex()
}

func decodeSnapshot(raw []byte, destination *state, aead cipher.AEAD) error {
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
