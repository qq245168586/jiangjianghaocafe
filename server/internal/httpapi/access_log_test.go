package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"yuroast.local/server/internal/commerce"
)

func TestAccessLogTracksVerifiedActorAndClient(t *testing.T) {
	public, cfg := newClient(t)
	var out bytes.Buffer
	handler := AccessLog(public.handler, &out)
	seen := map[string]bool{}
	logins := map[string]string{}
	const (
		appUA   = "CafeStaff-iOS/0.1.0"
		webUA   = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"
		private = "private-value-13800001234"
	)

	type caller struct {
		agent, source, version, id string
		role                       commerce.Role
	}
	send := func(who caller, token, pattern, route string, body any, status int) []byte {
		t.Helper()
		method, path, _ := strings.Cut(pattern, " ")
		var input bytes.Buffer
		if body != nil {
			input.Write(testJSON(t, body))
		}
		r := httptest.NewRequest(method, "http://localhost"+path, &input)
		r.Header.Set(contentType, jsonType)
		r.Header.Set("User-Agent", who.agent)
		r.Header.Set("X-Request-ID", private)
		r.Header.Set("X-Login-ID", private)
		r.Header.Set("X-User-ID", commerce.AdminID)
		r.Header.Set("X-Role", string(commerce.Admin))
		if token != "" {
			r.Header.Set(authorizationHeader, bearer+token)
		}
		w := httptest.NewRecorder()
		out.Reset()
		handler.ServeHTTP(w, r)
		response := w.Result()
		defer response.Body.Close()
		id := response.Header.Get("X-Request-ID")
		if id == "" || id == private || seen[id] {
			t.Fatal("missing, client-supplied or reused request ID")
		}
		seen[id] = true
		if response.StatusCode != status {
			t.Fatalf("%s response %d, want %d", method, response.StatusCode, status)
		}
		var event struct {
			ID       string        `json:"request_id"`
			Login    string        `json:"login_id"`
			Client   string        `json:"client"`
			Version  string        `json:"client_version"`
			User     string        `json:"user_id"`
			Role     commerce.Role `json:"role"`
			Method   string        `json:"method"`
			Route    string        `json:"route"`
			Status   int           `json:"status"`
			Duration *float64      `json:"duration_ms"`
		}
		if json.Unmarshal(out.Bytes(), &event) != nil || bytes.Count(out.Bytes(), []byte("\n")) != 1 {
			t.Fatal("expected one JSON log line per request")
		}
		if event.ID != id || event.Status != status || event.Method != method ||
			(route != "" && event.Route != route) || event.Duration == nil || *event.Duration < 0 {
			t.Fatalf("incorrect trace metadata for %s %s", method, route)
		}
		if event.User != who.id || event.Role != who.role || event.Client != who.source || event.Version != who.version {
			t.Fatalf("incorrect actor or client for %s %s (%d)", method, route, status)
		}
		if route == signInRoute && status == http.StatusOK {
			logins[who.agent] = id
		}
		if who.id == "" && event.Login != "" || who.id != "" && event.Login != logins[who.agent] {
			t.Fatalf("incorrect login correlation for %s %s (%d)", method, route, status)
		}
		for _, value := range []string{private, token, cfg.SalesPassword, who.agent, "envelope", "Authorization"} {
			if value != "" && strings.Contains(out.String(), value) {
				t.Fatal("logged raw credentials, headers, path, query or body")
			}
		}
		return w.Body.Bytes()
	}
	users := []caller{
		{appUA, "ios", "0.1.0", commerce.SalesID, commerce.Sales},
		{"CafeStaff-Android/0.1.1", "android", "0.1.1", commerce.SalesID, commerce.Sales},
		{"CafeStaff-HarmonyOS/0.1.2", "harmony", "0.1.2", commerce.SalesID, commerce.Sales},
		{webUA, "web", "", commerce.SalesID, commerce.Sales},
	}
	tokens := map[string]string{}
	for _, user := range users {
		anonymous := caller{agent: user.agent, source: user.source, version: user.version}
		fail := public.sealed(loginPurpose, staffLogin{commerce.SalesID, temporarySecret()})
		send(anonymous, "", post+signInRoute, signInRoute, fail, http.StatusUnauthorized)
		body := public.sealed(loginPurpose, staffLogin{commerce.SalesID, cfg.SalesPassword})
		res := send(user, "", post+signInRoute, signInRoute, body, http.StatusOK)
		var login session
		if json.Unmarshal(res, &login) != nil || login.Token == "" || bytes.Contains(out.Bytes(), []byte(login.Token)) ||
			login.User.Name != "" && bytes.Contains(out.Bytes(), []byte(login.User.Name)) {
			t.Fatal("missing session token or logged session details")
		}
		tokens[user.agent] = login.Token
	}
	// A second login by the same account must not replace the first login's trace.
	for _, user := range users {
		anonymous := caller{agent: user.agent, source: user.source, version: user.version}
		token := tokens[user.agent]
		send(user, token, get+staff+ordersPath, staff+ordersPath, nil, http.StatusOK)
		send(user, token, get+staff+ordersPath+"/"+private, staff+orderPath, nil, http.StatusNotFound)
		send(user, token, get+staffList, staffList, nil, http.StatusForbidden)
		send(user, token, remove+logoutPath, logoutPath, nil, http.StatusOK)
		send(anonymous, token, get+staff+ordersPath, staff+ordersPath, nil, http.StatusUnauthorized)
	}
	unknown := caller{agent: "OtherClient/" + private, source: "unknown"}
	for _, bad := range []string{"CafeStaff-Android/1.2.3junk", "CafeStaff-HarmonyOS/123456789", "CafeStaff-Other/1"} {
		if label, version := clientInfo(bad); label != "unknown" || version != "" {
			t.Fatal("unapproved client/version")
		}
	}
	send(unknown, temporarySecret(), get+staff+ordersPath, staff+ordersPath, nil, http.StatusUnauthorized)
	send(unknown, "", get+staff+ordersPath+"?phone="+private, "", nil, http.StatusBadRequest)
	send(unknown, "", post+signInRoute, signInRoute, staffLogin{private, cfg.SalesPassword}, http.StatusBadRequest)
}
