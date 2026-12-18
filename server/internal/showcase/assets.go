// Package showcase supplies only the sample products used by private staging.
package showcase

import (
	"embed"
	"path"
	"strings"
)

//go:embed images/*.png
var assets embed.FS

// The embedded files are the initial contents of the staging media table.
func Images() (map[string][]byte, error) {
	rows, err := assets.ReadDir("images")
	if err != nil {
		return nil, err
	}
	out := make(map[string][]byte, len(rows))
	for _, entry := range rows {
		name := entry.Name()
		b, err := assets.ReadFile(path.Join("images", name))
		if err != nil {
			return nil, err
		}
		out[strings.TrimSuffix(name, ".png")] = b
	}
	return out, nil
}
