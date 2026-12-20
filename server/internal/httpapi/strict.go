package httpapi

import "yuroast.local/server/internal/strictjson"

func canonicalCommand[T any](raw []byte) bool { return strictjson.Valid[T](raw) }
