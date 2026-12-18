// Command cafe starts the local integration server. It has no remote listen mode.
package main

import (
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"time"

	"yuroast.local/server/internal/commerce"
	"yuroast.local/server/internal/httpapi"
)

const (
	localIP            = "127.0.0.1"
	invalidPort        = "invalid %s"
	expiryFailure      = "reservation expiry: %v"
	listenMessage      = "mock integration %s://%s"
	missingCredentials = "set " + adminKey + ", " + salesKey + " and " + buyerKey + " before starting"
	defaultPort        = "8080"
	portKey            = "CAFE_PORT"
	stateKey           = "CAFE_STATE"
	adminKey           = "CAFE_ADMIN_PASSWORD"
	salesKey           = "CAFE_SALES_PASSWORD"
	buyerKey           = "CAFE_BUYER_CODE"
	headerTimeout      = 3 * time.Second
	requestTimeout     = 10 * time.Second
	idleTimeout        = time.Minute
	expiryInterval     = time.Minute
)

func main() {
	port := os.Getenv(portKey)
	if port == "" {
		port = defaultPort
	}
	n, err := strconv.ParseUint(port, 10, 16)
	if err != nil || n == 0 {
		log.Fatalf(invalidPort, portKey)
	}
	if err := run(net.JoinHostPort(localIP, port)); err != nil {
		log.Fatal(err)
	}
}

func run(address string) error {
	credentials := httpapi.Credentials{
		AdminPassword: os.Getenv(adminKey), SalesPassword: os.Getenv(salesKey), BuyerCode: os.Getenv(buyerKey),
	}
	if !credentials.Ready() {
		return errors.New(missingCredentials)
	}
	service, err := commerce.OpenDemo(os.Getenv(stateKey))
	if err != nil {
		return err
	}
	handler, err := httpapi.New(service, credentials)
	if err != nil {
		return errors.New(missingCredentials)
	}
	if err := service.ExpireDemo(); err != nil {
		return err
	}
	ticker := time.NewTicker(expiryInterval)
	defer ticker.Stop()
	go func() {
		for range ticker.C {
			if err := service.AutoReceive(); err != nil {
				log.Printf(expiryFailure, err)
			}
			if err := service.ExpireDemo(); err != nil {
				log.Printf(expiryFailure, err)
			}
		}
	}()
	server := &http.Server{
		Addr: address, Handler: handler, ReadHeaderTimeout: headerTimeout,
		ReadTimeout: requestTimeout, WriteTimeout: requestTimeout, IdleTimeout: idleTimeout,
	}
	cert, key := os.Getenv("CAFE_TLS_CERT"), os.Getenv("CAFE_TLS_KEY")
	if cert != "" || key != "" {
		log.Printf(listenMessage, "https", address)
		return server.ListenAndServeTLS(cert, key)
	}
	log.Printf(listenMessage, "http", address)
	return server.ListenAndServe()
}
