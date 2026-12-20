// Package httpapi exposes a loopback-only development API.
package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"strconv"

	"yuroast.local/server/internal/commerce"
)

const (
	maxBody             = 64 << 10
	webPort             = "5173"
	localName           = "localhost"
	ipv4Loopback        = "127.0.0.1"
	ipv6Loopback        = "::1"
	scheme              = "http"
	allowedMethods      = http.MethodGet + "," + http.MethodPost + "," + http.MethodPut + "," + http.MethodPatch + "," + http.MethodDelete + "," + http.MethodOptions
	originHeader        = "Origin"
	jsonType            = "application/json"
	idempotencyHeader   = "Idempotency-Key"
	authorizationHeader = "Authorization"
	contentType         = "Content-Type"
)

var statusByCode = map[commerce.Code]int{
	commerce.InvalidInput:        http.StatusBadRequest,
	commerce.Unauthorized:        http.StatusUnauthorized,
	commerce.Forbidden:           http.StatusForbidden,
	commerce.NotFound:            http.StatusNotFound,
	commerce.DuplicateCustomer:   http.StatusConflict,
	commerce.CustomerChanged:     http.StatusConflict,
	commerce.PriceChanged:        http.StatusConflict,
	commerce.InsufficientStock:   http.StatusConflict,
	commerce.IdempotencyConflict: http.StatusConflict,
	commerce.InvalidStatus:       http.StatusConflict,
	commerce.InternalError:       http.StatusInternalServerError,
}

// A version response keeps the v1 JSON payload intact while publishing an
// optimistic concurrency token to both browser and native clients.
type versionedResponse struct {
	body    any
	header  string
	version int
}

type pushRegistration struct{ ack commerce.Ack }

const pushTransportHeader = "X-Push-Transport"
const apnsTransport = "apns"

func reply(w http.ResponseWriter, result any, err error) {
	w.Header().Set(contentType, jsonType)
	if err != nil {
		var code commerce.Code
		if !errors.As(err, &code) || statusByCode[code] == 0 {
			code = commerce.InternalError
		}
		w.WriteHeader(statusByCode[code])
		result = struct {
			Code commerce.Code `json:"code"`
		}{code}
	} else if login, ok := result.(sessionResponse); ok {
		login.writeHeaders(w)
	} else if logout, ok := result.(revocation); ok && logout.Web {
		setCookie(w, "", -1)
	} else if registration, ok := result.(pushRegistration); ok {
		w.Header().Set(pushTransportHeader, apnsTransport)
		result = registration.ack
	} else if v, ok := result.(versionedResponse); ok {
		w.Header().Set(v.header, strconv.Itoa(v.version))
		w.Header().Set("Access-Control-Expose-Headers", v.header)
		result = v.body
	}
	_ = json.NewEncoder(w).Encode(result)
}

func read[T any](r *http.Request) (T, error) {
	return readLimited[T](r, maxBody)
}

func readLimited[T any](r *http.Request, limit int64) (T, error) {
	var zero T
	media, _, err := mime.ParseMediaType(r.Header.Get(contentType))
	if err != nil || media != jsonType {
		return zero, commerce.InvalidInput
	}
	raw, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, limit))
	defer clear(raw)
	var body T
	if err != nil || !canonicalCommand[T](raw) || json.Unmarshal(raw, &body) != nil {
		return zero, commerce.InvalidInput
	}
	return body, nil
}

func localHost(host string) bool {
	return host == localName || host == ipv4Loopback || host == ipv6Loopback
}

func allowedOrigin(origin string) bool {
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != scheme || !localHost(u.Hostname()) || u.User != nil ||
		u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return false
	}
	return u.Port() == webPort
}

// Browsers repeat the GET query on the Authorization preflight. Origin and
// host allowlists still apply before any cross-origin response is granted.
func reportQueryAllowed(r *http.Request) bool {
	if r.URL.Path != salesReport {
		return false
	}
	const requestedMethod = "Access-Control-Request-Method"
	return r.Method == http.MethodGet || (r.Method == http.MethodOptions &&
		r.Header.Get(originHeader) != "" && len(r.Header.Values(requestedMethod)) == 1 &&
		r.Header.Get(requestedMethod) == http.MethodGet)
}

func localOnly(next http.Handler, stagingPort string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if (r.URL.RawQuery != "" && !reportQueryAllowed(r)) || r.URL.ForceQuery || len(r.Header.Values(authorizationHeader)) > 1 ||
			len(r.Header.Values(idempotencyHeader)) > 1 || len(r.Header.Values(contentType)) > 1 ||
			len(r.Header.Values(originHeader)) > 1 ||
			((r.Method == http.MethodGet || r.Method == http.MethodDelete) && (r.ContentLength != 0 || len(r.TransferEncoding) > 0)) {
			reply(w, nil, commerce.InvalidInput)
			return
		}
		if stagingPort != "" {
			if !stagingOrigin(r, stagingPort) {
				reply(w, nil, commerce.Forbidden)
				return
			}
			next.ServeHTTP(w, r)
			return
		}
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			host = r.Host
		}
		origin := r.Header.Get(originHeader)
		if !localHost(host) || (origin != "" && !allowedOrigin(origin)) {
			reply(w, nil, commerce.Forbidden)
			return
		}
		if origin != "" {
			w.Header().Set("Vary", originHeader)
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Methods", allowedMethods)
			w.Header().Set("Access-Control-Allow-Headers", authorizationHeader+","+contentType+","+idempotencyHeader+","+sessionMode+","+refreshHeader+","+sessionLabel)
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
