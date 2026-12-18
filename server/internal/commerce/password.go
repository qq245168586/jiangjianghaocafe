package commerce

import (
	"crypto/pbkdf2"
	"crypto/sha256"
	"crypto/subtle"
)

// PasswordVerifier is shared by operator-configured test accounts and employees.
// Keep the same salt encoding and work factor as existing employee snapshots.
type PasswordVerifier struct {
	salt string
	hash []byte
}

const passwordRounds = 600_000

func derivePassword(password, salt string) ([]byte, error) {
	return pbkdf2.Key(sha256.New, password, []byte(salt), passwordRounds, sha256.Size)
}
func NewPasswordVerifier(password string) (PasswordVerifier, error) {
	salt := newID()
	hash, err := derivePassword(password, salt)
	if err != nil {
		return PasswordVerifier{}, InternalError
	}
	return PasswordVerifier{salt: salt, hash: hash}, nil
}
func (v PasswordVerifier) Matches(password string) bool {
	if v.salt == "" || len(v.hash) != sha256.Size {
		return false
	}
	actual, err := derivePassword(password, v.salt)
	defer clear(actual)
	return err == nil && subtle.ConstantTimeCompare(v.hash, actual) == 1
}
