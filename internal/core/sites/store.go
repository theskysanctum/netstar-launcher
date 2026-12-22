package sites

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"path/filepath"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/favicons"
	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

const (
	storeFileName = "apps.json"
	liveFileName  = "fmhy-sites.json"
	// The live FMHY harvest replaces the shipped one only when it is at least
	// this long; a shorter file is a broken read (see electron/fmhy-live.js).
	liveMinimum = 500
)

// storedEntry is one entry in apps.json, in the shape electron/apps.js
// siteEntry writes.
type storedEntry struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	URL      string `json:"url"`
	Icon     string `json:"icon"`
	Section  string `json:"section"`
	Category string `json:"category"`
	Kind     string `json:"kind"`
	Tier     string `json:"tier"`
	Type     string `json:"type"`
}

type liveCache struct {
	rows  []Site
	sorts map[string][]Sort
	at    string
}

// Service serves the site catalogs and the user's apps.json store.
type Service struct {
	d       *deps.Deps
	catalog catalog

	defaultList []Site
	adultHosts  map[string]struct{}
	marks       map[string]string

	mu         sync.Mutex
	liveLoaded bool
	live       *liveCache
	lastGate   bool

	iconsOnce sync.Once
	siteIcons map[string]string
	favicons  map[string]string
	favStore  *favicons.Store

	// OnSitesReload is called with the fresh sites payload when a live FMHY
	// refresh changes the list.
	OnSitesReload func(map[string]any)
	// OnSitesChanged is called with the fresh sites payload when a fetched
	// site icon or a logo from the bundle arrives.
	OnSitesChanged func(map[string]any)

	// httpClient, fmhySource and refreshMu are for tests: they let a test
	// point the FMHY read at a local server and serialize refreshes.
	httpClient *http.Client
	fmhySource string
	refreshMu  sync.Mutex
}

// New returns the sites service for the profile folder in d.
func New(d *deps.Deps) *Service {
	var dd deps.Deps
	if d != nil {
		dd = *d
	}
	cat := parseCatalog()
	s := &Service{
		d:          &dd,
		catalog:    cat,
		adultHosts: make(map[string]struct{}, len(cat.AdultHosts)),
		marks:      loadMarks(),
	}
	s.defaultList = make([]Site, 0, len(cat.Core)+len(cat.Shopping)+len(cat.Xrated))
	s.defaultList = append(s.defaultList, cat.Core...)
	s.defaultList = append(s.defaultList, cat.Shopping...)
	s.defaultList = append(s.defaultList, cat.Xrated...)
	for _, host := range cat.AdultHosts {
		s.adultHosts[strings.ToLower(host)] = struct{}{}
	}
	s.favStore = favicons.New(dd.ProfileDir)
	s.favStore.OnChange(func(origin, icon string) {
		s.mu.Lock()
		s.ensureIconsLocked()
		s.favicons[origin] = icon
		payload := s.buildLocked(s.lastGate)
		s.mu.Unlock()
		if s.OnSitesChanged != nil {
			s.OnSitesChanged(payload)
		}
	})
	return s
}

// GetSites returns the payload the page expects from sites(): the built-in
// defaults (Adult rows only while parentalOpen), the sites and web apps the
// user added, the FMHY sorts and the gate state.
func (s *Service) GetSites(parentalOpen bool) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.lastGate = parentalOpen
	return s.buildLocked(parentalOpen)
}

// AddSite adds a website or a web application and returns {ok, ...sites} or
// {ok:false, error}.
func (s *Service) AddSite(input map[string]any, parentalOpen bool) map[string]any {
	if input == nil {
		input = map[string]any{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLiveLocked()
	current := s.readStoreLocked()

	raw := strings.TrimSpace(jsStringOrEmpty(input["url"]))
	if raw == "" {
		return errResult("Enter a web address.")
	}
	parsed, err := parseInputURL(raw)
	if err != nil {
		return errResult("That is not a web address.")
	}
	if parsed.scheme != "http" && parsed.scheme != "https" {
		return errResult("Only web addresses can be added.")
	}
	name := strings.TrimSpace(jsStringOrEmpty(input["name"]))
	if name == "" {
		name = strings.TrimPrefix(parsed.hostname, "www.")
	}
	section := "web"
	if value, ok := input["section"].(string); ok && value == "apps" {
		section = "apps"
	}
	kind := cleanKind(input["kind"])
	if kind == "xrated" && !parentalOpen {
		return errResult("The Adult section is closed on this PC.")
	}
	if kind != "xrated" && s.isAdultHost(parsed.hostname) {
		return errResult("That is an adult site, so it can only be added in the Adult section.")
	}
	normalized := parsed.String()
	if s.isDefaultURLLocked(normalized) {
		return errResult("That website is already here.")
	}
	for _, entry := range current {
		if sameURL(entry.URL, normalized) {
			return errResult("That website is already here.")
		}
	}
	entry := storedEntry{
		ID:      newUUID(),
		URL:     normalized,
		Name:    name,
		Section: section,
		Kind:    kind,
		Tier:    cleanTier(input["tier"]),
		Type:    cleanType(input["type"]),
	}
	if section == "apps" {
		entry.Category = cleanAppCategory(input["category"])
	}
	current = append(current, entry)
	sortEntries(current)
	if err := s.saveEntriesLocked(current); err != nil {
		return errResult("The website could not be saved: " + err.Error())
	}
	s.lastGate = parentalOpen
	return s.okSitesLocked(parentalOpen)
}

// EditSite changes one saved website or web application and returns
// {ok, ...sites} or {ok:false, error}.
func (s *Service) EditSite(id string, input map[string]any, parentalOpen bool) map[string]any {
	if input == nil {
		input = map[string]any{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLiveLocked()
	if s.isBuiltinIDLocked(id) {
		return errResult("Default websites are permanent.")
	}
	current := s.readStoreLocked()
	index := -1
	for i := range current {
		if current[i].ID == id {
			index = i
			break
		}
	}
	if index < 0 {
		return errResult("That website is not here.")
	}
	entry := current[index]

	raw := strings.TrimSpace(jsStringOrEmpty(input["url"]))
	if raw == "" {
		return errResult("Enter a web address.")
	}
	parsed, err := parseInputURL(raw)
	if err != nil {
		return errResult("That is not a web address.")
	}
	if parsed.scheme != "http" && parsed.scheme != "https" {
		return errResult("Only web addresses can be added.")
	}
	normalized := parsed.String()
	if s.isDefaultURLLocked(normalized) {
		return errResult("That website is already here.")
	}
	for i := range current {
		if current[i].ID != id && sameURL(current[i].URL, normalized) {
			return errResult("That website is already here.")
		}
	}
	wantedKind := entry.Kind
	kindValue, hasKind := input["kind"]
	if hasKind {
		wantedKind = cleanKind(kindValue)
	}
	if wantedKind != "xrated" && s.isAdultHost(parsed.hostname) {
		return errResult("That is an adult site, so it can only be listed in the Adult section.")
	}
	if hasKind && wantedKind == "xrated" && !parentalOpen {
		return errResult("The Adult section is closed on this PC.")
	}

	if name := strings.TrimSpace(jsStringOrEmpty(input["name"])); name != "" {
		entry.Name = name
	}
	entry.URL = normalized
	if hasKind {
		entry.Kind = wantedKind
	}
	if value, has := input["type"]; has {
		entry.Type = cleanType(value)
	}
	if entry.Section == "apps" {
		if value, has := input["category"]; has {
			entry.Category = cleanAppCategory(value)
		}
	}
	if value, has := input["icon"]; has {
		entry.Icon = cleanIcon(value)
	}
	current[index] = entry
	sortEntries(current)
	if err := s.saveEntriesLocked(current); err != nil {
		return errResult("The website could not be saved: " + err.Error())
	}
	s.lastGate = parentalOpen
	return s.okSitesLocked(parentalOpen)
}

// RemoveSite deletes one saved website or web application. It returns
// {ok, ...sites} or {ok:false, error}. The Adult gate state is the one from
// the last GetSites/AddSite/EditSite call, because the page always reads the
// list before it removes an entry.
func (s *Service) RemoveSite(id string) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLiveLocked()
	if s.isBuiltinIDLocked(id) {
		return errResult("Default websites are permanent.")
	}
	current := s.readStoreLocked()
	next := make([]storedEntry, 0, len(current))
	removed := false
	for _, entry := range current {
		if entry.ID == id {
			removed = true
			continue
		}
		next = append(next, entry)
	}
	if !removed {
		return errResult("That website is not here.")
	}
	if err := s.saveEntriesLocked(next); err != nil {
		return errResult("The website could not be saved: " + err.Error())
	}
	return s.okSitesLocked(s.lastGate)
}

// LaunchSite opens one built-in or saved site in the Brave app window.
func (s *Service) LaunchSite(id string) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLiveLocked()
	target := ""
	found := false
	for _, entry := range s.defaultWebsitesLocked() {
		if "builtin:"+entry.ID == id {
			target = entry.URL
			found = true
			break
		}
	}
	if !found {
		for _, entry := range s.catalog.WebApps {
			if "builtin:"+entry.ID == id {
				target = entry.URL
				found = true
				break
			}
		}
	}
	if !found {
		for _, entry := range s.readStoreLocked() {
			if entry.ID == id {
				target = entry.URL
				found = true
				break
			}
		}
	}
	if !found {
		return map[string]any{"ok": false, "error": "Website not found"}
	}
	if s.d.LaunchURL == nil {
		return map[string]any{"ok": false, "error": "Brave Browser is required for web apps."}
	}
	if err := s.d.LaunchURL(target); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{"ok": true}
}

// --- cleaning rules (electron/apps.js) -----------------------------------

var kinds = map[string]bool{
	"video": true, "music": true, "social": true, "cloud": true,
	"books": true, "shopping": true, "xrated": true,
}

func cleanKind(value any) string {
	text, ok := value.(string)
	if !ok {
		return "video"
	}
	if text == "photos" {
		return "social"
	}
	if kinds[text] {
		return text
	}
	return "video"
}

var tiers = map[string]bool{"free": true, "freemium": true, "premium": true}

func cleanTier(value any) string {
	tier := strings.ToLower(strings.TrimSpace(jsStringOrEmpty(value)))
	if tiers[tier] {
		return tier
	}
	return "free"
}

var siteTypes = map[string]bool{
	"tube": true, "studio": true, "cam": true, "ai": true, "leak": true,
	"chat": true, "vr": true, "hookup": true, "booru": true, "board": true,
	"hentai": true, "korean": true, "fetish": true, "furry": true,
	"doujin": true, "interactive": true, "audio": true, "books": true,
	"other":        true,
	"marketplaces": true, "electronics": true, "computers": true,
	"fashion": true, "home": true, "beauty": true, "groceries": true,
	"music": true, "outdoors": true, "hobbies": true, "deals": true,
	"gifts": true,
	"weird": true, "alternative": true, "spiritual": true, "occult": true,
}

func cleanType(value any) string {
	text := strings.ToLower(strings.TrimSpace(jsStringOrEmpty(value)))
	if siteTypes[text] {
		return text
	}
	return ""
}

var appCategories = map[string]bool{
	"work": true, "communication": true, "media": true, "creative": true,
	"development": true, "ai": true, "learning": true, "utilities": true,
	"internet": true, "other": true,
}

func cleanAppCategory(value any) string {
	category := strings.ToLower(strings.TrimSpace(jsStringOrEmpty(value)))
	if appCategories[category] {
		return category
	}
	return "other"
}

func cleanIcon(value any) string {
	icon := jsStringOrEmpty(value)
	if icon == "" || len(icon) > 500000 {
		return ""
	}
	lower := strings.ToLower(icon)
	if !strings.HasPrefix(lower, "data:image/") {
		return ""
	}
	comma := strings.IndexByte(lower, ',')
	if comma < 0 {
		return ""
	}
	header := lower[len("data:image/"):comma]
	if !strings.HasSuffix(header, ";base64") {
		return ""
	}
	mime := strings.TrimSuffix(header, ";base64")
	switch mime {
	case "png", "jpg", "jpeg", "webp", "gif", "bmp", "x-icon", "vnd.microsoft.icon":
		return icon
	}
	return ""
}

func jsTruthy(value any) bool {
	switch x := value.(type) {
	case nil:
		return false
	case bool:
		return x
	case string:
		return x != ""
	case float64:
		return x != 0 && !math.IsNaN(x)
	case int:
		return x != 0
	case int64:
		return x != 0
	case json.Number:
		return x.String() != "" && x.String() != "0"
	default:
		return true
	}
}

func jsString(value any) string {
	switch x := value.(type) {
	case nil:
		return ""
	case string:
		return x
	case bool:
		if x {
			return "true"
		}
		return "false"
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	case int:
		return strconv.Itoa(x)
	case int64:
		return strconv.FormatInt(x, 10)
	case json.Number:
		return x.String()
	default:
		return fmt.Sprintf("%v", value)
	}
}

// jsStringOrEmpty matches String(value || ”).
func jsStringOrEmpty(value any) string {
	if !jsTruthy(value) {
		return ""
	}
	return jsString(value)
}

// textField matches the live-harvest cleaner's text(): a string cut at 200
// code points, and ” for anything else.
func textField(value any) string {
	text, ok := value.(string)
	if !ok {
		return ""
	}
	runes := []rune(text)
	if len(runes) > 200 {
		runes = runes[:200]
	}
	return string(runes)
}

// --- store (apps.json) ----------------------------------------------------

func (s *Service) storePath() string {
	return filepath.Join(s.d.ProfileDir, storeFileName)
}

func rawEntriesOf(parsed any) []any {
	switch value := parsed.(type) {
	case []any:
		return value
	case map[string]any:
		if entries, ok := value["entries"].([]any); ok {
			return entries
		}
	}
	return nil
}

func isSite(entry map[string]any) bool {
	_, okID := entry["id"].(string)
	_, okName := entry["name"].(string)
	url, okURL := entry["url"].(string)
	return okID && okName && okURL && len(url) > 0
}

func cleanStoredEntry(entry map[string]any) storedEntry {
	section := "web"
	if value, ok := entry["section"].(string); ok && value == "apps" {
		section = "apps"
	}
	id, _ := entry["id"].(string)
	name, _ := entry["name"].(string)
	link, _ := entry["url"].(string)
	category := ""
	if section == "apps" {
		category = cleanAppCategory(entry["category"])
	}
	return storedEntry{
		ID:       id,
		Name:     name,
		URL:      link,
		Icon:     cleanIcon(entry["icon"]),
		Section:  section,
		Category: category,
		Kind:     cleanKind(entry["kind"]),
		Tier:     cleanTier(entry["tier"]),
		Type:     cleanType(entry["type"]),
	}
}

func entryMap(entry storedEntry) map[string]any {
	return map[string]any{
		"id":       entry.ID,
		"name":     entry.Name,
		"url":      entry.URL,
		"icon":     entry.Icon,
		"section":  entry.Section,
		"category": entry.Category,
		"kind":     entry.Kind,
		"tier":     entry.Tier,
		"type":     entry.Type,
	}
}

// normalizedChanged reports whether reading the store cleaned anything, the
// way apps.js compares JSON.stringify(entries) with JSON.stringify(kept).
func normalizedChanged(raw []any, kept []storedEntry) bool {
	if len(raw) != len(kept) {
		return true
	}
	for i := range kept {
		original, ok := raw[i].(map[string]any)
		if !ok {
			return true
		}
		if !reflect.DeepEqual(original, entryMap(kept[i])) {
			return true
		}
	}
	return false
}

// readStoreLocked loads apps.json, applies the cleaning rules, drops copies of
// default sites, sorts the list, and writes the cleaned store back when the
// file differed. The caller holds s.mu.
func (s *Service) readStoreLocked() []storedEntry {
	s.ensureLiveLocked()
	parsed := storefile.ReadJSON(s.storePath(), nil)
	rawEntries := rawEntriesOf(parsed)
	hadDefaultBrowser := false
	if object, ok := parsed.(map[string]any); ok {
		if _, has := object["defaultBrowser"]; has {
			hadDefaultBrowser = true
		}
	}
	normalized := make([]storedEntry, 0, len(rawEntries))
	for _, item := range rawEntries {
		entry, ok := item.(map[string]any)
		if !ok || !isSite(entry) {
			continue
		}
		normalized = append(normalized, cleanStoredEntry(entry))
	}
	kept := make([]storedEntry, 0, len(normalized))
	for _, entry := range normalized {
		if s.isDefaultURLLocked(entry.URL) {
			continue
		}
		kept = append(kept, entry)
	}
	sortEntries(kept)
	if parsed != nil && (hadDefaultBrowser || normalizedChanged(rawEntries, kept)) {
		_ = s.saveEntriesLocked(kept)
	}
	return kept
}

func (s *Service) saveEntriesLocked(entries []storedEntry) error {
	return storefile.WriteJSON(s.storePath(), map[string]any{"entries": entries}, true)
}

// --- live FMHY harvest (fmhy-sites.json) ----------------------------------

func (s *Service) ensureLiveLocked() {
	if s.liveLoaded {
		return
	}
	s.liveLoaded = true
	raw := storefile.ReadJSON(filepath.Join(s.d.ProfileDir, liveFileName), nil)
	object, ok := raw.(map[string]any)
	if !ok {
		return
	}
	rowsRaw, _ := object["rows"].([]any)
	rows := make([]Site, 0, len(rowsRaw))
	seen := map[string]bool{}
	for _, item := range rowsRaw {
		row, ok := item.(map[string]any)
		if !ok {
			continue
		}
		if !jsTruthy(row["id"]) || !jsTruthy(row["url"]) || !jsTruthy(row["kind"]) {
			continue
		}
		id := textField(row["id"])
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		rows = append(rows, Site{
			ID:      id,
			Name:    textField(row["name"]),
			URL:     textField(row["url"]),
			Kind:    textField(row["kind"]),
			Type:    textField(row["type"]),
			Tier:    textField(row["tier"]),
			Section: textField(row["section"]),
		})
	}
	if len(rows) < liveMinimum {
		return
	}
	at, _ := object["at"].(string)
	sorts, ok := parseSorts(object["sorts"])
	if !ok {
		sorts = sortsOf(rows)
	}
	s.live = &liveCache{rows: rows, sorts: sorts, at: at}
}

func parseSorts(value any) (map[string][]Sort, bool) {
	object, ok := value.(map[string]any)
	if !ok {
		return nil, false
	}
	sorts := make(map[string][]Sort, len(object))
	for kind, listValue := range object {
		list, ok := listValue.([]any)
		if !ok {
			continue
		}
		out := make([]Sort, 0, len(list))
		for _, item := range list {
			row, ok := item.(map[string]any)
			if !ok {
				continue
			}
			kindValue, _ := row["type"].(string)
			label, _ := row["label"].(string)
			out = append(out, Sort{Type: kindValue, Label: label})
		}
		sorts[kind] = out
	}
	return sorts, true
}

// sortsOf builds sorts from the rows' own section names, in the order the
// wiki lists the kinds (electron/fmhy-source.js).
func sortsOf(rows []Site) map[string][]Sort {
	sorts := map[string][]Sort{}
	for _, kind := range []string{"video", "music", "books"} {
		seen := map[string]bool{}
		var list []Sort
		for _, row := range rows {
			if row.Kind != kind || row.Section == "" || seen[row.Type] {
				continue
			}
			seen[row.Type] = true
			list = append(list, Sort{Type: row.Type, Label: row.Section})
		}
		if len(list) > 0 {
			sorts[kind] = list
		}
	}
	return sorts
}

func (s *Service) sortsPayloadLocked() map[string]any {
	source := s.catalog.FMHYSorts
	if s.live != nil {
		source = s.live.sorts
	}
	out := make(map[string]any, len(source))
	for kind, list := range source {
		items := make([]map[string]any, 0, len(list))
		for _, item := range list {
			items = append(items, map[string]any{"type": item.Type, "label": item.Label})
		}
		out[kind] = items
	}
	return out
}

// --- catalog lists and icons ----------------------------------------------

// defaultWebsitesLocked is defaultWebsites() in apps.js: the shipped list, or
// the shipped list without its fmhy-* rows plus the live harvest's rows for
// hosts the launcher does not already ship.
func (s *Service) defaultWebsitesLocked() []Site {
	if s.live == nil || len(s.live.rows) == 0 {
		return s.defaultList
	}
	picked := make([]Site, 0, len(s.defaultList)+len(s.live.rows))
	shipped := map[string]bool{}
	for _, entry := range s.defaultList {
		if strings.HasPrefix(entry.ID, "fmhy-") {
			continue
		}
		picked = append(picked, entry)
		shipped[fmhyHostOf(entry.URL)] = true
	}
	for _, row := range s.live.rows {
		if shipped[fmhyHostOf(row.URL)] {
			continue
		}
		picked = append(picked, row)
	}
	return picked
}

func (s *Service) isBuiltinIDLocked(id string) bool {
	for _, entry := range s.defaultWebsitesLocked() {
		if "builtin:"+entry.ID == id {
			return true
		}
	}
	for _, entry := range s.catalog.WebApps {
		if "builtin:"+entry.ID == id {
			return true
		}
	}
	return false
}

func (s *Service) isDefaultURLLocked(rawURL string) bool {
	for _, entry := range s.defaultWebsitesLocked() {
		if sameURL(entry.URL, rawURL) {
			return true
		}
	}
	for _, entry := range s.catalog.WebApps {
		if sameURL(entry.URL, rawURL) {
			return true
		}
	}
	return false
}

func (s *Service) ensureIconsLocked() {
	s.iconsOnce.Do(func() {
		s.siteIcons = loadSiteIcons(s.d.ProfileDir)
		s.favicons = loadFavicons(s.d.ProfileDir)
	})
}

// iconLocked is the icon chain of build(): a shipped mark, then a logo from
// the site-icons folder, then a cached favicon, then the initial.
func (s *Service) iconLocked(markID, rawURL, name string) string {
	if markID != "" {
		if icon := s.marks[markID]; icon != "" {
			return icon
		}
	}
	if host := hostnameOf(rawURL); host != "" {
		if icon := s.siteIcons[host]; icon != "" {
			return icon
		}
	}
	if origin := originOf(rawURL); origin != "" {
		if icon := s.favicons[origin]; icon != "" {
			return icon
		}
		if s.favStore != nil {
			if icon := s.favStore.Peek(rawURL); icon != "" {
				return icon
			}
		}
	}
	return letterIcon(rawURL, name)
}

// isAdultHost is adultProxy.isBlocked: the host or any name above it on the
// Adult block list.
func (s *Service) isAdultHost(host string) bool {
	clean := strings.ToLower(host)
	clean = strings.TrimPrefix(clean, "[")
	clean = strings.TrimSuffix(clean, "]")
	if i := strings.LastIndexByte(clean, ':'); i >= 0 {
		rest := clean[i+1:]
		digits := len(rest) > 0
		for j := 0; j < len(rest); j++ {
			if rest[j] < '0' || rest[j] > '9' {
				digits = false
				break
			}
		}
		if digits {
			clean = clean[:i]
		}
	}
	clean = strings.TrimSuffix(clean, ".")
	if clean == "" {
		return false
	}
	parts := strings.Split(clean, ".")
	for i := 0; i < len(parts)-1; i++ {
		if _, blocked := s.adultHosts[strings.Join(parts[i:], ".")]; blocked {
			return true
		}
	}
	return false
}

// --- payload ---------------------------------------------------------------

func (s *Service) buildLocked(parentalOpen bool) map[string]any {
	s.ensureLiveLocked()
	s.ensureIconsLocked()
	current := s.readStoreLocked()
	allowed := func(kind string) bool {
		return parentalOpen || cleanKind(kind) != "xrated"
	}

	defaults := make([]map[string]any, 0, len(s.defaultList))
	for _, entry := range s.defaultWebsitesLocked() {
		kind := cleanKind(entry.Kind)
		if !parentalOpen && kind == "xrated" {
			continue
		}
		defaults = append(defaults, map[string]any{
			"id":      "builtin:" + entry.ID,
			"name":    entry.Name,
			"url":     entry.URL,
			"builtin": true,
			"kind":    kind,
			"tier":    cleanTier(entry.Tier),
			"type":    entry.Type,
			"icon":    s.iconLocked(entry.ID, entry.URL, entry.Name),
		})
	}

	webEntries := make([]storedEntry, 0)
	appEntries := make([]storedEntry, 0)
	for _, entry := range current {
		if !allowed(entry.Kind) {
			continue
		}
		if entry.Section == "apps" {
			appEntries = append(appEntries, entry)
		} else {
			webEntries = append(webEntries, entry)
		}
	}
	added := s.listedLocked(webEntries)
	userApps := s.listedLocked(appEntries)
	for _, item := range userApps {
		item["section"] = "apps"
	}

	webApps := make([]map[string]any, 0, len(s.catalog.WebApps)+len(userApps))
	for _, entry := range s.catalog.WebApps {
		webApps = append(webApps, map[string]any{
			"id":       "builtin:" + entry.ID,
			"name":     entry.Name,
			"url":      entry.URL,
			"builtin":  true,
			"section":  "apps",
			"category": cleanAppCategory(s.catalog.WebAppCategory[entry.ID]),
			"icon":     s.iconLocked(entry.ID, entry.URL, entry.Name),
		})
	}
	webApps = append(webApps, userApps...)
	sort.SliceStable(webApps, func(i, j int) bool {
		return compareNames(mapName(webApps[i]), mapName(webApps[j]), false) < 0
	})

	sites := make([]map[string]any, 0, len(defaults)+len(added)+len(webApps))
	sites = append(sites, defaults...)
	sites = append(sites, added...)
	sites = append(sites, webApps...)

	// Icons that are missing or old are fetched behind the page, a few at a
	// time. Tests without a page listener do not start that worker.
	if s.OnSitesChanged != nil && s.favStore != nil {
		for _, item := range defaults {
			if rawURL, ok := item["url"].(string); ok {
				s.favStore.Refresh(rawURL)
			}
		}
		for _, item := range added {
			if rawURL, ok := item["url"].(string); ok {
				s.favStore.Refresh(rawURL)
			}
		}
		for _, item := range webApps {
			if rawURL, ok := item["url"].(string); ok {
				s.favStore.Refresh(rawURL)
			}
		}
	}

	return map[string]any{
		"sites":    sites,
		"defaults": defaults,
		"added":    added,
		"webApps":  webApps,
		"gate":     parentalOpen,
		"sorts":    s.sortsPayloadLocked(),
		"built":    time.Now().UnixMilli(),
	}
}

// listedLocked maps user entries to the page's listed shape and sorts them by
// name, A to Z, the way apps.js listed() does.
func (s *Service) listedLocked(entries []storedEntry) []map[string]any {
	out := make([]map[string]any, 0, len(entries))
	for _, entry := range entries {
		icon := entry.Icon
		if icon == "" {
			icon = s.iconLocked("", entry.URL, entry.Name)
		}
		category := ""
		if entry.Section == "apps" {
			category = cleanAppCategory(entry.Category)
		}
		out = append(out, map[string]any{
			"id":       entry.ID,
			"name":     entry.Name,
			"url":      entry.URL,
			"kind":     cleanKind(entry.Kind),
			"type":     cleanType(entry.Type),
			"category": category,
			"tier":     cleanTier(entry.Tier),
			"icon":     icon,
		})
	}
	sort.SliceStable(out, func(i, j int) bool {
		return compareNames(mapName(out[i]), mapName(out[j]), false) < 0
	})
	return out
}

func (s *Service) okSitesLocked(parentalOpen bool) map[string]any {
	payload := s.buildLocked(parentalOpen)
	payload["ok"] = true
	return payload
}

func errResult(message string) map[string]any {
	return map[string]any{"ok": false, "error": message}
}

func mapName(item map[string]any) string {
	name, _ := item["name"].(string)
	return name
}

// --- sorting and ids -------------------------------------------------------

func sortEntries(entries []storedEntry) {
	sort.SliceStable(entries, func(i, j int) bool {
		return compareNames(entries[i].Name, entries[j].Name, true) < 0
	})
}

// compareNames approximates localeCompare with sensitivity:'base'. With
// numeric set, runs of digits compare by value (so "4K" sorts before "10K").
func compareNames(a, b string, numeric bool) int {
	ar := []rune(strings.ToLower(a))
	br := []rune(strings.ToLower(b))
	i, j := 0, 0
	for i < len(ar) && j < len(br) {
		if numeric && ar[i] >= '0' && ar[i] <= '9' && br[j] >= '0' && br[j] <= '9' {
			i2 := i
			for i2 < len(ar) && ar[i2] >= '0' && ar[i2] <= '9' {
				i2++
			}
			j2 := j
			for j2 < len(br) && br[j2] >= '0' && br[j2] <= '9' {
				j2++
			}
			ai, aj := i, j
			for ai < i2 && ar[ai] == '0' {
				ai++
			}
			for aj < j2 && br[aj] == '0' {
				aj++
			}
			alen, blen := i2-ai, j2-aj
			if alen != blen {
				if alen < blen {
					return -1
				}
				return 1
			}
			for k := 0; k < alen; k++ {
				if ar[ai+k] != br[aj+k] {
					if ar[ai+k] < br[aj+k] {
						return -1
					}
					return 1
				}
			}
			i, j = i2, j2
			continue
		}
		if ar[i] != br[j] {
			if ar[i] < br[j] {
				return -1
			}
			return 1
		}
		i++
		j++
	}
	switch {
	case i < len(ar):
		return 1
	case j < len(br):
		return -1
	default:
		return 0
	}
}

func newUUID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	var out [32]byte
	hex.Encode(out[:], b[:])
	return string(out[0:8]) + "-" + string(out[8:12]) + "-" + string(out[12:16]) + "-" + string(out[16:20]) + "-" + string(out[20:32])
}
