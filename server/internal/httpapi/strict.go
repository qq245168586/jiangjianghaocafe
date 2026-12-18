package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"reflect"
	"strings"
	"unicode/utf8"
)

// The normal JSON decoder deliberately tolerates duplicate and case-insensitive
// keys. Validate the token stream against the command's own tags before binding.
// Only supported command shapes are accepted; a null is never a default value.
func canonicalCommand[T any](raw []byte) bool {
	if !utf8.Valid(raw) {
		return false
	}
	tokens := json.NewDecoder(bytes.NewReader(raw))
	tokens.UseNumber()
	if !consume(tokens, reflect.TypeFor[T]()) {
		return false
	}
	_, err := tokens.Token()
	return err == io.EOF
}

func consume(dec *json.Decoder, typ reflect.Type) bool {
	token, err := dec.Token()
	if err != nil || token == nil {
		return false
	}
	switch typ.Kind() {
	case reflect.Struct:
		if token != json.Delim('{') {
			return false
		}
		required := make(map[string]bool)
		allowed := make(map[string]reflect.Type, typ.NumField())
		for i := 0; i < typ.NumField(); i++ {
			f := typ.Field(i)
			key, _, _ := strings.Cut(f.Tag.Get("json"), ",")
			if key != "" && key != "-" {
				allowed[key] = f.Type
				if !strings.Contains(f.Tag.Get("json"), ",omitempty") {
					required[key] = true
				}
			}
		}
		for dec.More() {
			k, err := dec.Token()
			key, ok := k.(string)
			field, found := allowed[key]
			if err != nil || !ok || !found || !consume(dec, field) {
				return false
			}
			delete(allowed, key)
			delete(required, key)
		}
		close, err := dec.Token()
		return len(required) == 0 && err == nil && close == json.Delim('}')
	case reflect.Slice:
		if token != json.Delim('[') {
			return false
		}
		for dec.More() {
			if !consume(dec, typ.Elem()) {
				return false
			}
		}
		close, err := dec.Token()
		return err == nil && close == json.Delim(']')
	case reflect.Bool:
		_, ok := token.(bool)
		return ok
	case reflect.String:
		_, ok := token.(string)
		return ok
	case reflect.Int, reflect.Int64:
		_, ok := token.(json.Number)
		return ok
	default:
		return false
	}
}
