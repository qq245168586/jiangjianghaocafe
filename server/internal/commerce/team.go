package commerce

import (
	"crypto/pbkdf2"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"maps"
	"slices"
	"strings"
	"time"
)

const (
	StepUp         = "STEP_UP"
	Bind           = "BIND"
	activate       = "ACTIVATE"
	reset          = "RESET"
	active         = "ACTIVE"
	frozen         = "FROZEN"
	disabled       = "DISABLED"
	invited        = "INVITED"
	proofLife      = 5 * time.Minute
	challengeLimit = 10
	passwordRounds = 600000
)

type Ack struct {
	ID      string `json:"id"`
	State   string `json:"state"`
	Version int    `json:"version"`
}
type AuditEntry struct {
	ID         string    `json:"id"`
	Actor      string    `json:"actor"`
	Action     string    `json:"action"`
	ResourceID string    `json:"resourceId"`
	At         time.Time `json:"at"`
}
type StaffInvite struct {
	Name  string `json:"name"`
	Phone string `json:"phone"`
	Role  Role   `json:"role"`
	Proof string `json:"proof,omitempty"`
}
type StaffChange struct {
	Status  string `json:"status"`
	Version int    `json:"version"`
	Proof   string `json:"proof"`
}
type worker struct {
	Mobile, Status string
	Version, Epoch int
	Salt           string
	Hash           []byte
}
type deviceLink struct {
	Owner, Session, Platform, TokenDigest string
	Version                               int
}
type TeamState struct {
	Workers     map[string]worker
	History     []AuditEntry
	Read        map[string]bool
	Devices     map[string]deviceLink
	Preferences map[string]bool
	Versions    map[string]int
}

func (st *state) initTeam(mobiles map[string]string) {
	t := &st.Team
	if t.Workers == nil {
		t.Workers = map[string]worker{}
	}
	for id, phone := range mobiles {
		if _, ok := t.Workers[id]; !ok {
			t.Workers[id] = worker{Mobile: phone, Status: active, Version: initialVersion}
		}
	}
	if t.Devices == nil {
		t.Devices = map[string]deviceLink{}
	}
	if t.Read == nil {
		t.Read = map[string]bool{}
	}
	if t.Preferences == nil {
		t.Preferences = map[string]bool{}
	}
	if t.Versions == nil {
		t.Versions = map[string]int{}
	}
	st.Ephemeral = verificationState{}.clone()
}

func (st *state) activeUser(id string) (User, bool) {
	u, ok := st.Users[id]
	if !ok || (u.Role.IsStaff() && st.Team.Workers[id].Status != active) {
		return User{}, false
	}
	return u, true
}
func (st *state) audit(actor User, action, resource string, at time.Time) {
	st.Team.History = append(st.Team.History, AuditEntry{newID(), actor.ID, action, resource, at})
}
func (s *Service) Audit(actor User) ([]AuditEntry, error) {
	if actor.Role != Admin {
		return nil, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := append([]AuditEntry{}, s.data.Team.History...)
	slices.Reverse(out)
	return out, nil
}
func (s *Service) Employees(actor User) ([]User, error) {
	if actor.Role != Admin {
		return nil, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	list := []User{}
	for _, u := range s.data.Users {
		if u.Role.IsStaff() {
			list = append(list, u)
		}
	}
	slices.SortFunc(list, func(a, b User) int { return strings.Compare(a.ID, b.ID) })
	return list, nil
}
func (st *state) workerID(mobile string) string {
	// A bootstrap-only identity has no mobile and cannot use the OTP flow.
	if mobile == "" {
		return ""
	}
	for id, w := range st.Team.Workers {
		if w.Mobile == mobile {
			return id
		}
	}
	return ""
}
func (s *Service) InviteStaff(actor User, in StaffInvite) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	in.Name = strings.TrimSpace(in.Name)
	if !in.Role.IsStaff() || !phoneFormat.MatchString(in.Phone) || !textWithin(in.Name, 1, maxPerson) {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		if st.workerID(in.Phone) != "" {
			return Ack{}, InvalidStatus
		}
		if in.Role == Admin && !st.useProof(in.Proof, StepUp, "", actor.ID, s.now()) {
			return Ack{}, Forbidden
		}
		id := newID()
		st.Users[id] = User{ID: id, Role: in.Role, Name: in.Name}
		st.Team.Workers[id] = worker{Mobile: in.Phone, Status: invited, Version: initialVersion}
		st.audit(actor, "inviteStaff", id, s.now())
		return Ack{id, invited, initialVersion}, nil
	})
}
func (s *Service) ChangeStaff(actor User, id string, in StaffChange) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	if in.Status != active && in.Status != frozen && in.Status != disabled {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		w, ok := st.Team.Workers[id]
		if !ok {
			return Ack{}, NotFound
		}
		if in.Version != w.Version || w.Status == invited || w.Status == disabled {
			return Ack{}, InvalidStatus
		}
		if in.Status == disabled {
			for _, c := range st.Customers {
				if c.SalesID == id {
					return Ack{}, InvalidStatus
				}
			}
		}
		if in.Status != active && st.Users[id].Role == Admin {
			other := false
			for k, e := range st.Team.Workers {
				if k != id && e.Status == active && st.Users[k].Role == Admin {
					other = true
				}
			}
			if !other {
				return Ack{}, InvalidStatus
			}
		}
		if !st.useProof(in.Proof, StepUp, "", actor.ID, s.now()) {
			return Ack{}, Forbidden
		}
		w.Status = in.Status
		w.Version++
		w.Epoch++
		st.Team.Workers[id] = w
		st.removeDevices(id, "")
		st.audit(actor, "employeeStatus", id, s.now())
		return Ack{id, w.Status, w.Version}, nil
	})
}
func (s *Service) Preference(actor User, push bool) (Ack, error) {
	if !actor.Role.IsSeller() {
		return Ack{}, Forbidden
	}
	return commit(s, func(st *state) (Ack, error) {
		st.Team.Preferences[actor.ID] = push
		st.Team.Versions[actor.ID]++
		status := "OFF"
		if push {
			status = "ON"
		}
		return Ack{actor.ID, status, st.Team.Versions[actor.ID]}, nil
	})
}
func (s *Service) MarkRead(actor User, id string) (Ack, error) {
	if !actor.Role.IsSeller() {
		return Ack{}, Forbidden
	}
	return commit(s, func(st *state) (Ack, error) {
		for _, m := range st.Inboxes[actor.ID] {
			if m.ID == id {
				st.Team.Read[id] = true
				return Ack{id, "READ", initialVersion}, nil
			}
		}
		return Ack{}, NotFound
	})
}
func proofDigest(v string) string { b := sha256.Sum256([]byte(v)); return hex.EncodeToString(b[:]) }
func (st *state) removeDevices(id, session string) {
	for device, d := range st.Team.Devices {
		if d.Owner == id && (session == "" || d.Session == session) {
			delete(st.Team.Devices, device)
		}
	}
}
func (s *Service) UnlinkSession(actor User, session string) error {
	if !actor.Role.IsSeller() {
		return nil
	}
	_, err := commit(s, func(st *state) (bool, error) { st.removeDevices(actor.ID, proofDigest(session)); return true, nil })
	return err
}
func (s *Service) Device(actor User, session, id, platform, token string, remove bool) (Ack, error) {
	if !actor.Role.IsSeller() {
		return Ack{}, Forbidden
	}
	if !textWithin(id, 1, maxReference) || (!remove && (!textWithin(strings.TrimSpace(token), 1, 4096) || (platform != "IOS" && platform != "ANDROID" && platform != "HARMONY"))) {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		prev, ok := st.Team.Devices[id]
		sessionID := proofDigest(session)
		if ok && prev.Owner != actor.ID {
			return Ack{}, NotFound
		}
		if remove {
			if !ok || prev.Session != sessionID {
				return Ack{}, NotFound
			}
			delete(st.Team.Devices, id)
			return Ack{id, "REMOVED", prev.Version + 1}, nil
		}
		st.Team.Devices[id] = deviceLink{actor.ID, sessionID, platform, proofDigest(token), prev.Version + 1}
		return Ack{id, "BOUND", prev.Version + 1}, nil
	})
}

// These grants are scoped to the process and are deliberately excluded from snapshots.
type validationGrant struct {
	Purpose, Mobile, Actor string
	Expiry                 time.Time
	Attempts               int
}
type verificationState struct{ Challenges, Proofs map[string]validationGrant }

func (v verificationState) clone() verificationState {
	n := verificationState{maps.Clone(v.Challenges), maps.Clone(v.Proofs)}
	if n.Challenges == nil {
		n.Challenges = map[string]validationGrant{}
	}
	if n.Proofs == nil {
		n.Proofs = map[string]validationGrant{}
	}
	return n
}

type Verification struct {
	Proof     string    `json:"proof"`
	ExpiresAt time.Time `json:"expiresAt"`
}

func (st *state) useProof(proof, purpose, mobile, actorID string, now time.Time) bool {
	k := proofDigest(proof)
	g, ok := st.Ephemeral.Proofs[k]
	if !ok || g.Actor != actorID || !now.Before(g.Expiry) || g.Purpose != purpose || (mobile != "" && g.Mobile != mobile) {
		return false
	}
	delete(st.Ephemeral.Proofs, k)
	return true
}
func (s *Service) Challenge(actor User, mobile, purpose string) (Ack, error) {
	if !phoneFormat.MatchString(mobile) {
		return Ack{}, InvalidInput
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	st := &s.data
	if s.otp == "" {
		return Ack{}, InvalidStatus
	}
	target := st.workerID(mobile)
	switch purpose {
	case StepUp:
		if !actor.Role.IsSeller() || target != actor.ID {
			return Ack{}, Forbidden
		}
	case Bind:
		actor = User{}
	case reset, activate:
		actor = User{}
		if target == "" || (purpose == activate && st.Team.Workers[target].Status != invited) || (purpose == reset && st.Team.Workers[target].Status != active) {
			return Ack{}, InvalidStatus
		}
	default:
		return Ack{}, InvalidInput
	}
	v := st.Ephemeral
	now := s.now()
	n := 0
	for k, g := range v.Challenges {
		if !now.Before(g.Expiry) {
			delete(v.Challenges, k)
		} else if g.Mobile == mobile {
			n++
		}
	}
	for k, g := range v.Proofs {
		if !now.Before(g.Expiry) {
			delete(v.Proofs, k)
		}
	}
	if n >= challengeLimit || len(v.Challenges) >= 1024 {
		return Ack{}, InvalidStatus
	}
	id := newID()
	v.Challenges[id] = validationGrant{purpose, mobile, actor.ID, now.Add(proofLife), 0}
	return Ack{id, "SENT", initialVersion}, nil
}
func (s *Service) Verify(actor User, id, code string) (Verification, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v := s.data.Ephemeral
	g, ok := v.Challenges[id]
	now := s.now()
	if !ok || g.Attempts >= 5 || !now.Before(g.Expiry) || g.Actor != "" && actor.ID != g.Actor {
		return Verification{}, Unauthorized
	}
	g.Attempts++
	v.Challenges[id] = g
	if s.otp == "" || subtle.ConstantTimeCompare([]byte(code), []byte(s.otp)) != 1 {
		return Verification{}, Unauthorized
	}
	g.Attempts = 5
	v.Challenges[id] = g // single use, retain until expiry for rate limiting
	proof := newID()
	g.Expiry = now.Add(proofLife)
	v.Proofs[proofDigest(proof)] = g
	return Verification{proof, g.Expiry}, nil
}
func (s *Service) ResetPassword(proof, newPassword string) (Ack, error) {
	if !textWithin(strings.TrimSpace(newPassword), 12, 128) {
		return Ack{}, InvalidInput
	}
	return commit(s, func(st *state) (Ack, error) {
		grant := st.Ephemeral.Proofs[proofDigest(proof)]
		if grant.Purpose != reset && grant.Purpose != activate || !st.useProof(proof, grant.Purpose, grant.Mobile, "", s.now()) {
			return Ack{}, Unauthorized
		}
		id := st.workerID(grant.Mobile)
		w := st.Team.Workers[id]
		if id == "" || grant.Purpose == activate && w.Status != invited || grant.Purpose == reset && w.Status != active {
			return Ack{}, InvalidStatus
		}
		salt := newID()
		hash, err := pbkdf2.Key(sha256.New, newPassword, []byte(salt), passwordRounds, 32)
		if err != nil {
			return Ack{}, InternalError
		}
		w.Salt, w.Hash, w.Status = salt, hash, active
		w.Epoch++
		st.Team.Workers[id] = w
		for k, g := range st.Ephemeral.Proofs {
			if g.Mobile == w.Mobile {
				delete(st.Ephemeral.Proofs, k)
			}
		}
		for k, g := range st.Ephemeral.Challenges {
			if g.Mobile == w.Mobile {
				delete(st.Ephemeral.Challenges, k)
			}
		}
		st.removeDevices(id, "")
		st.audit(st.Users[id], "resetPassword", id, s.now())
		return Ack{id, active, w.Version}, nil
	})
}
func (st *state) epoch(id string) int { return st.Team.Workers[id].Epoch + st.Clients.Revocations[id] }
func (s *Service) SessionValid(actor User, epoch int) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	current, ok := s.data.activeUser(actor.ID)
	return ok && current == actor && epoch == s.data.epoch(actor.ID)
}
func (s *Service) LoginUser(id, secret string, bootstrap bool) (User, int, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if actual := s.data.workerID(id); actual != "" {
		id = actual
		bootstrap = false
	}
	u, ok := s.data.activeUser(id)
	if !ok {
		return User{}, 0, false
	}
	w := s.data.Team.Workers[id]
	if w.Salt != "" {
		actual, err := pbkdf2.Key(sha256.New, secret, []byte(w.Salt), passwordRounds, 32)
		if err != nil || subtle.ConstantTimeCompare(w.Hash, actual) != 1 {
			return User{}, 0, false
		}
	} else if !bootstrap {
		return User{}, 0, false
	}
	return u, s.data.epoch(id), true
}
