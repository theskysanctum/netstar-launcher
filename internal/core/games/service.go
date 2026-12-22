package games

import (
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/metadata"
	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// FileName is the store file inside the profile folder.
const FileName = "games.json"

const (
	msgNotHere      = "That game is not here."
	msgGameNotHere  = "That game is not here."
	msgNotAddress   = "That is not a web address."
	msgWebOnly      = "Only web addresses can be added."
	msgEnterAddress = "Enter a web address."
	msgAlreadyHere  = "That game is already here."
	msgAlreadyWeb   = "That web game is already here."
	msgAdultLocked  = "Enter the PIN to open the Adult section."
	msgNoLauncher   = "Starting programs is not available in the Wails shell yet."
	msgBraveNeeded  = "Brave Browser is required for web apps."
	msgNoEmulation  = "Starting emulated games is not available in the Wails shell yet."
)

var categories = map[string]bool{
	"action": true, "adventure": true, "arcade": true, "rpg": true, "strategy": true,
	"simulation": true, "sports": true, "puzzle": true, "tabletop": true, "other": true,
	"shooter": true, "fighting": true, "platformer": true, "beat-em-up": true,
	"hack-and-slash": true, "stealth": true, "survival": true, "horror": true,
	"roguelike": true, "metroidvania": true, "battle-royale": true, "bullet-hell": true,
	"shoot-em-up": true, "sandbox": true, "open-world": true, "mmo": true, "moba": true,
	"rts": true, "turn-based": true, "tactics": true, "four-x": true, "tower-defense": true,
	"auto-battler": true, "deckbuilder": true, "card": true, "casino": true,
	"management": true, "tycoon": true, "building": true, "farming": true, "life-sim": true,
	"flight": true, "trivia": true, "word": true, "educational": true, "idle": true,
	"escape-room": true, "hidden-object": true, "physics": true, "rhythm": true,
	"music": true, "creative": true, "visual-novel": true, "point-and-click": true,
	"casual": true, "retro": true, "endless-runner": true, "match-3": true, "typing": true,
	"coding": true, "fitness": true,
}

// Service holds the games.json store.
type Service struct {
	d     *deps.Deps
	icons *webIcons

	iconMu    sync.Mutex
	iconCache map[string]string
	metadata  *metadata.Client

	// IGDBCredentials returns the IGDB client id and secret from Settings.
	IGDBCredentials func() (clientID, clientSecret string)
	// OnGames is called with the fresh list when a background cover lookup
	// adds one.
	OnGames func(map[string]any)

	// ParentalOpen reports whether the Adult section is unlocked for this
	// session. The entry point connects it to the parental store.
	ParentalOpen func() bool
	// OnGuardArm, OnGuardCancel and OnGuardForget connect a guarded PC
	// game's launch and edits to the pad guard.
	OnGuardArm    func(label, target string)
	OnGuardCancel func()
	OnGuardForget func(target string)

	mu sync.Mutex
}

// New returns the games service for the given platform dependencies.
func New(d *deps.Deps) *Service {
	if d == nil {
		d = &deps.Deps{}
	}
	return &Service{d: d, icons: newWebIcons(d.ProfileDir), iconCache: map[string]string{}, metadata: metadata.New()}
}

func (s *Service) unlocked() bool {
	return s.ParentalOpen != nil && s.ParentalOpen()
}

func (s *Service) storePath() string {
	return filepath.Join(s.d.ProfileDir, FileName)
}

// List returns the cleaned, sorted entries with their icons, leaving adult
// games out while the Adult section is locked. The shape is {entries: [...]},
// which is what the page's setMyGames() reads.
func (s *Service) List() map[string]any {
	s.mu.Lock()
	entries := s.loadLocked()
	unlocked := s.unlocked()
	s.mu.Unlock()

	out := make([]map[string]any, 0, len(entries))
	for _, entry := range entries {
		if entry["adult"] == true && !unlocked {
			continue
		}
		next := cloneEntry(entry)
		if icon, _ := next["icon"].(string); icon == "" {
			next["icon"] = s.iconFor(next)
		}
		out = append(out, next)
	}
	sortEntries(out)
	return map[string]any{"entries": out}
}

// Platforms returns the emulation platform table for the edit dialog.
func (s *Service) Platforms() []map[string]any {
	out := make([]map[string]any, 0, len(platformTable))
	for _, platform := range platformTable {
		out = append(out, map[string]any{
			"slug":     platform.Slug,
			"name":     platform.Name,
			"category": platform.Category,
		})
	}
	return out
}

// AddPc picks a game file and adds it to the store. It returns nil when the
// picker is cancelled (the page treats null as "no change"), or {ok, entries}
// on success and {ok: false, error} on failure.
func (s *Service) AddPc(name string, options map[string]any) map[string]any {
	if s.d.PickFile == nil {
		return nil
	}
	target, ok := s.d.PickFile("Add a PC game", "Open", pickerStartFolder())
	if !ok || target == "" {
		return nil
	}
	if options == nil {
		options = map[string]any{}
	}

	s.mu.Lock()
	entries := s.loadLocked()
	for _, entry := range entries {
		if entry["kind"] == "pc" && samePath(asString(entry["target"]), target) {
			s.mu.Unlock()
			return map[string]any{"ok": false, "error": msgAlreadyHere}
		}
	}
	label := strings.TrimSpace(name)
	if label == "" {
		base := filepath.Base(target)
		label = strings.TrimSuffix(base, filepath.Ext(base))
	}
	entry := cleanEntry(map[string]any{
		"id":       newID(),
		"kind":     "pc",
		"name":     label,
		"target":   target,
		"platform": "",
		"url":      "",
		"icon":     "",
		"art":      nil,
		"adult":    options["adult"] == true,
		"category": options["category"],
		"padGuard": true,
	})
	entries = append(entries, entry)
	sortEntries(entries)
	s.saveLocked(entries)
	s.mu.Unlock()
	// The cover is looked up after the answer is on its way, as on Electron.
	entryCopy := cloneEntry(entry)
	go s.catchUpArt(entryCopy)
	return s.okList()
}

// AddWeb validates an address and adds a hand-added web game.
func (s *Service) AddWeb(input map[string]any) map[string]any {
	if input == nil {
		input = map[string]any{}
	}
	raw := strings.TrimSpace(asString(input["url"]))
	if raw == "" {
		return map[string]any{"ok": false, "error": msgEnterAddress}
	}
	normalized, host, code := parseWebURL(raw)
	if code == "parse" {
		return map[string]any{"ok": false, "error": msgNotAddress}
	}
	if code == "scheme" {
		return map[string]any{"ok": false, "error": msgWebOnly}
	}

	s.mu.Lock()
	entries := s.loadLocked()
	for _, entry := range entries {
		if entry["kind"] == "web" && entry["url"] == normalized {
			s.mu.Unlock()
			return map[string]any{"ok": false, "error": msgAlreadyWeb}
		}
	}
	name := strings.TrimSpace(asString(input["name"]))
	if name == "" {
		name = strings.TrimPrefix(host, "www.")
	}
	entry := cleanEntry(map[string]any{
		"id":       newID(),
		"kind":     "web",
		"name":     name,
		"target":   "",
		"platform": "",
		"url":      normalized,
		"icon":     "",
		"art":      nil,
		"category": input["category"],
	})
	entries = append(entries, entry)
	sortEntries(entries)
	s.saveLocked(entries)
	s.mu.Unlock()
	return s.okList()
}

// Update changes a stored game's name, address, target, category, pad guard or
// emulation platform.
func (s *Service) Update(id string, input map[string]any) map[string]any {
	if input == nil {
		input = map[string]any{}
	}
	s.mu.Lock()
	entries := s.loadLocked()
	entry := findEntry(entries, id)
	if entry == nil {
		s.mu.Unlock()
		return map[string]any{"ok": false, "error": msgNotHere}
	}
	oldTarget := asString(entry["target"])
	wasGuarded := entry["padGuard"] != false
	if name := strings.TrimSpace(asString(input["name"])); name != "" {
		entry["name"] = name
	}
	kind, _ := entry["kind"].(string)
	if kind == "web" && hasText(input["url"]) {
		normalized, _, code := parseWebURL(strings.TrimSpace(asString(input["url"])))
		if code == "parse" {
			s.mu.Unlock()
			return map[string]any{"ok": false, "error": msgNotAddress}
		}
		if code == "scheme" {
			s.mu.Unlock()
			return map[string]any{"ok": false, "error": msgWebOnly}
		}
		entry["url"] = normalized
	}
	if kind == "pc" && hasText(input["target"]) {
		entry["target"] = asString(input["target"])
	}
	if kind == "pc" {
		if guarded, ok := input["padGuard"].(bool); ok {
			entry["padGuard"] = guarded
		}
	}
	if _, present := input["category"]; present {
		entry["category"] = cleanCategory(input["category"])
	}
	if kind == "rom" && hasText(input["platform"]) {
		slug := asString(input["platform"])
		platform := findPlatform(slug)
		if platform == nil {
			s.mu.Unlock()
			return map[string]any{"ok": false, "error": fmt.Sprintf("%q is not a platform NetStar Launcher knows.", slug)}
		}
		entry["platform"] = platform.Slug
	}
	sortEntries(entries)
	s.saveLocked(entries)
	newTarget := asString(entry["target"])
	nowGuarded := entry["padGuard"] != false
	s.mu.Unlock()
	if kind == "pc" && wasGuarded && (!nowGuarded || oldTarget != newTarget) && s.OnGuardForget != nil {
		s.OnGuardForget(newTarget)
		if oldTarget != newTarget {
			s.OnGuardForget(oldTarget)
		}
	}
	return s.okList()
}

// Remove deletes a game from the store.
func (s *Service) Remove(id string) map[string]any {
	s.mu.Lock()
	entries := s.loadLocked()
	index := -1
	for i, item := range entries {
		if asString(item["id"]) == id {
			index = i
			break
		}
	}
	if index < 0 {
		s.mu.Unlock()
		return map[string]any{"ok": false, "error": msgNotHere}
	}
	removed := entries[index]
	remaining := make([]map[string]any, 0, len(entries)-1)
	remaining = append(remaining, entries[:index]...)
	remaining = append(remaining, entries[index+1:]...)
	s.saveLocked(remaining)
	s.mu.Unlock()
	if kind, _ := removed["kind"].(string); kind == "pc" && removed["padGuard"] != false && s.OnGuardForget != nil {
		s.OnGuardForget(asString(removed["target"]))
	}
	return s.okList()
}

// Launch starts a hand-added game: a PC file or a web address. Legacy ROM
// entries need the emulation service, which this package does not own.
func (s *Service) Launch(id string) map[string]any {
	s.mu.Lock()
	entries := s.loadLocked()
	entry := findEntry(entries, id)
	if entry == nil {
		s.mu.Unlock()
		return map[string]any{"ok": false, "error": msgGameNotHere}
	}
	adult, _ := entry["adult"].(bool)
	unlocked := s.unlocked()
	if adult && !unlocked {
		s.mu.Unlock()
		return map[string]any{"ok": false, "error": msgAdultLocked}
	}
	kind, _ := entry["kind"].(string)
	name := asString(entry["name"])
	target := asString(entry["target"])
	address := asString(entry["url"])
	padGuard := entry["padGuard"] != false
	s.mu.Unlock()

	switch kind {
	case "pc":
		if s.d.LaunchFile == nil {
			return map[string]any{"ok": false, "error": msgNoLauncher}
		}
		if padGuard && s.OnGuardArm != nil {
			s.OnGuardArm(name, target)
		}
		if err := s.d.LaunchFile(target, nil); err != nil {
			if padGuard && s.OnGuardCancel != nil {
				s.OnGuardCancel()
			}
			return map[string]any{"ok": false, "error": err.Error()}
		}
		return map[string]any{"ok": true, "name": name, "padGuard": padGuard}
	case "web":
		if s.d.LaunchURL == nil {
			return map[string]any{"ok": false, "error": msgBraveNeeded}
		}
		if err := s.d.LaunchURL(address); err != nil {
			return map[string]any{"ok": false, "error": err.Error()}
		}
		return map[string]any{"ok": true}
	default:
		return map[string]any{"ok": false, "error": msgNoEmulation}
	}
}

func (s *Service) okList() map[string]any {
	result := s.List()
	result["ok"] = true
	return result
}

// loadLocked reads and cleans games.json. It accepts the {entries: [...]}
// shape and the older plain-array shape.
func (s *Service) loadLocked() []map[string]any {
	raw := storefile.ReadJSON(s.storePath(), nil)
	var list []any
	switch value := raw.(type) {
	case []any:
		list = value
	case map[string]any:
		if arr, ok := value["entries"].([]any); ok {
			list = arr
		}
	}
	entries := make([]map[string]any, 0, len(list))
	for _, item := range list {
		entry, ok := item.(map[string]any)
		if !ok || !isGame(entry) {
			continue
		}
		entries = append(entries, cleanEntry(entry))
	}
	sortEntries(entries)
	return entries
}

func (s *Service) saveLocked(entries []map[string]any) {
	_ = storefile.WriteJSON(s.storePath(), map[string]any{"entries": entries}, true)
}

func (s *Service) iconFor(entry map[string]any) string {
	kind, _ := entry["kind"].(string)
	switch kind {
	case "web":
		address := asString(entry["url"])
		name := asString(entry["name"])
		if icon := s.icons.siteIcon(address); icon != "" {
			return icon
		}
		if icon := s.icons.favicon(address); icon != "" {
			return icon
		}
		return letterIcon(name, address)
	case "pc":
		target := asString(entry["target"])
		if target == "" {
			return ""
		}
		s.iconMu.Lock()
		if cached, ok := s.iconCache[target]; ok {
			s.iconMu.Unlock()
			return cached
		}
		s.iconMu.Unlock()
		icon := ""
		if s.d.ExtractIcon != nil {
			if png, err := s.d.ExtractIcon(target); err == nil && len(png) > 0 {
				icon = "data:image/png;base64," + base64.StdEncoding.EncodeToString(png)
			}
		}
		s.iconMu.Lock()
		s.iconCache[target] = icon
		s.iconMu.Unlock()
		return icon
	default:
		return ""
	}
}

func isGame(entry map[string]any) bool {
	if entry == nil || !hasText(entry["name"]) {
		return false
	}
	if _, ok := entry["id"].(string); !ok {
		return false
	}
	kind, _ := entry["kind"].(string)
	switch kind {
	case "pc":
		return hasText(entry["target"])
	case "rom":
		return hasText(entry["target"]) && hasText(entry["platform"])
	case "web":
		return hasText(entry["url"])
	}
	return false
}

func cleanEntry(entry map[string]any) map[string]any {
	kind, _ := entry["kind"].(string)
	out := map[string]any{
		"id":       asString(entry["id"]),
		"kind":     kind,
		"name":     strings.TrimSpace(asString(entry["name"])),
		"target":   "",
		"platform": "",
		"url":      "",
		"icon":     "",
		"art":      cleanArt(entry["art"]),
		"adult":    entry["adult"] == true,
		"category": cleanCategory(entry["category"]),
		"padGuard": entry["padGuard"] != false,
	}
	if kind == "pc" || kind == "rom" {
		out["target"] = asString(entry["target"])
	}
	if kind == "rom" {
		out["platform"] = asString(entry["platform"])
	}
	if kind == "web" {
		out["url"] = asString(entry["url"])
	}
	if icon, ok := entry["icon"].(string); ok {
		out["icon"] = icon
	}
	return out
}

func cleanArt(value any) any {
	art, ok := value.(map[string]any)
	if !ok {
		if typed, okString := value.(map[string]string); okString {
			art = map[string]any{}
			for key, item := range typed {
				art[key] = item
			}
		} else {
			return nil
		}
	}
	image, ok := art["image"].(string)
	if !ok || len(image) == 0 {
		return nil
	}
	return map[string]any{
		"title": jsString(art["title"]),
		"year":  jsString(art["year"]),
		"image": image,
	}
}

func cleanCategory(value any) string {
	category := strings.ToLower(strings.TrimSpace(asString(value)))
	if categories[category] {
		return category
	}
	return "other"
}

func cloneEntry(entry map[string]any) map[string]any {
	out := make(map[string]any, len(entry))
	for key, value := range entry {
		out[key] = value
	}
	return out
}

func findEntry(entries []map[string]any, id string) map[string]any {
	for _, entry := range entries {
		if asString(entry["id"]) == id {
			return entry
		}
	}
	return nil
}

func hasText(value any) bool {
	text, ok := value.(string)
	return ok && strings.TrimSpace(text) != ""
}

func asString(value any) string {
	if value == nil {
		return ""
	}
	if text, ok := value.(string); ok {
		return text
	}
	return fmt.Sprintf("%v", value)
}

func jsString(value any) string {
	if value == nil {
		return ""
	}
	if text, ok := value.(string); ok {
		return text
	}
	return fmt.Sprintf("%v", value)
}

func samePath(a, b string) bool {
	absA, errA := filepath.Abs(a)
	if errA != nil {
		absA = a
	}
	absB, errB := filepath.Abs(b)
	if errB != nil {
		absB = b
	}
	return strings.ToLower(absA) == strings.ToLower(absB)
}

func pickerStartFolder() string {
	// Outside Windows there is no Start Menu: the file picker opens at home.
	if runtime.GOOS != "windows" {
		if home, err := os.UserHomeDir(); err == nil {
			return home
		}
		return ""
	}
	if appData := os.Getenv("APPDATA"); appData != "" {
		return filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs")
	}
	programData := os.Getenv("ProgramData")
	if programData == "" {
		programData = `C:\ProgramData`
	}
	return filepath.Join(programData, "Microsoft", "Windows", "Start Menu", "Programs")
}

var schemePattern = regexp.MustCompile(`(?i)^[a-z][a-z0-9+.-]*://`)

// parseWebURL normalises an address the way new URL(raw).toString() does for
// the shapes the page accepts: the scheme defaults to https, scheme and host
// are lower case, and an empty path becomes "/".
func parseWebURL(raw string) (normalized, host, code string) {
	candidate := raw
	if !schemePattern.MatchString(candidate) {
		candidate = "https://" + candidate
	}
	u, err := url.Parse(candidate)
	if err != nil || u.Host == "" {
		return "", "", "parse"
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", "", "scheme"
	}
	hostname := strings.ToLower(u.Hostname())
	if hostname == "" {
		return "", "", "parse"
	}
	hostPart := hostname
	if strings.Contains(hostname, ":") {
		hostPart = "[" + hostname + "]"
	}
	if port := u.Port(); port != "" {
		hostPart += ":" + port
	}
	var out strings.Builder
	out.WriteString(scheme)
	out.WriteString("://")
	if u.User != nil {
		out.WriteString(u.User.String())
		out.WriteString("@")
	}
	out.WriteString(hostPart)
	path := u.EscapedPath()
	if path == "" {
		path = "/"
	}
	out.WriteString(path)
	if u.ForceQuery || u.RawQuery != "" {
		out.WriteString("?")
		out.WriteString(u.RawQuery)
	}
	if u.Fragment != "" {
		out.WriteString("#")
		out.WriteString(u.EscapedFragment())
	}
	return out.String(), hostname, ""
}

func sortEntries(entries []map[string]any) {
	sort.SliceStable(entries, func(i, j int) bool {
		return compareNames(asString(entries[i]["name"]), asString(entries[j]["name"])) < 0
	})
}

// compareNames matches localeCompare(..., {sensitivity: 'base', numeric: true})
// for the common case: case-insensitive, with runs of digits compared as
// numbers.
func compareNames(a, b string) int {
	left := []rune(strings.ToLower(a))
	right := []rune(strings.ToLower(b))
	i, j := 0, 0
	for i < len(left) && j < len(right) {
		if isDigit(left[i]) && isDigit(right[j]) {
			startI, startJ := i, j
			for i < len(left) && isDigit(left[i]) {
				i++
			}
			for j < len(right) && isDigit(right[j]) {
				j++
			}
			numA := strings.TrimLeft(string(left[startI:i]), "0")
			numB := strings.TrimLeft(string(right[startJ:j]), "0")
			if len(numA) != len(numB) {
				if len(numA) < len(numB) {
					return -1
				}
				return 1
			}
			if numA != numB {
				if numA < numB {
					return -1
				}
				return 1
			}
			continue
		}
		if left[i] != right[j] {
			if left[i] < right[j] {
				return -1
			}
			return 1
		}
		i++
		j++
	}
	if i < len(left) {
		return 1
	}
	if j < len(right) {
		return -1
	}
	return 0
}

func isDigit(r rune) bool {
	return r >= '0' && r <= '9'
}

func newID() string {
	var bytes [16]byte
	_, _ = rand.Read(bytes[:])
	bytes[6] = (bytes[6] & 0x0f) | 0x40
	bytes[8] = (bytes[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", bytes[0:4], bytes[4:6], bytes[6:8], bytes[8:10], bytes[10:16])
}
