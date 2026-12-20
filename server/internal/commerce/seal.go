package commerce

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
)

const (
	snapshotSecret   = "CAFE_SNAPSHOT_KEY"
	snapshotKeyBytes = 32
	snapshotHeader   = "YUROAST/snapshot/v1\n"
)

var errSnapshotKey = errors.New("encrypted snapshots require a base64-encoded 32-byte " + snapshotSecret)

// A snapshot key is distinct from any payment or authentication key.
// Keep the cipher for this process, never put the key alongside the data.
func snapshotCipher(path string) (cipher.AEAD, error) {
	if path == "" {
		return nil, nil
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(os.Getenv(snapshotSecret))
	defer clear(raw)
	if err != nil || len(raw) != snapshotKeyBytes {
		return nil, errSnapshotKey
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return nil, errSnapshotKey
	}
	return cipher.NewGCM(block)
}

func sealedSnapshot[T state | KnowledgeArticle](aead cipher.AEAD, data T) ([]byte, error) {
	if aead == nil {
		return nil, errSnapshotKey
	}
	plain, err := json.Marshal(data)
	if err != nil {
		return nil, errSnapshot
	}
	defer clear(plain)
	nonce := make([]byte, aead.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return nil, err
	}
	header := []byte(snapshotHeader)
	encrypted := aead.Seal(nil, nonce, plain, header)
	return append(append(header, nonce...), encrypted...), nil
}

func openSnapshot(aead cipher.AEAD, raw []byte) ([]byte, error) {
	header := []byte(snapshotHeader)
	if aead == nil || !bytes.HasPrefix(raw, header) {
		return nil, errSnapshot
	}
	raw = raw[len(header):]
	n := aead.NonceSize()
	if len(raw) < n+aead.Overhead() {
		return nil, errSnapshot
	}
	plain, err := aead.Open(nil, raw[:n], raw[n:], header)
	if err != nil {
		return nil, errSnapshot
	}
	return plain, nil
}
