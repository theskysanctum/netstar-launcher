package games

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf16"
)

// webIcons reads the site logo folder and favicon cache the Electron shell
// keeps in the profile folder, and builds the same letter fallback the page
// draws for a site without an icon. Nothing here uses the network.
type webIcons struct {
	dir string

	favOnce sync.Once
	fav     map[string]string

	sitesOnce sync.Once
	sites     map[string]string
}

var iconMIME = map[string]string{
	".png":  "image/png",
	".svg":  "image/svg+xml",
	".webp": "image/webp",
	".jpg":  "image/jpeg",
	".gif":  "image/gif",
	".ico":  "image/x-icon",
}

func newWebIcons(profileDir string) *webIcons {
	return &webIcons{dir: profileDir}
}

type faviconEntry struct {
	Icon string `json:"icon"`
	At   int64  `json:"at"`
}

func (w *webIcons) loadFavicons() {
	w.fav = map[string]string{}
	data, err := os.ReadFile(filepath.Join(w.dir, "favicon-cache.json"))
	if err != nil || len(data) == 0 {
		return
	}
	var raw map[string]faviconEntry
	if json.Unmarshal(data, &raw) != nil {
		return
	}
	for origin, entry := range raw {
		if strings.HasPrefix(entry.Icon, "data:image/") {
			w.fav[origin] = entry.Icon
		}
	}
}

// loadSiteIcons reads profile/site-icons/<host>.<ext> files, one logo per host.
func (w *webIcons) loadSiteIcons() {
	w.sites = map[string]string{}
	items, err := os.ReadDir(filepath.Join(w.dir, "site-icons"))
	if err != nil {
		return
	}
	for _, item := range items {
		if item.IsDir() {
			continue
		}
		ext := strings.ToLower(filepath.Ext(item.Name()))
		mime, ok := iconMIME[ext]
		if !ok {
			continue
		}
		host := strings.ToLower(strings.TrimSuffix(item.Name(), filepath.Ext(item.Name())))
		if host == "" {
			continue
		}
		if _, seen := w.sites[host]; seen {
			continue
		}
		bytes, err := os.ReadFile(filepath.Join(w.dir, "site-icons", item.Name()))
		if err != nil {
			continue
		}
		w.sites[host] = "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(bytes)
	}
}

func (w *webIcons) favicon(rawURL string) string {
	origin := originOf(rawURL)
	if origin == "" {
		return ""
	}
	w.favOnce.Do(w.loadFavicons)
	return w.fav[origin]
}

func (w *webIcons) siteIcon(rawURL string) string {
	host := hostOf(rawURL)
	if host == "" {
		return ""
	}
	w.sitesOnce.Do(w.loadSiteIcons)
	return w.sites[host]
}

func originOf(rawURL string) string {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	return strings.ToLower(u.Scheme) + "://" + strings.ToLower(u.Host)
}

func hostOf(rawURL string) string {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Host == "" {
		return ""
	}
	return strings.ToLower(u.Hostname())
}

// letterIcon matches favicons.letter(url, name) in electron/favicons.js.
func letterIcon(name, rawURL string) string {
	return letterFor(name, hostOf(rawURL))
}

func letterFor(label, seed string) string {
	text := strings.TrimSpace(label)
	if text == "" {
		text = "?"
	}
	initial := strings.ToUpper(firstRune(text))
	if seed == "" {
		seed = text
	}
	hash := 0
	for _, unit := range utf16.Encode([]rune(seed)) {
		hash = (hash*31 + int(unit)) % 360
	}
	shade := 18 + (hash % 12)
	svg := fmt.Sprintf(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`+
			`<rect width="64" height="64" rx="16" fill="rgb(%d,%d,%d)"/>`+
			`<text x="32" y="43" text-anchor="middle" font-family="Segoe UI, Inter, Arial, sans-serif" `+
			`font-size="34" font-weight="600" fill="#f2f5f9">%s</text></svg>`,
		shade, shade+2, shade+5, initial,
	)
	return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
}

func firstRune(text string) string {
	for _, r := range text {
		return string(r)
	}
	return "?"
}

func encodeURIComponent(text string) string {
	const unreserved = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()"
	var out strings.Builder
	for i := 0; i < len(text); i++ {
		c := text[i]
		if strings.IndexByte(unreserved, c) >= 0 {
			out.WriteByte(c)
		} else {
			fmt.Fprintf(&out, "%%%02X", c)
		}
	}
	return out.String()
}
