package gaming

import (
	"encoding/base64"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

const (
	errBraveNeeded  = "Brave Browser is required for web apps."
	errNotInstalled = "That app is not installed."
	errWebGameGone  = "That web game is not here."
	errNoLauncher   = "Starting programs is not available in the Wails shell yet."
)

// Service lists the Gaming tab's launchers and web games and starts them.
type Service struct {
	d     *deps.Deps
	icons *webIcons

	mu       sync.Mutex
	snapshot map[string]map[string]any

	iconMu    sync.Mutex
	iconCache map[string]string

	webSnapshot []map[string]any
	pending     map[string]map[string]any
	iconTimer   *time.Timer

	// OnGameIcons is called with the web games whose icon arrived.
	OnGameIcons func([]map[string]any)

	shortcutsOnce sync.Once
	shortcuts     []shortcut
}

type shortcut struct {
	Name   string
	Target string
}

type programEntry struct {
	Name   string
	Target string
	Icon   string
}

// New returns the gaming service for the given platform dependencies.
func New(d *deps.Deps) *Service {
	if d == nil {
		d = &deps.Deps{}
	}
	svc := &Service{d: d, icons: newWebIcons(d.ProfileDir), iconCache: map[string]string{}}
	if svc.icons != nil && svc.icons.store != nil {
		svc.icons.store.OnChange(svc.onFavicon)
	}
	return svc
}

// List returns the launcher stores and shipped web games, with the same field
// names and order as electron/gaming.js. Adult stores and games are left out
// when parentalOpen is false.
func (s *Service) List(parentalOpen bool) map[string]any {
	programs := s.programEntries()
	shortcuts := s.startMenuShortcuts()

	games := make([]map[string]any, 0, len(catalogStores))
	for _, entry := range catalogStores {
		if entry.Adult && !parentalOpen {
			continue
		}
		target := ""
		icon := ""
		if added, ok := inApps(entry, programs); ok {
			target = added.Target
			icon = added.Icon
		} else {
			for _, pattern := range entry.Paths {
				candidate := expandEnv(pattern)
				if candidate != "" && exists(candidate) {
					target = candidate
					break
				}
			}
			if target == "" && runtime.GOOS != "windows" {
				target = nativeStorePath(entry.ID)
			}
			if target == "" {
				target = shortcutFor(entry, shortcuts)
			}
		}
		// A bundled logo wins over the executable's icon, as on Electron. A
		// launcher with no bundled mark wears its executable's icon, then its
		// shop's favicon or initial.
		if entry.Icon != "" {
			icon = entry.Icon
		}
		if icon == "" && target != "" {
			icon = s.programIcon(target)
		}
		if icon == "" && entry.URL != "" {
			icon = s.icons.storeFavicon(entry.URL, entry.Name)
		}
		games = append(games, map[string]any{
			"id":       entry.ID,
			"name":     entry.Name,
			"target":   target,
			"url":      entry.URL,
			"adult":    entry.Adult,
			"category": entry.Category,
			"icon":     icon,
		})
	}

	webGames := make([]map[string]any, 0, len(catalogWebGames))
	for _, entry := range catalogWebGames {
		if entry.Adult && !parentalOpen {
			continue
		}
		icon := s.icons.favicon(entry.URL)
		if icon == "" {
			icon = letterIcon(entry.Name, entry.URL)
		}
		webGames = append(webGames, map[string]any{
			"id":       "web:" + entry.ID,
			"kind":     "web",
			"builtin":  true,
			"name":     entry.Name,
			"url":      entry.URL,
			"category": entry.Category,
			"adult":    entry.Adult,
			"icon":     icon,
		})
	}

	snapshot := make(map[string]map[string]any, len(games))
	for _, game := range games {
		if id, ok := game["id"].(string); ok {
			snapshot[id] = game
		}
	}
	if s.OnGameIcons != nil {
		for _, game := range webGames {
			if rawURL, ok := game["url"].(string); ok {
				s.icons.refresh(rawURL)
			}
		}
	}
	s.mu.Lock()
	s.snapshot = snapshot
	s.webSnapshot = webGames
	s.mu.Unlock()

	return map[string]any{"games": games, "webGames": webGames}
}

// onFavicon swaps a fetched icon into the web game tiles that wait for it.
// Icons land a handful at a time, so the tiles are told once per moment
// rather than once per icon.
func (s *Service) onFavicon(origin, icon string) {
	if s.OnGameIcons == nil || icon == "" {
		return
	}
	s.mu.Lock()
	if s.pending == nil {
		s.pending = map[string]map[string]any{}
	}
	for _, game := range s.webSnapshot {
		rawURL, _ := game["url"].(string)
		if !strings.HasPrefix(rawURL, origin) {
			continue
		}
		id, _ := game["id"].(string)
		current, _ := game["icon"].(string)
		if id != "" && icon != current {
			game["icon"] = icon
			s.pending[id] = map[string]any{"id": id, "icon": icon}
		}
	}
	if len(s.pending) > 0 && s.iconTimer == nil {
		s.iconTimer = time.AfterFunc(250*time.Millisecond, s.flushIcons)
	}
	s.mu.Unlock()
}

func (s *Service) flushIcons() {
	s.mu.Lock()
	s.iconTimer = nil
	list := make([]map[string]any, 0, len(s.pending))
	for _, item := range s.pending {
		list = append(list, item)
	}
	s.pending = map[string]map[string]any{}
	callback := s.OnGameIcons
	s.mu.Unlock()
	if callback != nil && len(list) > 0 {
		callback(list)
	}
}

// Launch starts a launcher tile or web game by the id from List. A storefront
// without its client installed opens its shop address instead.
func (s *Service) Launch(id string) map[string]any {
	key := strings.TrimSpace(id)
	if strings.HasPrefix(key, "web:") {
		for _, entry := range catalogWebGames {
			if "web:"+entry.ID == key {
				return s.launchURL(entry.URL)
			}
		}
		return map[string]any{"ok": false, "error": errWebGameGone}
	}

	game, ok := s.lookup(key)
	if !ok {
		// The page normally asks for the list before a click; build it once so a
		// launch still works when it did not.
		s.List(false)
		game, ok = s.lookup(key)
	}
	if !ok {
		return map[string]any{"ok": false, "error": errNotInstalled}
	}
	target, _ := game["target"].(string)
	shopURL, _ := game["url"].(string)
	name, _ := game["name"].(string)
	if target == "" && shopURL != "" {
		return s.launchURL(shopURL)
	}
	if target == "" {
		return map[string]any{"ok": false, "error": name + " is not installed here."}
	}
	return s.launchFile(target)
}

func (s *Service) lookup(id string) (map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	game, ok := s.snapshot[id]
	return game, ok
}

func (s *Service) launchFile(target string) map[string]any {
	if s.d.LaunchFile == nil {
		return map[string]any{"ok": false, "error": errNoLauncher}
	}
	if err := s.d.LaunchFile(target, nil); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{"ok": true}
}

func (s *Service) launchURL(rawURL string) map[string]any {
	if s.d.LaunchURL == nil {
		return map[string]any{"ok": false, "error": errBraveNeeded}
	}
	if err := s.d.LaunchURL(rawURL); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{"ok": true}
}

// programEntries reads the hand-added programs in programs.json. The Electron
// launcher asks programs.list(); the stored entries are the ones that can name
// a launcher this catalog does not know, so the Go service reads them directly.
func (s *Service) programEntries() []programEntry {
	raw := storefile.ReadJSON(filepath.Join(s.d.ProfileDir, "programs.json"), nil)
	var list []any
	switch value := raw.(type) {
	case []any:
		list = value
	case map[string]any:
		if arr, ok := value["programs"].([]any); ok {
			list = arr
		}
	}
	entries := make([]programEntry, 0, len(list))
	for _, item := range list {
		entry, ok := item.(map[string]any)
		if !ok {
			continue
		}
		target, _ := entry["target"].(string)
		if target == "" {
			continue
		}
		name, _ := entry["name"].(string)
		icon, _ := entry["icon"].(string)
		entries = append(entries, programEntry{Name: name, Target: target, Icon: icon})
	}
	return entries
}

func inApps(entry storeEntry, list []programEntry) (programEntry, bool) {
	names := make(map[string]bool, len(entry.Names))
	for _, name := range entry.Names {
		names[strings.ToLower(name)] = true
	}
	for _, program := range list {
		name := strings.ToLower(strings.TrimSpace(program.Name))
		if names[name] {
			return program, true
		}
		base := filepath.Base(program.Target)
		base = strings.TrimSuffix(base, filepath.Ext(base))
		if base != "" && base != "." && names[strings.ToLower(base)] {
			return program, true
		}
	}
	return programEntry{}, false
}

func (s *Service) startMenuShortcuts() []shortcut {
	s.shortcutsOnce.Do(func() {
		for _, dir := range startMenuDirs() {
			s.walkShortcuts(dir, 0)
		}
	})
	return s.shortcuts
}

// walkShortcuts walks a Start Menu Programs folder the way electron/gaming.js
// does: four folder levels deep, one entry per .lnk. On Linux and macOS the
// launchers are XDG .desktop entries, so those folders are walked for .desktop
// files and the Exec line is the target to start.
func (s *Service) walkShortcuts(dir string, depth int) {
	if depth > 4 {
		return
	}
	items, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, item := range items {
		full := filepath.Join(dir, item.Name())
		if item.IsDir() {
			// macOS app bundles are folders, but they are launchers themselves.
			if strings.EqualFold(filepath.Ext(item.Name()), ".app") {
				name := strings.TrimSpace(strings.TrimSuffix(item.Name(), filepath.Ext(item.Name())))
				if name != "" {
					s.shortcuts = append(s.shortcuts, shortcut{Name: strings.ToLower(name), Target: full})
				}
				continue
			}
			s.walkShortcuts(full, depth+1)
			continue
		}
		ext := filepath.Ext(item.Name())
		base := strings.TrimSuffix(item.Name(), ext)
		switch {
		case strings.EqualFold(ext, ".lnk"):
			s.shortcuts = append(s.shortcuts, shortcut{Name: strings.ToLower(strings.TrimSpace(base)), Target: full})
		case runtime.GOOS != "windows" && strings.EqualFold(ext, ".desktop"):
			name, target := readDesktopShortcut(full)
			if target == "" {
				continue
			}
			for _, label := range []string{name, base} {
				label = strings.ToLower(strings.TrimSpace(label))
				if label != "" {
					s.shortcuts = append(s.shortcuts, shortcut{Name: label, Target: target})
				}
			}
		}
	}
}

// readDesktopShortcut returns the Name and the program to start from a
// .desktop entry's [Desktop Entry] group. Field codes (%U, %F and so on) are
// dropped and a leading env assignment is skipped.
func readDesktopShortcut(path string) (name, target string) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", ""
	}
	inEntry := false
	for _, raw := range strings.Split(string(data), "\n") {
		line := strings.TrimSpace(raw)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if strings.HasPrefix(line, "[") {
			inEntry = line == "[Desktop Entry]"
			continue
		}
		if !inEntry {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		switch strings.TrimSpace(key) {
		case "Name":
			if name == "" {
				name = strings.TrimSpace(value)
			}
		case "Exec":
			if target == "" {
				target = desktopExecTarget(value)
			}
		}
	}
	return name, target
}

// desktopExecTarget takes the program from a desktop entry Exec value.
func desktopExecTarget(exec string) string {
	for _, token := range splitDesktopExec(exec) {
		token = strings.TrimSpace(token)
		if token == "" || strings.HasPrefix(token, "%") || token == "env" {
			continue
		}
		// Skip VAR=value prefixes that env(1) accepts before the program.
		if strings.Contains(token, "=") && !strings.ContainsAny(token, `/\`) {
			continue
		}
		return token
	}
	return ""
}

// splitDesktopExec splits an Exec value into words, keeping double-quoted
// sections together and dropping the quotes.
func splitDesktopExec(value string) []string {
	tokens := []string{}
	var current strings.Builder
	quoted := false
	for _, r := range value {
		switch {
		case r == '"':
			quoted = !quoted
		case (r == ' ' || r == '\t') && !quoted:
			if current.Len() > 0 {
				tokens = append(tokens, current.String())
				current.Reset()
			}
		default:
			current.WriteRune(r)
		}
	}
	if current.Len() > 0 {
		tokens = append(tokens, current.String())
	}
	return tokens
}

// startMenuDirs returns the folders that hold launcher shortcuts: the Windows
// Start Menu folders on Windows, the application folders on macOS, and the
// XDG application folders elsewhere.
func startMenuDirs() []string {
	return startMenuDirsFor(runtime.GOOS, os.Getenv)
}

func startMenuDirsFor(goos string, getenv func(string) string) []string {
	if getenv == nil {
		getenv = func(string) string { return "" }
	}
	switch goos {
	case "darwin":
		dirs := []string{"/Applications"}
		if home := strings.TrimSpace(getenv("HOME")); home != "" {
			dirs = append(dirs, filepath.Join(home, "Applications"))
		}
		return dirs
	case "windows":
		dirs := []string{}
		if appData := getenv("APPDATA"); appData != "" {
			dirs = append(dirs, filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs"))
		}
		programData := getenv("ProgramData")
		if programData == "" {
			programData = `C:\ProgramData`
		}
		dirs = append(dirs, filepath.Join(programData, "Microsoft", "Windows", "Start Menu", "Programs"))
		return dirs
	default:
		return xdgApplicationDirs(getenv)
	}
}

// xdgApplicationDirs lists the XDG application folders, newest user entries
// first, then the system ones.
func xdgApplicationDirs(getenv func(string) string) []string {
	dirs := []string{}
	dataHome := strings.TrimSpace(getenv("XDG_DATA_HOME"))
	if dataHome == "" {
		if home := strings.TrimSpace(getenv("HOME")); home != "" {
			dataHome = filepath.Join(home, ".local", "share")
		}
	}
	if dataHome != "" {
		dirs = append(dirs, filepath.Join(dataHome, "applications"))
	}
	dirs = append(dirs, "/usr/local/share/applications", "/usr/share/applications")
	return dirs
}

// nativeStorePath finds a launcher installed for Linux or macOS when the
// catalog's Windows paths do not apply. It looks for the program on PATH and
// then in the usual per-user and Flatpak locations.
func nativeStorePath(id string) string {
	names, paths := nativeStoreCandidates(id)
	for _, name := range names {
		if found, err := exec.LookPath(name); err == nil && found != "" {
			return found
		}
	}
	for _, candidate := range paths {
		if exists(candidate) {
			return candidate
		}
	}
	return ""
}

// nativeStoreCandidates lists the command names and install paths a store's
// native client uses outside Windows.
func nativeStoreCandidates(id string) (names, paths []string) {
	home, _ := os.UserHomeDir()
	return nativeStoreCandidatesFor(runtime.GOOS, id, home)
}

func macApplicationPaths(home string, apps ...string) []string {
	paths := []string{}
	for _, app := range apps {
		paths = append(paths, filepath.Join("/Applications", app))
		if home != "" {
			paths = append(paths, filepath.Join(home, "Applications", app))
		}
	}
	return paths
}

func nativeStoreCandidatesFor(goos, id, home string) (names, paths []string) {
	if goos == "darwin" {
		switch id {
		case "steam":
			paths = macApplicationPaths(home, "Steam.app")
		case "heroic":
			paths = macApplicationPaths(home, "Heroic.app")
		case "itch":
			paths = macApplicationPaths(home, "itch.app")
		}
		return names, paths
	}
	withHome := func(parts ...string) string {
		if home == "" {
			return ""
		}
		return filepath.Join(append([]string{home}, parts...)...)
	}
	switch id {
	case "steam":
		names = []string{"steam", "steam-native"}
		paths = []string{
			"/usr/bin/steam", "/usr/games/steam",
			withHome(".steam", "steam", "steam.sh"),
			withHome(".local", "share", "Steam", "steam.sh"),
			"/var/lib/flatpak/exports/bin/com.valvesoftware.Steam",
			withHome(".local", "share", "flatpak", "exports", "bin", "com.valvesoftware.Steam"),
		}
	case "heroic":
		names = []string{"heroic", "heroic-games-launcher"}
		paths = []string{
			"/usr/bin/heroic", "/opt/Heroic/Heroic",
			withHome(".local", "share", "Heroic", "Heroic"),
			withHome(".local", "bin", "Heroic"),
			"/var/lib/flatpak/exports/bin/com.heroicgameslauncher.hgl",
			withHome(".local", "share", "flatpak", "exports", "bin", "com.heroicgameslauncher.hgl"),
		}
	case "itch":
		names = []string{"itch", "itch-desktop"}
		paths = []string{
			"/usr/bin/itch",
			withHome(".local", "bin", "itch"),
			"/var/lib/flatpak/exports/bin/io.itch.itch",
			withHome(".local", "share", "flatpak", "exports", "bin", "io.itch.itch"),
		}
	}
	kept := []string{}
	for _, candidate := range paths {
		if candidate != "" {
			kept = append(kept, candidate)
		}
	}
	return names, kept
}

func shortcutFor(entry storeEntry, shortcuts []shortcut) string {
	for _, item := range shortcuts {
		for _, name := range entry.Names {
			if item.Name == strings.ToLower(name) {
				return item.Target
			}
		}
	}
	return ""
}

var envPattern = regexp.MustCompile(`%([^%]+)%`)

// expandEnv fills %NAME% from the environment and leaves unknown names alone,
// as gaming.js expand() does.
func expandEnv(value string) string {
	out := envPattern.ReplaceAllStringFunc(value, func(match string) string {
		name := match[1 : len(match)-1]
		if value, ok := os.LookupEnv(name); ok {
			return value
		}
		return match
	})
	// The catalog paths use Windows separators; on other systems turn them into
	// the native separator so an expanded path still resolves.
	if os.PathSeparator != '\\' {
		out = strings.ReplaceAll(out, `\`, "/")
	}
	return out
}

func exists(target string) bool {
	if target == "" {
		return false
	}
	_, err := os.Stat(target)
	return err == nil
}

// programIcon reads a launcher executable's own icon once and keeps it for
// the session, the way electron/gaming.js's iconOf does.
func (s *Service) programIcon(target string) string {
	if target == "" || s.d.ExtractIcon == nil {
		return ""
	}
	s.iconMu.Lock()
	if known, ok := s.iconCache[target]; ok {
		s.iconMu.Unlock()
		return known
	}
	s.iconMu.Unlock()
	icon := ""
	if png, err := s.d.ExtractIcon(target); err == nil && len(png) > 0 {
		icon = "data:image/png;base64," + base64.StdEncoding.EncodeToString(png)
	}
	s.iconMu.Lock()
	s.iconCache[target] = icon
	s.iconMu.Unlock()
	return icon
}
