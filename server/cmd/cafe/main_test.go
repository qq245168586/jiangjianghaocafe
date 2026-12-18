package main

import (
	"crypto/rand"
	"encoding/base64"
	"os"
	"path/filepath"
	"testing"
)

// Configuration errors must not materialize even an encrypted customer file.
func TestMissingCredentialDoesNotInitializeDisk(t *testing.T) {
	path := filepath.Join(t.TempDir(), "archive.enc")
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		t.Fatal(err)
	}
	t.Setenv("CAFE_SNAPSHOT_KEY", base64.StdEncoding.EncodeToString(key))
	t.Setenv(stateKey, path)
	t.Setenv(adminKey, "")
	t.Setenv(salesKey, "")
	t.Setenv(buyerKey, "")
	err := run("127.0.0.1:0")
	if err == nil || err.Error() != missingCredentials {
		t.Fatal("missing credentials must prevent startup")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("created data prior to verifying configuration")
	}
}
