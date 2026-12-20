package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"yuroast.local/server/internal/commerce"
)

const (
	requestIDHeader   = "X-Request-ID"
	webClient         = "web"
	miniClient        = "mini"
	unknownClient     = "unknown"
	browserPrefix     = "Mozilla/"
	miniProgramMarker = "miniProgram"
	unknownRoute      = "unmatched"
)

// Only a bounded product version may enter logs. Client labels are diagnostic,
// never an authentication mechanism or an exception to the origin policy.
var staffAgent = regexp.MustCompile(`^CafeStaff-(iOS|Android|HarmonyOS)/([0-9]{1,8}(?:\.[0-9]{1,8}){0,2}|unknown)(?:[ \t]|$)`)
var staffClients = map[string]string{"iOS": "ios", "Android": "android", "HarmonyOS": "harmony"}

func clientInfo(agent string) (string, string) {
	if match := staffAgent.FindStringSubmatch(agent); match != nil {
		return staffClients[match[1]], match[2]
	}
	if strings.Contains(agent, miniProgramMarker) && strings.Contains(agent, "MicroMessenger/") {
		return miniClient, ""
	}
	if strings.HasPrefix(agent, browserPrefix) {
		return webClient, ""
	}
	return unknownClient, ""
}

type accessKey struct{}

type accessEvent struct {
	Time          time.Time     `json:"time"`
	RequestID     string        `json:"request_id"`
	LoginID       string        `json:"login_id,omitempty"`
	Client        string        `json:"client"`
	ClientVersion string        `json:"client_version,omitempty"`
	UserID        string        `json:"user_id,omitempty"`
	Role          commerce.Role `json:"role,omitempty"`
	Method        string        `json:"method"`
	Route         string        `json:"route"`
	Status        int           `json:"status"`
	DurationMS    float64       `json:"duration_ms"`
}

// Called only after validating credentials or a live session. The original
// login request ID is a public correlation label, independent of the bearer.
func recordActor(r *http.Request, user commerce.User, loginID string) string {
	event, _ := r.Context().Value(accessKey{}).(*accessEvent)
	if event == nil {
		return ""
	}
	if loginID == "" {
		loginID = event.RequestID
	}
	event.UserID, event.Role, event.LoginID = user.ID, user.Role, loginID
	return loginID
}

type accessWriter struct {
	http.ResponseWriter
	status int
}

func (w *accessWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func (w *accessWriter) WriteHeader(status int) {
	if w.status == 0 && status >= http.StatusOK {
		w.status = status
	}
	w.ResponseWriter.WriteHeader(status)
}

func (w *accessWriter) Write(p []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.ResponseWriter.Write(p)
}

// AccessLog emits one event per request, including failures before routing.
// Only server-defined templates are recorded, never paths, queries or bodies.
func AccessLog(next http.Handler, output io.Writer) http.Handler {
	var mu sync.Mutex
	encoder := json.NewEncoder(output)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		event := accessEvent{Time: start.UTC(), RequestID: rand.Text(), Method: r.Method}
		event.Client, event.ClientVersion = clientInfo(r.UserAgent())
		r = r.WithContext(context.WithValue(r.Context(), accessKey{}, &event))
		w.Header().Set(requestIDHeader, event.RequestID)
		response := &accessWriter{ResponseWriter: w}
		defer func() {
			event.DurationMS = float64(time.Since(start)) / float64(time.Millisecond)
			event.Status = response.status
			if event.Status == 0 {
				event.Status = http.StatusInternalServerError
			}
			event.Route = r.Pattern
			if _, path, ok := strings.Cut(r.Pattern, " "); ok {
				event.Route = path
			}
			if event.Route == "" || event.Route == fallbackPath {
				event.Route = unknownRoute
			}
			mu.Lock()
			defer mu.Unlock()
			_ = encoder.Encode(event)
		}()
		next.ServeHTTP(response, r)
		if response.status == 0 {
			response.status = http.StatusOK
		}
	})
}
