package httpapi

import (
	"bytes"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path"
	"regexp"
	"strings"

	"yuroast.local/server/internal/commerce"
)

const (
	adminPrefix  = "/admin/"
	adminIndex   = "index.html"
	productMedia = "/media/products/"
	pngSuffix    = ".png"
	assetDir     = "assets"
	stagingCSP   = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
)

func stagingOrigin(r *http.Request, port string) bool {
	if r.Host != net.JoinHostPort(localName, port) && r.Host != net.JoinHostPort(ipv4Loopback, port) {
		return false
	}
	if r.Header.Get("Sec-Fetch-Site") == "cross-site" {
		return false
	}
	return len(r.Header.Values(originHeader)) == 0 || r.Header.Get(originHeader) == scheme+"://"+r.Host
}

type webFile struct {
	media string
	data  []byte
}

var (
	assetName     = regexp.MustCompile(`^[a-zA-Z0-9_][a-zA-Z0-9_-]*\.(js|css|svg)$`)
	assetType     = map[string]string{".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml"}
	invalidBundle = errors.New("invalid management bundle")
)

// Snapshot only approved regular files at startup. HTTP requests never touch
// the filesystem, follow links or list directories.
func readWebFile(root *os.Root, name, media string) (webFile, error) {
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() {
		return webFile{}, invalidBundle
	}
	f, err := root.Open(name)
	if err != nil {
		return webFile{}, err
	}
	defer f.Close()
	current, err := f.Stat()
	if err != nil || !os.SameFile(info, current) {
		return webFile{}, invalidBundle
	}
	data, err := io.ReadAll(f)
	if err != nil {
		return webFile{}, err
	}
	if len(data) == 0 || bytes.Contains(data, []byte("sourceMappingURL=")) {
		return webFile{}, invalidBundle
	}
	return webFile{media: media, data: data}, nil
}

func loadSite(dir string) (map[string]webFile, error) {
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() {
		return nil, invalidBundle
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	index, err := readWebFile(root, adminIndex, "text/html; charset=utf-8")
	if err != nil {
		return nil, err
	}
	files := map[string]webFile{adminPrefix: index, adminPrefix + adminIndex: index}
	sub, err := root.Lstat(assetDir)
	if err != nil || !sub.IsDir() {
		return nil, invalidBundle
	}
	assets, err := root.Open(assetDir)
	if err != nil {
		return nil, err
	}
	defer assets.Close()
	entries, err := assets.ReadDir(-1)
	if err != nil {
		return nil, err
	}
	for _, entry := range entries {
		if !entry.Type().IsRegular() || !assetName.MatchString(entry.Name()) {
			continue
		}
		name := path.Join(assetDir, entry.Name())
		file, err := readWebFile(root, name, assetType[path.Ext(name)])
		if err != nil {
			return nil, err
		}
		files[adminPrefix+name] = file
	}
	return files, nil
}

// NewStaging omits the development guest, callback verifier and any lab routes.
func NewStaging(service *commerce.Service, c Credentials, port, dir string) (http.Handler, error) {
	if port == "" {
		return nil, invalidBundle
	}
	files, err := loadSite(dir)
	if err != nil {
		return nil, err
	}
	a, err := newAPI(service, c)
	if err != nil {
		return nil, err
	}
	a.sameOrigin = true
	site := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", stagingCSP)
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		p := r.URL.Path
		if r.URL.RawPath != "" || strings.ContainsAny(p, "%\\") || (p != adminPrefix && p != path.Clean(p)) {
			reply(w, nil, commerce.NotFound)
			return
		}
		if p == healthPath || strings.HasPrefix(p, version+"/") || strings.HasPrefix(p, mockStorage) || strings.HasPrefix(p, exportDownload) {
			a.mux.ServeHTTP(w, r)
			return
		}
		if strings.HasPrefix(p, productMedia) && strings.HasSuffix(p, pngSuffix) {
			r.Pattern = productMedia + "{id}" + pngSuffix
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				w.Header().Set("Allow", "GET, HEAD")
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			id := strings.TrimSuffix(strings.TrimPrefix(p, productMedia), pngSuffix)
			data, found := service.ProductImage(id)
			if !found {
				reply(w, nil, commerce.NotFound)
				return
			}
			w.Header().Set(contentType, "image/png")
			if r.Method == http.MethodGet {
				_, _ = w.Write(data)
			}
			return
		}
		if p == strings.TrimSuffix(adminPrefix, "/") {
			r.Pattern = adminPrefix
			http.Redirect(w, r, adminPrefix, http.StatusPermanentRedirect)
			return
		}
		file, ok := files[p]
		if !ok {
			reply(w, nil, commerce.NotFound)
			return
		}
		r.Pattern = adminPrefix + "{asset}"
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set(contentType, file.media)
		if r.Method == http.MethodGet {
			_, _ = w.Write(file.data)
		}
	})
	return localOnly(site, port), nil
}
