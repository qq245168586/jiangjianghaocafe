package commerce

import (
	"context"
	"slices"
	"strings"
	"time"

	"yuroast.local/server/internal/push"
)

// The transport binding has exactly the lifetime of its in-memory login.
// Neither the raw token nor a reusable push job belongs in a snapshot.
type DeviceSession struct {
	Header    string
	Epoch     int
	ExpiresAt time.Time
}

type deviceLink struct {
	owner, session, platform, tokenDigest, binding string
	token                                          string
	epoch, version                                 int
	expiresAt                                      time.Time
}

func (d deviceLink) valid(st *state, now time.Time) bool {
	u, ok := st.activeUser(d.owner)
	return ok && u.Role.IsSeller() && d.epoch == st.epoch(d.owner) && now.Before(d.expiresAt)
}

func (st *state) wantsPush(id string) bool {
	enabled, exists := st.Team.Preferences[id]
	return !exists || enabled
}

func (st *state) removeDevices(id, session string) {
	for device, d := range st.Team.Devices {
		if d.owner == id && (session == "" || d.session == session) {
			delete(st.Team.Devices, device)
		}
	}
}

func (s *Service) UnlinkSession(actor User, session string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.removeDevices(actor.ID, proofDigest(session))
	return nil
}

const (
	maxBoundDevicesPerUser = 16
	deviceBound            = "BOUND"
	deviceRemoved          = "REMOVED"
)

func (s *Service) Device(actor User, session DeviceSession, id, platform, token string, remove bool) (Ack, error) {
	if !actor.Role.IsSeller() {
		return Ack{}, Forbidden
	}
	if !textWithin(id, 1, maxReference) {
		return Ack{}, InvalidInput
	}
	if !remove {
		if strings.TrimSpace(token) != token || !textWithin(token, 1, push.MaxTokenBytes) {
			return Ack{}, InvalidInput
		}
		switch platform {
		case push.IOS:
			token = strings.ToLower(token)
		case push.Android, push.Harmony:
		default:
			return Ack{}, InvalidInput
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	st := &s.data
	now := s.now()
	d := deviceLink{
		owner: actor.ID, session: proofDigest(session.Header), expiresAt: session.ExpiresAt,
		epoch: session.Epoch, platform: platform, tokenDigest: proofDigest(token),
	}
	// Preserve only a digest unless an enabled transport requires raw device bytes.
	if !remove && platform == push.IOS && s.sender != nil {
		if !push.ValidAPNSToken(token) {
			return Ack{}, InvalidInput
		}
		d.token = token
	}
	if session.Header == "" || !d.valid(st, now) {
		return Ack{}, Unauthorized
	}
	if st.Team.Devices == nil {
		st.Team.Devices = make(map[string]deviceLink)
	}
	devices := st.Team.Devices
	for key, v := range devices {
		if !v.valid(st, now) {
			delete(devices, key)
		}
	}
	prev, found := devices[id]
	if remove {
		if !found || prev.owner != actor.ID || prev.session != d.session {
			return Ack{}, NotFound
		}
		delete(devices, id)
		return Ack{id, deviceRemoved, prev.version + 1}, nil
	}
	// An installation ID alone is not permission to steal another owner's link.
	// A new login proving possession of the SAME token supersedes the old grant.
	if found && prev.owner != actor.ID && (prev.tokenDigest != d.tokenDigest || prev.platform != platform) {
		return Ack{}, NotFound
	}
	if found && prev.owner == d.owner && prev.session == d.session && prev.platform == platform && prev.tokenDigest == d.tokenDigest && prev.token == d.token {
		return Ack{id, deviceBound, prev.version}, nil
	}
	count := 0
	for key, v := range devices {
		if key == id || v.platform == platform && v.tokenDigest == d.tokenDigest {
			if v.expiresAt.After(d.expiresAt) {
				return Ack{}, NotFound
			}
			continue
		}
		if v.owner == d.owner {
			count++
		}
	}
	if count >= maxBoundDevicesPerUser {
		return Ack{}, InvalidStatus
	}
	for key, v := range devices {
		if v.platform == platform && v.tokenDigest == d.tokenDigest {
			delete(devices, key)
		}
	}
	d.version = prev.version + 1
	d.binding = newID()
	devices[id] = d
	return Ack{id, deviceBound, d.version}, nil
}

// APNSReady is a non-sensitive hint for deciding whether a foreground fallback
// is needed. Registration remains available when the external sender is off.
func (s *Service) APNSReady(actor User, id string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	d, ok := s.data.Team.Devices[id]
	return ok && s.sender != nil && d.owner == actor.ID && d.platform == push.IOS && d.token != "" && s.data.wantsPush(d.owner) && d.valid(&s.data, s.now())
}

type pushJob struct {
	device, binding, message   string
	preferenceVersion, attempt int
	due                        time.Time
}

const (
	maxAttempts           = 3
	retryStep             = 4 * time.Second
	providerOutageBackoff = 15 * time.Minute
	maxQueue              = 4096
	deliveryTick          = time.Second
	pushTimeout           = 10 * time.Second
)

// Queue only inside the order transaction. A failed store write discards this
// private copy and an idempotent order replay never enters this code.
func (s *Service) queuePush(st *state, owner, message string) {
	if s.sender == nil || !st.wantsPush(owner) {
		return
	}
	now := s.now()
	for id, d := range st.Team.Devices {
		if d.owner != owner || d.platform != push.IOS || d.token == "" || !d.valid(st, now) {
			continue
		}
		if len(st.pending) >= maxQueue {
			return
		} // The durable inbox remains authoritative.
		st.pending = append(st.pending, pushJob{device: id, binding: d.binding, message: message, preferenceVersion: st.Team.Versions[owner]})
	}
}

func (st *state) canDeliver(j pushJob, now time.Time) bool {
	d, ok := st.Team.Devices[j.device]
	return ok && d.binding == j.binding && d.valid(st, now) && st.wantsPush(d.owner) &&
		st.Team.Versions[d.owner] == j.preferenceVersion && !st.Team.Read[j.message]
}

// Take under the store lock but never hold it across the provider call.
func (s *Service) takePush() (pushJob, string, push.Provider) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	st := &s.data
	for id, d := range st.Team.Devices {
		if !d.valid(st, now) {
			delete(st.Team.Devices, id)
		}
	}
	for i := 0; i < len(st.pending); {
		j := st.pending[i]
		if !st.canDeliver(j, now) {
			st.pending = slices.Delete(st.pending, i, i+1)
			continue
		}
		if j.due.After(now) {
			i++
			continue
		}
		st.pending = slices.Delete(st.pending, i, i+1)
		return j, st.Team.Devices[j.device].token, s.sender
	}
	return pushJob{}, "", nil
}

func (s *Service) deliverNext(ctx context.Context) bool {
	if ctx.Err() != nil {
		return false
	}
	j, token, sender := s.takePush()
	if sender == nil {
		return false
	}
	sendCtx, cancel := context.WithTimeout(ctx, pushTimeout)
	result := sender.Send(sendCtx, token, j.message)
	cancel()
	s.mu.Lock()
	defer s.mu.Unlock()
	st := &s.data
	now := s.now()
	if result == push.InvalidDevice && st.Team.Devices[j.device].binding == j.binding {
		delete(st.Team.Devices, j.device)
	}
	j.attempt++
	if j.attempt >= maxAttempts || !st.canDeliver(j, now) || len(st.pending) >= maxQueue {
		return true
	}
	switch result {
	case push.Retry:
		j.due = now.Add(retryStep << (2 * (j.attempt - 1)))
	case push.Throttled:
		j.due = now.Add(time.Minute * time.Duration(j.attempt))
	case push.ServerUnavailable:
		j.due = now.Add(providerOutageBackoff * time.Duration(j.attempt))
	default:
		return true
	}
	st.pending = append(st.pending, j)
	return true
}

// StartPush is called once during server setup. Dispatching is decoupled from
// checkout and retries always revalidate the original recipient and session.
func (s *Service) StartPush(ctx context.Context, sender push.Provider) {
	if sender == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sender != nil {
		return
	}
	s.sender = sender
	go func() {
		timer := time.NewTicker(deliveryTick)
		defer timer.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				for s.deliverNext(ctx) {
				}
			}
		}
	}()
}
