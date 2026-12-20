// Command cafe serves either local development or a loopback-only staging site.
package main

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"yuroast.local/server/internal/commerce"
	"yuroast.local/server/internal/httpapi"
	"yuroast.local/server/internal/push"
)

const (
	localIP            = "127.0.0.1"
	invalidPort        = "invalid %s"
	expiryFailure      = "reservation expiry: %v"
	listenMessage      = "coffee API %s://%s"
	runtimeKey         = "CAFE_RUNTIME"
	showcaseKey        = "CAFE_SHOWCASE"
	staging            = "staging"
	stagingPort        = "8000"
	adminDir           = "admin"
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
		if os.Getenv(runtimeKey) == staging {
			port = stagingPort
		}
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
	runtime := os.Getenv(runtimeKey)
	switch runtime {
	case "":
	case staging:
		if os.Getenv("CAFE_MOCK_OTP") != "" {
			return errors.New("mock OTP unavailable in staging")
		}
	default:
		return errors.New("invalid " + runtimeKey)
	}
	credentials := httpapi.Credentials{
		AdminPassword: os.Getenv(adminKey), SalesPassword: os.Getenv(salesKey), BuyerCode: os.Getenv(buyerKey),
	}
	if !credentials.Ready() {
		return errors.New(missingCredentials)
	}
	var service *commerce.Service
	var err error
	if batch := os.Getenv(showcaseKey); batch != "" {
		if runtime != staging || batch != commerce.ShowcaseBatch {
			return errors.New("invalid " + showcaseKey)
		}
		linked, db, openErr := commerce.OpenShowcase(os.Getenv(stateKey))
		if openErr != nil {
			return openErr
		}
		defer db.Close()
		service = linked
	} else {
		service, err = commerce.OpenDemo(os.Getenv(stateKey))
	}
	if err != nil {
		return err
	}
	var handler http.Handler
	if runtime == staging {
		exe, errPath := os.Executable()
		if errPath != nil {
			return errPath
		}
		_, port, errAddr := net.SplitHostPort(address)
		if errAddr != nil {
			return errAddr
		}
		handler, err = httpapi.NewStaging(service, credentials, port, filepath.Join(filepath.Dir(exe), adminDir))
	} else {
		handler, err = httpapi.New(service, credentials)
	}
	if err != nil {
		return err
	}
	if err := service.ExpireDemo(); err != nil {
		return err
	}
	sender, err := push.FromEnvironment()
	if err != nil {
		return err
	}
	if sender != nil {
		ctx, stop := context.WithCancel(context.Background())
		defer stop()
		service.StartPush(ctx, sender)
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
		Addr: address, Handler: httpapi.AccessLog(handler, os.Stdout), ReadHeaderTimeout: headerTimeout,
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
