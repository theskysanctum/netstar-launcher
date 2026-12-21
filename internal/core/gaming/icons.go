package gaming

import (
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf16"
)

// webIcons reads the icon caches the Electron shell already wrote in the
// profile folder and builds the same letter fallback the page draws for a site
// without an icon. Nothing here uses the network.
type webIcons struct {
	dir string

	favOnce sync.Once
	fav     map[string]string
}

func newWebIcons(profileDir string) *webIcons {
	return &webIcons{dir: profileDir}
}

type faviconEntry struct {
	Icon string `json:"icon"`
	At   int64  `json:"at"`
}

// loadFavicons reads favicon-cache.json once: origin -> {icon, at}. Only the
// data URLs are kept.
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

// favicon returns the cached icon for a site's origin, or "".
func (w *webIcons) favicon(rawURL string) string {
	origin := originOf(rawURL)
	if origin == "" {
		return ""
	}
	w.favOnce.Do(w.loadFavicons)
	return w.fav[origin]
}

// storeFavicon is the launcher's fallback mark: the cached favicon, then the
// site's initial in a grey shade.
func (w *webIcons) storeFavicon(rawURL, name string) string {
	if icon := w.favicon(rawURL); icon != "" {
		return icon
	}
	return letterIcon(name, rawURL)
}

// originOf returns scheme://host[:port], lower case, like new URL(url).origin.
func originOf(rawURL string) string {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	return strings.ToLower(u.Scheme) + "://" + strings.ToLower(u.Host)
}

// hostOf returns the lower-case host name, or "" when the address does not parse.
func hostOf(rawURL string) string {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Host == "" {
		return ""
	}
	return strings.ToLower(u.Hostname())
}

// letterIcon matches favicons.letter(url, name) in electron/favicons.js: the
// name's first letter on a dark plate tinted by the host name's hash.
func letterIcon(name, rawURL string) string {
	host := hostOf(rawURL)
	return letterFor(name, host)
}

// letterFor builds the same SVG data URL as favicons.letterFor.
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

// encodeURIComponent keeps the same bytes JavaScript's encodeURIComponent keeps
// and percent-encodes every other UTF-8 byte in upper-case hex.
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
