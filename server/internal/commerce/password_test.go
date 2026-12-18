package commerce

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"testing"
)

func TestIndependentPasswordSalts(t *testing.T) {
	p := rand.Text()
	x, err := NewPasswordVerifier(p)
	if err != nil {
		t.Fatal(err)
	}
	y, err := NewPasswordVerifier(p)
	if err != nil {
		t.Fatal(err)
	}
	salt, err := hex.DecodeString(x.salt)
	if err != nil || len(salt) < 16 || x.salt == y.salt || bytes.Equal(x.hash, y.hash) || len(x.hash) != 32 || !x.Matches(p) || y.Matches(rand.Text()) || (PasswordVerifier{}).Matches(p) {
		t.Fatal("salt or verifier failure")
	}
}
