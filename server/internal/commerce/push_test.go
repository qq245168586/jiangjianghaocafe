package commerce

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"yuroast.local/server/internal/push"
)

type pushFunc func(context.Context, string, string) push.Result

func (f pushFunc) Send(ctx context.Context, token, msg string) push.Result { return f(ctx, token, msg) }

func bindIOS(t *testing.T, s *Service, u User, id, session, token string, until time.Time) Ack {
	t.Helper()
	ack, err := s.Device(u, DeviceSession{Header: session, ExpiresAt: until}, id, push.IOS, token, false)
	if err != nil {
		t.Fatal(err)
	}
	return ack
}

func TestPushCommitScopedAndReplay(t *testing.T) {
	s, a := demo(t)
	var mu sync.Mutex
	got := map[string]string{}
	s.sender = pushFunc(func(_ context.Context, tok, msg string) push.Result {
		mu.Lock()
		defer mu.Unlock()
		if got[tok] != "" {
			t.Error("duplicate alert")
		}
		got[tok] = msg
		return push.Delivered
	})
	now := s.now()
	other := User{ID: "another", Role: Sales, Name: "Elsewhere"}
	s.data.Users[other.ID] = other
	s.data.Team.Workers[other.ID] = worker{Status: active}
	for i, u := range []User{a.admin, a.sales, other} {
		tok := strings.Repeat([]string{"ab", "cd", "ef"}[i], 32)
		until := now.Add(time.Hour)
		first := bindIOS(t, s, u, u.ID, "session", tok, until)
		if first != bindIOS(t, s, u, u.ID, "session", tok, until) {
			t.Error("duplicate registration mutated device")
		}
		raw, _ := json.Marshal(s.data)
		if strings.Contains(string(raw), tok) {
			t.Fatal("device token leaked into snapshot")
		}
	}
	req := purchase(s.Products()[0], 1)
	save := s.save
	s.save = func(state) error { return errors.New("disk full") }
	if _, err := s.Submit(a.buyer, "order", req); err != InternalError || s.deliverNext(t.Context()) {
		t.Fatalf("failed order notified: %v", err)
	}
	s.save = save
	var wg sync.WaitGroup
	for range 5 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.Submit(a.buyer, "order", req); err != nil {
				t.Error(err)
			}
			for s.deliverNext(t.Context()) {
			}
		}()
	}
	wg.Wait()
	admins, _ := s.Messages(a.admin)
	sales, _ := s.Messages(a.sales)
	if len(got) != 2 || got[strings.Repeat("ab", 32)] != admins[0].ID || got[strings.Repeat("cd", 32)] != sales[0].ID {
		t.Fatal("wrong recipients")
	}
}

func TestPushRecheckOnRetry(t *testing.T) {
	for _, reason := range []string{"mute", "session", "expiry", "reset", "switch", "read", "remove", "retry", "invalid", "rotation"} {
		t.Run(reason, func(t *testing.T) {
			s, a := demo(t)
			now := s.now()
			s.now = func() time.Time { return now }
			tok := strings.Repeat("ab", 32)
			expires := now.Add(time.Hour)
			attempts := 0
			s.sender = pushFunc(func(_ context.Context, token, id string) push.Result {
				attempts++
				if reason == "invalid" {
					return push.InvalidDevice
				}
				if reason == "rotation" {
					bindIOS(t, s, a.sales, "phone", "sess", strings.Repeat("fe", 32), expires)
					return push.InvalidDevice
				}
				return push.Retry
			})
			bindIOS(t, s, a.sales, "phone", "sess", tok, expires)
			req := purchase(s.Products()[0], 1)
			if _, err := s.Submit(a.buyer, "new", req); err != nil {
				t.Fatal(err)
			}
			if !s.deliverNext(t.Context()) || s.deliverNext(t.Context()) {
				t.Fatal("missing first attempt or backoff")
			}
			switch reason {
			case "mute":
				_, _ = s.Preference(a.sales, false)
				_, _ = s.Preference(a.sales, true)
			case "session":
				_ = s.UnlinkSession(a.sales, "sess")
			case "expiry":
				now = expires
			case "reset":
				s.data.Team.Workers[a.sales.ID] = worker{Status: frozen}
			case "switch":
				bindIOS(t, s, a.admin, "phone", "sess2", tok, expires.Add(time.Second))
			case "read":
				rows, _ := s.Messages(a.sales)
				_, _ = s.MarkRead(a.sales, rows[0].ID)
			case "remove":
				if _, err := s.Device(a.sales, DeviceSession{Header: "sess", ExpiresAt: expires}, "phone", "", "", true); err != nil {
					t.Fatal(err)
				}
			case "invalid":
				if len(s.data.Team.Devices) != 0 {
					t.Fatal("invalid device retained")
				}
			case "rotation":
				if len(s.data.Team.Devices) != 1 {
					t.Fatal("new token lost")
				}
			}
			for range 5 {
				now = now.Add(time.Minute)
				s.deliverNext(t.Context())
			}
			if reason == "retry" && attempts != 3 || reason != "retry" && attempts != 1 {
				t.Fatalf("attempts %d", attempts)
			}
		})
	}
}

func TestPushOwnerIsAdminAndDeviceIsUnique(t *testing.T) {
	s, a := demo(t)
	s.sender = pushFunc(func(_ context.Context, token, id string) push.Result { return push.Delivered })
	token := strings.Repeat("12", 32)
	end := s.now().Add(time.Hour)
	bindIOS(t, s, a.sales, "seller", "sale", token, end)
	bindIOS(t, s, a.admin, "boss", "boss", token, end.Add(time.Second))
	if len(s.data.Team.Devices) != 1 {
		t.Fatal("one device remains bound to multiple roles")
	}
	if _, err := s.Device(a.sales, DeviceSession{Header: "sale", ExpiresAt: end}, "seller", push.IOS, token, false); err != NotFound {
		t.Fatal("older session reclaimed token")
	}
	customer, _ := s.Customer(a.buyer)
	customer.SalesID, customer.SalesName = a.admin.ID, a.admin.Name
	s.data.Customers[customer.ID] = customer
	req := purchase(s.Products()[0], 1)
	if _, err := s.Submit(a.buyer, "order", req); err != nil {
		t.Fatal(err)
	}
	if !s.deliverNext(t.Context()) || s.deliverNext(t.Context()) {
		t.Fatal("boss who owns the customer must receive exactly one alert")
	}
	if _, err := s.Preference(a.admin, false); err != nil {
		t.Fatal(err)
	}
	before, _ := s.Messages(a.admin)
	if _, err := s.Submit(a.buyer, "second", req); err != nil {
		t.Fatal(err)
	}
	after, _ := s.Messages(a.admin)
	if len(after) != len(before)+1 || s.deliverNext(t.Context()) {
		t.Fatal("muting must only suppress external alerts")
	}
}
