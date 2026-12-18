package commerce

import (
	"strings"
	"unicode"
)

// GB 32100 uses the same checksum for companies and sole proprietors.
const (
	creditAlphabet  = "0123456789ABCDEFGHJKLMNPQRTUWXY"
	creditLength    = 18
	fullWidthOffset = 'Ａ' - 'A'
	weightBase      = 3
)

// NormalizeCreditCode folds full-width ASCII without accepting Unicode look-alikes.
func NormalizeCreditCode(raw string) (string, bool) {
	code := strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return -1
		}
		if r >= '！' && r <= '～' {
			r -= fullWidthOffset
		}
		if r >= 'a' && r <= 'z' {
			r -= 'a' - 'A'
		}
		return r
	}, raw)
	if len(code) != creditLength {
		return "", false
	}
	const base = len(creditAlphabet)
	sum, weight := 0, 1
	for i := 0; i < creditLength-1; i++ {
		digit := strings.IndexByte(creditAlphabet, code[i])
		if digit < 0 {
			return "", false
		}
		sum += digit * weight
		weight = weight * weightBase % base
	}
	if code[creditLength-1] != creditAlphabet[(base-sum%base)%base] {
		return "", false
	}
	return code, true
}
