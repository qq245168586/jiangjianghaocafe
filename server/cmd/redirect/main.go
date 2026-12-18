// Command redirect upgrades only the public management entry points to HTTPS.
// It has no access to the application, credentials, or order database.
package main

import (
	"errors"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"regexp"
	"strings"
	"time"
)

const (
	domainKey  = "CAFE_HTTPS_HOST"
	ipKey      = "CAFE_HTTP_IPV4"
	port       = "80"
	admin      = "/admin/"
	deadline   = 5 * time.Second
	maxHeaders = 8 << 10
)

var hostname = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)

func redirectHandler(domain, address string) (http.Handler, error) {
	ip, err := netip.ParseAddr(address)
	if err != nil || !ip.Is4() || len(domain) > 253 || !hostname.MatchString(domain) {
		return nil, errors.New("invalid redirect configuration")
	}
	target := "https://" + domain + admin
	hosts := map[string]bool{domain: true, "www." + domain: true, address: true}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Length", "0")
		// Accept only exact raw request targets. Never echo an untrusted host,
		// forward credentials, or copy a query string into the redirect.
		switch {
		case !hosts[strings.TrimSuffix(strings.ToLower(r.Host), ":"+port)]:
			w.WriteHeader(http.StatusMisdirectedRequest)
		case r.Method != http.MethodGet && r.Method != http.MethodHead:
			w.Header().Set("Allow", "GET, HEAD")
			w.WriteHeader(http.StatusMethodNotAllowed)
		case r.ContentLength != 0 || len(r.TransferEncoding) != 0:
			w.WriteHeader(http.StatusBadRequest)
		case r.RequestURI != "/" && r.RequestURI != "/admin" && r.RequestURI != admin:
			w.WriteHeader(http.StatusNotFound)
		default:
			w.Header().Set("Location", target)
			w.WriteHeader(http.StatusPermanentRedirect)
		}
	}), nil
}

func main() {
	h, err := redirectHandler(os.Getenv(domainKey), os.Getenv(ipKey))
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp4", ":"+port)
	if err != nil {
		log.Fatal(err)
	}
	srv := &http.Server{Handler: h, ReadHeaderTimeout: deadline, ReadTimeout: deadline,
		WriteTimeout: deadline, IdleTimeout: deadline, MaxHeaderBytes: maxHeaders,
		DisableGeneralOptionsHandler: true}
	log.Fatal(srv.Serve(listener))
}
