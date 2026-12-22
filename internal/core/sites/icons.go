package sites

import (
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

var siteIconMimes = map[string]string{
	".png":  "image/png",
	".svg":  "image/svg+xml",
	".webp": "image/webp",
	".jpg":  "image/jpeg",
	".gif":  "image/gif",
	".ico":  "image/x-icon",
}

// SiteIconsPathPrefix is the local route that serves profile site logos to the
// launcher page. The page receives short URLs instead of megabytes of base64,
// so the sites payload stays small even when the logo bundle is present.
const SiteIconsPathPrefix = "/site-icons/"

// SiteIconContentType returns the MIME type for a known site logo file name.
func SiteIconContentType(name string) string {
	return siteIconMimes[strings.ToLower(filepath.Ext(name))]
}

// loadSiteIcons maps the logo folder NetStar Shell keeps in the profile
// (site-icons/<host>.<ext>), the same files electron/site-icons.js reads, to
// local URLs. It never downloads anything and does not read the image files.
func loadSiteIcons(profileDir string) map[string]string {
	icons := map[string]string{}
	if profileDir == "" {
		return icons
	}
	dir := filepath.Join(profileDir, "site-icons")
	entries, err := os.ReadDir(dir)
	if err != nil {
		return icons
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		ext := strings.ToLower(filepath.Ext(name))
		if _, known := siteIconMimes[ext]; !known {
			continue
		}
		host := strings.ToLower(strings.TrimSuffix(name, filepath.Ext(name)))
		if host == "" {
			continue
		}
		if _, exists := icons[host]; exists {
			continue
		}
		icons[host] = SiteIconsPathPrefix + url.PathEscape(name)
	}
	return icons
}

// loadFavicons reads favicon-cache.json (the cache electron/icons-worker.js
// writes) into origin -> data URL. Older files hold the data URL directly;
// newer ones hold {icon, at}.
func loadFavicons(profileDir string) map[string]string {
	icons := map[string]string{}
	if profileDir == "" {
		return icons
	}
	saved, ok := storefile.ReadJSON(filepath.Join(profileDir, "favicon-cache.json"), nil).(map[string]any)
	if !ok {
		return icons
	}
	for key, value := range saved {
		origin := key
		if !strings.Contains(origin, "://") {
			origin = "https://" + origin
		}
		icon := ""
		switch entry := value.(type) {
		case string:
			if strings.HasPrefix(entry, "data:image/") {
				icon = entry
			}
		case map[string]any:
			if _, ok := entry["at"].(float64); ok {
				if text, ok := entry["icon"].(string); ok && strings.HasPrefix(text, "data:image/") {
					icon = text
				}
			}
		}
		if icon != "" {
			icons[origin] = icon
		}
	}
	return icons
}

// letterIcon matches favicons.letter / letterFor: the site's initial in a
// grey shade picked from its host, as a data URL SVG.
func letterIcon(rawURL, name string) string {
	host := hostnameOf(rawURL)
	text := strings.TrimSpace(name)
	if text == "" {
		text = host
	}
	if text == "" {
		text = "?"
	}
	initial := "?"
	if first, _ := utf8.DecodeRuneInString(text); first != utf8.RuneError || len(text) > 0 {
		initial = string(unicode.ToUpper(first))
	}
	seed := host
	if seed == "" {
		seed = text
	}
	hash := 0
	for _, r := range seed {
		code := int(r)
		if r > 0xFFFF {
			high, _ := utf16.EncodeRune(r)
			code = int(high)
		}
		hash = (hash*31 + code) % 360
	}
	shade := 18 + (hash % 12)
	svg := `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
		`<rect width="64" height="64" rx="16" fill="rgb(` + itoa(shade) + `,` + itoa(shade+2) + `,` + itoa(shade+5) + `)"/>` +
		`<text x="32" y="43" text-anchor="middle" font-family="Segoe UI, Inter, Arial, sans-serif" ` +
		`font-size="34" font-weight="600" fill="#f2f5f9">` + initial + `</text></svg>`
	return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}

// encodeURIComponent encodes text the way the JavaScript function does. The
// alphabet JavaScript leaves alone is kept; every other UTF-8 byte becomes
// %XX with upper-case digits.
func encodeURIComponent(text string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	b.Grow(len(text))
	for i := 0; i < len(text); i++ {
		c := text[i]
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
			c == '-' || c == '_' || c == '.' || c == '!' || c == '~' || c == '*' || c == '\'' || c == '(' || c == ')' {
			b.WriteByte(c)
			continue
		}
		b.WriteByte('%')
		b.WriteByte(hex[c>>4])
		b.WriteByte(hex[c&0x0F])
	}
	return b.String()
}
