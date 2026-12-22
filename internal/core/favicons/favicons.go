// Package favicons fetches a website's own icon and keeps it in
// favicon-cache.json as a data URL. It is the Go port of electron/favicons.js
// and electron/icons-worker.js, folded into one in-process worker: the
// launcher never waits on the network for an icon, and icons older than a week
// are fetched again behind the page.
package favicons

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

const (
	ttl          = 7 * 24 * time.Hour
	fetchTimeout = 2500 * time.Millisecond
	maxBytes     = 512 * 1024
	maxHTML      = 400 * 1024
	batchSize    = 6
	batchPause   = 140 * time.Millisecond
	minSide      = 48
)

type cacheEntry struct {
	Icon string
	At   int64
}

// Store is the icon cache and its fetch worker. All access is guarded.
type Store struct {
	path string

	mu        sync.Mutex
	loaded    bool
	cache     map[string]cacheEntry
	listeners []func(origin, icon string)

	queue   []string
	queued  map[string]bool
	asked   map[string]bool
	wake    chan struct{}
	started bool
	dirty   bool

	client *http.Client
	now    func() time.Time
	ttl    time.Duration
}

// New returns the favicon store for a profile folder.
func New(profileDir string) *Store {
	path := ""
	if profileDir != "" {
		path = filepath.Join(profileDir, "favicon-cache.json")
	}
	return &Store{
		path:   path,
		cache:  map[string]cacheEntry{},
		queued: map[string]bool{},
		asked:  map[string]bool{},
		wake:   make(chan struct{}, 1),
		client: &http.Client{Timeout: fetchTimeout},
		now:    time.Now,
		ttl:    ttl,
	}
}

// OnChange adds a listener called with the origin and data URL after a newly
// fetched icon is stored. A listener runs on the worker goroutine.
func (s *Store) OnChange(callback func(origin, icon string)) {
	if callback == nil {
		return
	}
	s.mu.Lock()
	s.listeners = append(s.listeners, callback)
	s.mu.Unlock()
}

func originOf(rawURL string) string {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return ""
	}
	return scheme + "://" + strings.ToLower(u.Host)
}

func hostOfOrigin(origin string) string {
	u, err := url.Parse(origin)
	if err != nil {
		return ""
	}
	return strings.ToLower(u.Hostname())
}

func (s *Store) ensureLoadedLocked() {
	if s.loaded {
		return
	}
	s.loaded = true
	if s.path == "" {
		return
	}
	raw, ok := storefile.ReadJSON(s.path, nil).(map[string]any)
	if !ok {
		return
	}
	for key, value := range raw {
		origin := key
		if !strings.Contains(origin, "://") {
			origin = "https://" + origin
		}
		switch entry := value.(type) {
		case string:
			if strings.HasPrefix(entry, "data:image/") {
				s.cache[origin] = cacheEntry{Icon: entry, At: 0}
			}
		case map[string]any:
			at, hasAt := entry["at"].(float64)
			if !hasAt {
				continue
			}
			icon := ""
			if text, ok := entry["icon"].(string); ok && strings.HasPrefix(text, "data:image/") {
				icon = text
			}
			s.cache[origin] = cacheEntry{Icon: icon, At: int64(at)}
		}
	}
}

// Peek returns the cached icon for a site's origin, or "". It never touches
// the network.
func (s *Store) Peek(rawURL string) string {
	origin := originOf(rawURL)
	if origin == "" {
		return ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLoadedLocked()
	return s.cache[origin].Icon
}

// Refresh asks for the site's icon when it has none or it is old. It returns
// at once; the worker fetches a few at a time and keeps to its own pace.
func (s *Store) Refresh(rawURL string) {
	origin := originOf(rawURL)
	if origin == "" {
		return
	}
	s.mu.Lock()
	s.ensureLoadedLocked()
	if s.queued[origin] || s.asked[origin] || !s.staleLocked(origin) {
		s.mu.Unlock()
		return
	}
	s.asked[origin] = true
	s.queued[origin] = true
	s.queue = append(s.queue, origin)
	if !s.started {
		s.started = true
		go s.work()
	}
	s.mu.Unlock()
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// RefreshMany asks for many sites' icons.
func (s *Store) RefreshMany(urls []string) {
	for _, rawURL := range urls {
		s.Refresh(rawURL)
	}
}

func (s *Store) staleLocked(origin string) bool {
	entry, ok := s.cache[origin]
	if !ok {
		return true
	}
	if entry.Icon != "" && tooSmall(entry.Icon) {
		return true
	}
	return s.now().UnixMilli()-entry.At > s.ttl.Milliseconds()
}

func (s *Store) work() {
	for {
		s.mu.Lock()
		if len(s.queue) == 0 {
			if s.dirty {
				s.saveLocked()
			}
			s.mu.Unlock()
			<-s.wake
			continue
		}
		end := batchSize
		if end > len(s.queue) {
			end = len(s.queue)
		}
		batch := append([]string(nil), s.queue[:end]...)
		s.queue = s.queue[end:]
		for _, origin := range batch {
			delete(s.queued, origin)
		}
		s.mu.Unlock()

		var wg sync.WaitGroup
		for _, origin := range batch {
			wg.Add(1)
			go func(target string) {
				defer wg.Done()
				s.fetchOrigin(target)
			}(origin)
		}
		wg.Wait()

		s.mu.Lock()
		more := len(s.queue) > 0
		s.mu.Unlock()
		if more {
			time.Sleep(batchPause)
		}
	}
}

func (s *Store) saveLocked() {
	s.dirty = false
	if s.path == "" {
		return
	}
	data := make(map[string]any, len(s.cache))
	for origin, entry := range s.cache {
		data[origin] = map[string]any{"icon": entry.Icon, "at": entry.At}
	}
	_ = storefile.WriteJSON(s.path, data, false)
}

func (s *Store) fetchOrigin(origin string) {
	s.mu.Lock()
	s.ensureLoadedLocked()
	previous := s.cache[origin].Icon
	s.mu.Unlock()

	icon := s.fetchIcon(origin)
	if icon == "" {
		icon = previous
	}
	at := s.now().UnixMilli()

	s.mu.Lock()
	s.cache[origin] = cacheEntry{Icon: icon, At: at}
	s.dirty = true
	var callbacks []func(string, string)
	if icon != "" && icon != previous {
		callbacks = append(callbacks, s.listeners...)
	}
	s.mu.Unlock()

	for _, callback := range callbacks {
		callback(origin, icon)
	}
}

// download fetches one image address and returns it as a data URL, or "".
func (s *Store) download(rawURL string) string {
	ctx, cancel := context.WithTimeout(context.Background(), fetchTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return ""
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 32<<10))
		return ""
	}
	kind := strings.ToLower(strings.TrimSpace(strings.Split(resp.Header.Get("Content-Type"), ";")[0]))
	if !strings.HasPrefix(kind, "image/") {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 32<<10))
		return ""
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil || len(data) == 0 || len(data) > maxBytes {
		return ""
	}
	icon := "data:" + kind + ";base64," + base64.StdEncoding.EncodeToString(data)
	if tooSmall(icon) {
		return ""
	}
	return icon
}

type iconSize struct {
	width  int
	height int
}

var dataURLPattern = regexp.MustCompile(`(?s)^data:([^;,]+);base64,(.*)$`)

// sizeOf reads the width and height an icon file declares in its own header.
// It returns nil when the format is not one read here, which is not a reason
// to turn the icon down.
func sizeOf(dataURL string) *iconSize {
	match := dataURLPattern.FindStringSubmatch(dataURL)
	if match == nil {
		return nil
	}
	kind := strings.ToLower(match[1])
	if strings.Contains(kind, "svg") {
		return &iconSize{width: 1024, height: 1024}
	}
	buf, err := base64.StdEncoding.DecodeString(match[2])
	if err != nil || len(buf) < 24 {
		return nil
	}
	// PNG: the IHDR chunk holds both sides as 32-bit big-endian numbers.
	if buf[0] == 0x89 && string(buf[1:4]) == "PNG" {
		return &iconSize{
			width:  int(binary.BigEndian.Uint32(buf[16:20])),
			height: int(binary.BigEndian.Uint32(buf[20:24])),
		}
	}
	// GIF: the logical screen size, 16-bit little-endian.
	if string(buf[0:3]) == "GIF" {
		return &iconSize{
			width:  int(binary.LittleEndian.Uint16(buf[6:8])),
			height: int(binary.LittleEndian.Uint16(buf[8:10])),
		}
	}
	// ICO: one entry per size, and the largest is the one worth having. A zero
	// side means 256.
	if buf[0] == 0 && buf[1] == 0 && buf[2] == 1 && buf[3] == 0 {
		count := int(binary.LittleEndian.Uint16(buf[4:6]))
		best := 0
		for index := 0; index < count; index++ {
			at := 6 + index*16
			if at+2 > len(buf) {
				break
			}
			w, h := int(buf[at]), int(buf[at+1])
			if w == 0 {
				w = 256
			}
			if h == 0 {
				h = 256
			}
			if w > best {
				best = w
			}
			if h > best {
				best = h
			}
		}
		if best > 0 {
			return &iconSize{width: best, height: best}
		}
		return nil
	}
	// JPEG: walk the markers to the frame header, which carries the size.
	if buf[0] == 0xff && buf[1] == 0xd8 {
		at := 2
		for at+9 <= len(buf) {
			if buf[at] != 0xff {
				at++
				continue
			}
			marker := buf[at+1]
			if marker == 0xd8 || marker == 0x01 || (marker >= 0xd0 && marker <= 0xd7) {
				at += 2
				continue
			}
			if at+4 > len(buf) {
				return nil
			}
			length := int(binary.BigEndian.Uint16(buf[at+2 : at+4]))
			if marker >= 0xc0 && marker <= 0xcf && marker != 0xc4 && marker != 0xc8 && marker != 0xcc {
				return &iconSize{
					height: int(binary.BigEndian.Uint16(buf[at+5 : at+7])),
					width:  int(binary.BigEndian.Uint16(buf[at+7 : at+9])),
				}
			}
			if length < 2 {
				return nil
			}
			at += 2 + length
		}
	}
	return nil
}

// tooSmall reports whether an icon is too small to draw sharp. An icon whose
// size cannot be read is kept: a guess against it would throw away good art.
func tooSmall(dataURL string) bool {
	size := sizeOf(dataURL)
	if size == nil {
		return false
	}
	w, h := size.width, size.height
	if h > w {
		w = h
	}
	return w < minSide
}

var (
	linkTagPattern = regexp.MustCompile(`(?is)<link\b[^>]*>`)
	relPattern     = regexp.MustCompile(`(?i)\brel\s*=\s*["']?([^"'>]+)["']?`)
	hrefPattern    = regexp.MustCompile(`(?i)\bhref\s*=\s*["']([^"']+)["']`)
	sizesPattern   = regexp.MustCompile(`(?i)\bsizes\s*=\s*["']?([^"'>]+)["']?`)
	sizeToken      = regexp.MustCompile(`(?i)^(\d+)x(\d+)$`)
	svgHrefPattern = regexp.MustCompile(`(?i)\.svg(?:[?#]|$)`)
	iconRelPattern = regexp.MustCompile(`(?i)\bicon\b`)
)

type hrefCandidate struct {
	href  string
	score int
}

// iconFromPage reads the icon a page points at itself: <link rel="icon">,
// "shortcut icon", apple-touch-icon, in whatever form.
func (s *Store) iconFromPage(origin string) string {
	ctx, cancel := context.WithTimeout(context.Background(), fetchTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, origin+"/", nil)
	if err != nil {
		return ""
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 32<<10))
		return ""
	}
	kind := strings.ToLower(resp.Header.Get("Content-Type"))
	if kind != "" && !strings.Contains(kind, "html") {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 32<<10))
		return ""
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxHTML))
	if err != nil || len(body) == 0 {
		return ""
	}
	html := string(body)
	base, baseErr := url.Parse(origin + "/")
	if baseErr != nil {
		return ""
	}

	hrefs := make([]hrefCandidate, 0)
	for _, tag := range linkTagPattern.FindAllString(html, -1) {
		relMatch := relPattern.FindStringSubmatch(tag)
		rel := ""
		if relMatch != nil {
			rel = relMatch[1]
		}
		if !iconRelPattern.MatchString(rel) && !strings.Contains(strings.ToLower(rel), "apple-touch-icon") {
			continue
		}
		hrefMatch := hrefPattern.FindStringSubmatch(tag)
		if hrefMatch == nil || hrefMatch[1] == "" {
			continue
		}
		href := hrefMatch[1]
		score := 0
		lowerRel := strings.ToLower(rel)
		if strings.Contains(lowerRel, "apple-touch-icon") {
			score += 1000
		}
		if sizesMatch := sizesPattern.FindStringSubmatch(tag); sizesMatch != nil {
			for _, one := range strings.Fields(sizesMatch[1]) {
				if size := sizeToken.FindStringSubmatch(one); size != nil {
					if width, err := strconv.Atoi(size[1]); err == nil && width > score {
						score = width
					}
				}
			}
		}
		if svgHrefPattern.MatchString(href) {
			score += 500
		}
		if strings.Contains(lowerRel, "mask-icon") {
			score -= 2000
		}
		ref, err := url.Parse(strings.TrimSpace(href))
		if err != nil {
			continue
		}
		resolved := base.ResolveReference(ref)
		if resolved.Scheme != "http" && resolved.Scheme != "https" {
			continue
		}
		hrefs = append(hrefs, hrefCandidate{href: resolved.String(), score: score})
	}
	sort.SliceStable(hrefs, func(i, j int) bool { return hrefs[i].score > hrefs[j].score })
	if len(hrefs) > 6 {
		hrefs = hrefs[:6]
	}
	for _, candidate := range hrefs {
		if icon := s.download(candidate.href); icon != "" {
			return icon
		}
	}
	return ""
}

// fetchIcon tries the well-known address first, then what the page declares,
// then the usual alternatives, and only then the third-party services.
func (s *Store) fetchIcon(origin string) string {
	if direct := s.download(origin + "/favicon.ico"); direct != "" {
		return direct
	}
	if declared := s.iconFromPage(origin); declared != "" {
		return declared
	}
	for _, name := range []string{"/apple-touch-icon.png", "/favicon.png", "/favicon.svg"} {
		if icon := s.download(origin + name); icon != "" {
			return icon
		}
	}
	host := hostOfOrigin(origin)
	if host == "" {
		return ""
	}
	var google, duck string
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		google = s.download("https://www.google.com/s2/favicons?sz=128&domain=" + url.QueryEscape(host))
	}()
	go func() {
		defer wg.Done()
		duck = s.download("https://icons.duckduckgo.com/ip3/" + url.PathEscape(host) + ".ico")
	}()
	wg.Wait()
	if google != "" {
		return google
	}
	return duck
}
