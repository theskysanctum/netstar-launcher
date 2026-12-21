package sites

import (
	"errors"
	"net/url"
	"strconv"
	"strings"
)

// parsedURL is the part of a WHATWG URL the launcher uses: the address a site
// is saved under, its hostname and its origin.
type parsedURL struct {
	scheme      string
	user        *url.Userinfo
	hostname    string
	port        string
	path        string
	query       string
	fragment    string
	hasQuery    bool
	hasFragment bool
}

func isAlphaByte(c byte) bool {
	return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
}

func isDigitByte(c byte) bool {
	return c >= '0' && c <= '9'
}

// hasSchemeSlashes matches /^[a-z][a-z0-9+.-]*:\/\//i: an address that names
// its scheme gets no https:// put in front of it.
func hasSchemeSlashes(raw string) bool {
	if len(raw) == 0 || !isAlphaByte(raw[0]) {
		return false
	}
	i := 1
	for i < len(raw) {
		c := raw[i]
		if isAlphaByte(c) || isDigitByte(c) || c == '+' || c == '-' || c == '.' {
			i++
			continue
		}
		break
	}
	return strings.HasPrefix(raw[i:], "://")
}

func validScheme(scheme string) bool {
	if scheme == "" || !isAlphaByte(scheme[0]) {
		return false
	}
	for i := 1; i < len(scheme); i++ {
		c := scheme[i]
		if !isAlphaByte(c) && !isDigitByte(c) && c != '+' && c != '-' && c != '.' {
			return false
		}
	}
	return true
}

// parseInputURL is the rule apps.js uses: a missing scheme gets https://,
// then the address is read like new URL() reads it.
func parseInputURL(raw string) (*parsedURL, error) {
	candidate := raw
	if !hasSchemeSlashes(candidate) {
		candidate = "https://" + candidate
	}
	return parseURL(candidate)
}

// parseURL reads an absolute address like new URL(). The checks cover the
// cases where the browser's URL parser throws and Go's net/url is lenient.
func parseURL(raw string) (*parsedURL, error) {
	trimmed := strings.Trim(raw, " \t\n\r")
	if trimmed == "" {
		return nil, errors.New("empty address")
	}
	colon := strings.IndexByte(trimmed, ':')
	if colon <= 0 || !validScheme(trimmed[:colon]) {
		return nil, errors.New("missing scheme")
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return nil, err
	}
	scheme := strings.ToLower(trimmed[:colon])
	if u.Scheme == "" {
		return nil, errors.New("missing scheme")
	}
	out := &parsedURL{scheme: scheme, user: u.User}
	hierarchical := len(trimmed) > colon+2 && trimmed[colon+1:colon+3] == "//"
	if hierarchical {
		if u.Host == "" {
			return nil, errors.New("missing host")
		}
		hostname := strings.ToLower(u.Hostname())
		if hostname == "" {
			return nil, errors.New("missing host")
		}
		if strings.ContainsAny(hostname, " \t\n\r\\\"<>^`{|}%") {
			return nil, errors.New("invalid host")
		}
		port := u.Port()
		hostPart := u.Host
		if strings.HasPrefix(hostPart, "[") {
			// An IPv6 literal: its colons are part of the address, not a port.
		} else if i := strings.LastIndexByte(hostPart, ':'); i >= 0 && port == "" {
			// A colon that was not a number: new URL() throws for these.
			if rest := hostPart[i+1:]; rest != "" {
				return nil, errors.New("invalid port")
			}
		}
		if (scheme == "http" && port == "80") || (scheme == "https" && port == "443") {
			port = ""
		}
		if port != "" {
			n, err := strconv.Atoi(port)
			if err != nil || n < 1 || n > 65535 {
				return nil, errors.New("invalid port")
			}
		}
		out.hostname = hostname
		out.port = port
		p := u.EscapedPath()
		if p == "" {
			p = "/"
		}
		out.path = p
	} else {
		out.path = u.EscapedPath()
	}
	out.query = strings.ReplaceAll(u.RawQuery, " ", "%20")
	out.fragment = u.EscapedFragment()
	beforeFragment := trimmed
	if i := strings.IndexByte(beforeFragment, '#'); i >= 0 {
		beforeFragment = beforeFragment[:i]
	}
	out.hasQuery = strings.Contains(beforeFragment, "?")
	out.hasFragment = strings.Contains(trimmed, "#")
	return out, nil
}

// hostForURL writes the hostname, in brackets for an IPv6 address, with the
// port when one is kept.
func (p *parsedURL) hostForURL() string {
	host := p.hostname
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	if p.port != "" {
		host += ":" + p.port
	}
	return host
}

// String is the address new URL().toString() returns for an http(s) URL.
func (p *parsedURL) String() string {
	var b strings.Builder
	b.WriteString(p.scheme)
	b.WriteString("://")
	if p.user != nil {
		b.WriteString(p.user.String())
		b.WriteByte('@')
	}
	b.WriteString(p.hostForURL())
	b.WriteString(p.path)
	if p.hasQuery {
		b.WriteByte('?')
		b.WriteString(p.query)
	}
	if p.hasFragment {
		b.WriteByte('#')
		b.WriteString(p.fragment)
	}
	return b.String()
}

// canonicalURL matches apps.js canonicalUrl: the scheme, host without www.,
// path without trailing slashes, then search and hash when present.
func canonicalURL(raw string) (string, bool) {
	p, err := parseURL(raw)
	if err != nil {
		return "", false
	}
	host := strings.TrimPrefix(strings.ToLower(p.hostname), "www.")
	pathname := strings.TrimRight(p.path, "/")
	if pathname == "" {
		pathname = "/"
	}
	var b strings.Builder
	b.WriteString(p.scheme)
	b.WriteString("://")
	b.WriteString(host)
	if p.port != "" {
		b.WriteByte(':')
		b.WriteString(p.port)
	}
	b.WriteString(pathname)
	if p.query != "" {
		b.WriteByte('?')
		b.WriteString(p.query)
	}
	if p.fragment != "" {
		b.WriteByte('#')
		b.WriteString(p.fragment)
	}
	return b.String(), true
}

func sameURL(a, b string) bool {
	ca, okA := canonicalURL(a)
	cb, okB := canonicalURL(b)
	if okA && okB {
		return ca == cb
	}
	return a == b
}

// hostnameOf is new URL(url).hostname.toLowerCase(), or "" when it will not
// parse. Like the Electron icon lookups, it keeps a leading www.
func hostnameOf(raw string) string {
	p, err := parseURL(raw)
	if err != nil {
		return ""
	}
	return strings.ToLower(p.hostname)
}

// originOf is new URL(url).origin, or "" when it will not parse.
func originOf(raw string) string {
	p, err := parseURL(raw)
	if err != nil || p.hostname == "" {
		return ""
	}
	return p.scheme + "://" + p.hostForURL()
}

// fmhyHostOf matches hostOf in electron/fmhy-source.js: the mobile and old
// prefixes are ignored too, so a live row and a shipped row for one site are
// recognised as the same site.
func fmhyHostOf(raw string) string {
	p, err := parseURL(raw)
	if err != nil {
		return ""
	}
	host := strings.ToLower(p.hostname)
	if strings.HasPrefix(host, "www") {
		i := 3
		for i < len(host) && host[i] >= '0' && host[i] <= '9' {
			i++
		}
		if i < len(host) && host[i] == '.' {
			return host[i+1:]
		}
	}
	for _, prefix := range []string{"m", "mobile", "old", "new"} {
		if strings.HasPrefix(host, prefix+".") {
			return host[len(prefix)+1:]
		}
	}
	return host
}
