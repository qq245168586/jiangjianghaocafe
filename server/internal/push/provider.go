// Package push defines the delivery boundary. It never receives an order,
// customer record, account ID, payment information or an authentication grant.
package push

import (
	"context"
	"encoding/hex"
)

const (
	IOS           = "IOS"
	Android       = "ANDROID"
	Harmony       = "HARMONY"
	MaxTokenBytes = 4096
)

type Result uint8

const (
	Discard Result = iota
	Delivered
	InvalidDevice
	Retry
	Throttled
	ServerUnavailable
)

type Provider interface {
	Send(ctx context.Context, deviceToken, messageID string) Result
}

// APNs tokens are opaque, variable-length bytes represented by hex on the wire.
// Never allow a token to introduce a path separator, query or fragment.
func ValidAPNSToken(token string) bool {
	if token == "" || len(token) > MaxTokenBytes {
		return false
	}
	_, err := hex.DecodeString(token)
	return err == nil
}
