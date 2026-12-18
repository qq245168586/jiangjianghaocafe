package commerce

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

const testKeyEnv = "CAFE_SNAPSHOT_KEY"

func randomKey(t *testing.T) string {
	t.Helper()
	var k [32]byte
	if _, err := rand.Read(k[:]); err != nil {
		t.Fatal(err)
	}
	return base64.StdEncoding.EncodeToString(k[:])
}

func TestSnapshotRequiresExternalKey(t *testing.T) {
	for _, invalid := range []string{"", "invalid", base64.StdEncoding.EncodeToString(make([]byte, 16))} {
		t.Setenv(testKeyEnv, invalid)
		path := filepath.Join(t.TempDir(), "local.enc")
		if _, err := OpenDemo(path); err == nil {
			t.Error("disk persistence accepted without valid key")
		}
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Error("wrote a file before checking key")
		}
		if _, err := OpenDemo(""); err != nil {
			t.Fatal("memory mode must not require a key")
		}
	}
}

func TestSnapshotAuthenticatedRecovery(t *testing.T) {
	path := filepath.Join(t.TempDir(), "db", "state.enc")
	key := randomKey(t)
	t.Setenv(testKeyEnv, key)
	s, err := OpenDemo(path)
	if err != nil {
		t.Fatal(err)
	}
	c, _ := s.Customer(s.data.Users[BuyerID])
	first, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if json.Valid(first) || bytes.Contains(first, []byte(c.Phone)) || bytes.Contains(first, []byte(c.Address)) || bytes.Contains(first, []byte(key)) {
		t.Fatal("sensitive snapshot data readable")
	}
	if err := s.save(s.data); err != nil {
		t.Fatal(err)
	}
	second, err := os.ReadFile(path)
	if err != nil || bytes.Equal(first, second) {
		t.Fatal("reused nonce")
	}
	if reopened, err := OpenDemo(path); err != nil || reopened.data.Customers[c.ID] != c {
		t.Fatal("recovery failed")
	}
	t.Setenv(testKeyEnv, randomKey(t))
	if _, err := OpenDemo(path); err == nil {
		t.Fatal("wrong key accepted")
	}
	t.Setenv(testKeyEnv, key)
	plain, _ := json.Marshal(s.data)
	edited := bytes.Clone(second)
	edited[len(edited)-1] ^= 1
	for _, b := range [][]byte{plain, edited, second[:10], second[:len(second)-1]} {
		if err := os.WriteFile(path, b, 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := OpenDemo(path); err == nil {
			t.Fatal("unauthenticated data accepted")
		}
		if disk, _ := os.ReadFile(path); !bytes.Equal(disk, b) {
			t.Fatal("unexpected overwrite after failed decryption")
		}
	}
}
