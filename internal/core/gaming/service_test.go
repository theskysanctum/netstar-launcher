package gaming

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

// isolatedEnv points every Windows root the catalog reads at a fresh temp
// folder, so a test never sees launchers installed on the host PC.
type isolatedEnv struct {
	root string
	d    *deps.Deps
	dirs map[string]string
}

func newEnv(t *testing.T) *isolatedEnv {
	t.Helper()
	root := t.TempDir()
	dirs := map[string]string{}
	for _, name := range []string{"ProgramFiles", "ProgramFiles(x86)", "ProgramData", "LOCALAPPDATA", "APPDATA"} {
		dir := filepath.Join(root, name)
		dirs[name] = dir
		t.Setenv(name, dir)
	}
	// Keep the XDG launcher folders inside the test folder so .desktop entries
	// on this PC are never read.
	home := filepath.Join(root, "home")
	xdgData := filepath.Join(root, "xdg-data")
	dirs["HOME"] = home
	dirs["XDG_DATA_HOME"] = xdgData
	t.Setenv("HOME", home)
	t.Setenv("XDG_DATA_HOME", xdgData)
	profile := filepath.Join(root, "profile")
	if err := os.MkdirAll(profile, 0o755); err != nil {
		t.Fatalf("mkdir profile: %v", err)
	}
	return &isolatedEnv{
		root: root,
		dirs: dirs,
		d:    &deps.Deps{ProfileDir: profile, AppDataDir: root},
	}
}

func (e *isolatedEnv) file(t *testing.T, rel string) string {
	t.Helper()
	full := filepath.Join(e.root, rel)
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", rel, err)
	}
	if err := os.WriteFile(full, []byte("x"), 0o644); err != nil {
		t.Fatalf("write %s: %v", rel, err)
	}
	return full
}

func countStores(adult bool) int {
	n := 0
	for _, entry := range catalogStores {
		if entry.Adult == adult {
			n++
		}
	}
	return n
}

func countWebGames(adult bool) int {
	n := 0
	for _, entry := range catalogWebGames {
		if entry.Adult == adult {
			n++
		}
	}
	return n
}

func findMap(t *testing.T, list []map[string]any, id string) map[string]any {
	t.Helper()
	for _, item := range list {
		if item["id"] == id {
			return item
		}
	}
	t.Fatalf("entry %q not found", id)
	return nil
}

func asList(t *testing.T, payload map[string]any, key string) []map[string]any {
	t.Helper()
	value, ok := payload[key].([]map[string]any)
	if !ok {
		t.Fatalf("%s is %T, want []map[string]any", key, payload[key])
	}
	return value
}

func TestListCatalogDetectionAndGating(t *testing.T) {
	env := newEnv(t)
	steam := env.file(t, filepath.Join("ProgramFiles", "Steam", "steam.exe"))
	service := New(env.d)

	locked := service.List(false)
	games := asList(t, locked, "games")
	webGames := asList(t, locked, "webGames")

	if len(games) != countStores(false) {
		t.Fatalf("games = %d, want %d", len(games), countStores(false))
	}
	if len(webGames) != countWebGames(false) {
		t.Fatalf("webGames = %d, want %d", len(webGames), countWebGames(false))
	}
	steamTile := findMap(t, games, "steam")
	if steamTile["target"] != steam {
		t.Fatalf("steam target = %v, want %s", steamTile["target"], steam)
	}
	if steamTile["url"] != "https://store.steampowered.com/" || steamTile["adult"] != false {
		t.Fatalf("steam tile = %#v", steamTile)
	}
	if icon, _ := steamTile["icon"].(string); !strings.HasPrefix(icon, "data:image/svg+xml;base64,") {
		t.Fatalf("steam icon = %q, want bundled svg", icon)
	}
	// A launcher that is not installed has no target but keeps its shop address.
	heroic := findMap(t, games, "heroic")
	if heroic["target"] != "" || heroic["url"] != "https://heroicgameslauncher.com/" {
		t.Fatalf("heroic tile = %#v", heroic)
	}
	if icon, _ := heroic["icon"].(string); !strings.HasPrefix(icon, "data:image/png;base64,") {
		t.Fatalf("heroic icon = %q, want bundled png", icon)
	}
	// A shop without a bundled mark and without a client gets its initial.
	flashpoint := findMap(t, games, "flashpoint")
	if icon, _ := flashpoint["icon"].(string); !strings.HasPrefix(icon, "data:image/svg+xml;charset=utf-8,") {
		t.Fatalf("flashpoint icon = %q, want letter fallback", icon)
	}
	// Adult stores are absent while the Adult section is locked.
	for _, item := range games {
		if item["adult"] == true {
			t.Fatalf("adult store %v listed while locked", item["id"])
		}
	}

	poki := findMap(t, webGames, "web:poki")
	if poki["kind"] != "web" || poki["builtin"] != true || poki["name"] != "Poki" ||
		poki["url"] != "https://poki.com/" || poki["category"] != "arcade" || poki["adult"] != false {
		t.Fatalf("poki tile = %#v", poki)
	}
	if icon, _ := poki["icon"].(string); !strings.HasPrefix(icon, "data:image/svg+xml;charset=utf-8,") {
		t.Fatalf("poki icon = %q, want letter fallback", icon)
	}
	for _, item := range webGames {
		if item["adult"] == true {
			t.Fatalf("adult web game %v listed while locked", item["id"])
		}
	}

	open := service.List(true)
	openGames := asList(t, open, "games")
	openWeb := asList(t, open, "webGames")
	if len(openGames) != len(catalogStores) {
		t.Fatalf("open games = %d, want %d", len(openGames), len(catalogStores))
	}
	if len(openWeb) != len(catalogWebGames) {
		t.Fatalf("open webGames = %d, want %d", len(openWeb), len(catalogWebGames))
	}
	nutaku := findMap(t, openGames, "nutaku")
	if nutaku["adult"] != true || nutaku["category"] != "stores" || nutaku["url"] != "https://www.nutaku.net/" {
		t.Fatalf("nutaku tile = %#v", nutaku)
	}
	adultGame := findMap(t, openWeb, "web:bestporngames")
	if adultGame["adult"] != true || adultGame["name"] != "Best Porn Games" {
		t.Fatalf("adult web game = %#v", adultGame)
	}
}

func TestProgramsAndStartMenuTargets(t *testing.T) {
	env := newEnv(t)
	service := New(env.d)

	// A program added by hand with a matching name supplies the target, and its
	// icon is used when the catalog has no bundled logo of its own.
	addedTarget := filepath.Join(env.root, "elsewhere", "Steam.exe")
	flashpointTarget := filepath.Join(env.root, "elsewhere", "Flashpoint.exe")
	err := os.WriteFile(filepath.Join(env.d.ProfileDir, "programs.json"), []byte(`{
	  "programs": [
	    {"id": "p1", "name": "Steam", "target": "`+strings.ReplaceAll(addedTarget, `\`, `\\`)+`", "icon": "data:image/png;base64,STEAM", "category": "other"},
	    {"id": "p2", "name": "Flashpoint", "target": "`+strings.ReplaceAll(flashpointTarget, `\`, `\\`)+`", "icon": "data:image/png;base64,AAA", "category": "other"}
	  ]
	}`), 0o644)
	if err != nil {
		t.Fatalf("write programs.json: %v", err)
	}
	// A Start Menu shortcut on Windows, or an XDG .desktop entry elsewhere, is
	// the fallback for a launcher with no known folder.
	shortcutTarget := ""
	if runtime.GOOS == "windows" {
		if err := os.MkdirAll(filepath.Join(env.dirs["APPDATA"], "Microsoft", "Windows", "Start Menu", "Programs", "Sub"), 0o755); err != nil {
			t.Fatalf("mkdir start menu: %v", err)
		}
		shortcut := filepath.Join(env.dirs["APPDATA"], "Microsoft", "Windows", "Start Menu", "Programs", "Sub", "Epic Games Launcher.lnk")
		if err := os.WriteFile(shortcut, []byte("lnk"), 0o644); err != nil {
			t.Fatalf("write shortcut: %v", err)
		}
		shortcutTarget = shortcut
	} else if runtime.GOOS == "darwin" {
		app := filepath.Join(env.dirs["HOME"], "Applications", "Epic Games Launcher.app")
		if err := os.MkdirAll(app, 0o755); err != nil {
			t.Fatalf("mkdir mac app: %v", err)
		}
		shortcutTarget = app
	} else {
		desktop := filepath.Join(env.dirs["XDG_DATA_HOME"], "applications", "Sub", "epic-games.desktop")
		if err := os.MkdirAll(filepath.Dir(desktop), 0o755); err != nil {
			t.Fatalf("mkdir applications: %v", err)
		}
		content := "[Desktop Entry]\nType=Application\nName=Epic Games Launcher\nExec=env XDG_SESSION_TYPE=x11 \"/opt/Epic Games/EpicGamesLauncher\" %U\n"
		if err := os.WriteFile(desktop, []byte(content), 0o644); err != nil {
			t.Fatalf("write desktop entry: %v", err)
		}
		shortcutTarget = "/opt/Epic Games/EpicGamesLauncher"
	}

	games := asList(t, service.List(false), "games")
	steam := findMap(t, games, "steam")
	if steam["target"] != addedTarget {
		t.Fatalf("steam target = %v, want %s", steam["target"], addedTarget)
	}
	if icon, _ := steam["icon"].(string); !strings.HasPrefix(icon, "data:image/svg+xml;base64,") {
		t.Fatalf("steam icon = %v, want bundled logo", steam["icon"])
	}
	flashpoint := findMap(t, games, "flashpoint")
	if flashpoint["target"] != flashpointTarget || flashpoint["icon"] != "data:image/png;base64,AAA" {
		t.Fatalf("flashpoint tile = %#v, want added program target and icon", flashpoint)
	}
	epic := findMap(t, games, "epic")
	if epic["target"] != shortcutTarget {
		t.Fatalf("epic target = %v, want %s", epic["target"], shortcutTarget)
	}
}

func TestFaviconCacheShowsOnWebGames(t *testing.T) {
	env := newEnv(t)
	err := os.WriteFile(filepath.Join(env.d.ProfileDir, "favicon-cache.json"),
		[]byte(`{"https://poki.com":{"icon":"data:image/png;base64,CACHED","at":1},"https://flashpointarchive.org":{"icon":"data:image/png;base64,CACHED","at":1}}`), 0o644)
	if err != nil {
		t.Fatalf("write favicon cache: %v", err)
	}
	service := New(env.d)
	result := service.List(false)
	poki := findMap(t, asList(t, result, "webGames"), "web:poki")
	if poki["icon"] != "data:image/png;base64,CACHED" {
		t.Fatalf("poki icon = %v, want cached icon", poki["icon"])
	}
	flashpoint := findMap(t, asList(t, result, "games"), "flashpoint")
	if flashpoint["icon"] != "data:image/png;base64,CACHED" {
		t.Fatalf("flashpoint icon = %v, want cached icon", flashpoint["icon"])
	}
}

func TestLaunch(t *testing.T) {
	env := newEnv(t)
	steam := env.file(t, filepath.Join("ProgramFiles", "Steam", "steam.exe"))
	var launchedFiles []string
	var launchedURLs []string
	env.d.LaunchFile = func(path string, args []string) error {
		launchedFiles = append(launchedFiles, path)
		return nil
	}
	env.d.LaunchURL = func(rawURL string) error {
		launchedURLs = append(launchedURLs, rawURL)
		return nil
	}
	service := New(env.d)
	service.List(false)

	if result := service.Launch("web:poki"); result["ok"] != true {
		t.Fatalf("web launch = %#v", result)
	}
	if len(launchedURLs) != 1 || launchedURLs[0] != "https://poki.com/" {
		t.Fatalf("launched URLs = %v", launchedURLs)
	}

	if result := service.Launch("steam"); result["ok"] != true {
		t.Fatalf("steam launch = %#v", result)
	}
	if len(launchedFiles) != 1 || launchedFiles[0] != steam {
		t.Fatalf("launched files = %v", launchedFiles)
	}

	// A storefront without its client opens its shop address.
	if result := service.Launch("gog"); result["ok"] != true {
		t.Fatalf("gog launch = %#v", result)
	}
	if launchedURLs[len(launchedURLs)-1] != "https://www.gog.com/galaxy" {
		t.Fatalf("launched URLs = %v", launchedURLs)
	}

	if result := service.Launch("no-such-store"); result["ok"] != false || result["error"] != errNotInstalled {
		t.Fatalf("unknown store = %#v", result)
	}
	if result := service.Launch("web:no-such-game"); result["ok"] != false || result["error"] != errWebGameGone {
		t.Fatalf("unknown web game = %#v", result)
	}

	env.d.LaunchFile = func(string, []string) error { return errors.New("blocked by policy") }
	env.d.LaunchURL = func(string) error { return errors.New("brave not found") }
	if result := service.Launch("steam"); result["ok"] != false || result["error"] != "blocked by policy" {
		t.Fatalf("file error = %#v", result)
	}
	if result := service.Launch("web:poki"); result["ok"] != false || result["error"] != "brave not found" {
		t.Fatalf("url error = %#v", result)
	}
}

func TestLaunchWithoutCallbacks(t *testing.T) {
	env := newEnv(t)
	env.file(t, filepath.Join("ProgramFiles", "Steam", "steam.exe"))
	service := New(env.d)
	service.List(false)
	if result := service.Launch("web:poki"); result["ok"] != false || result["error"] != errBraveNeeded {
		t.Fatalf("web launch without callback = %#v", result)
	}
	if result := service.Launch("steam"); result["ok"] != false || result["error"] != errNoLauncher {
		t.Fatalf("file launch without callback = %#v", result)
	}
}

func TestLetterIconMatchesElectron(t *testing.T) {
	poki := letterIcon("Poki", "https://poki.com/")
	if !strings.HasPrefix(poki, "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22") {
		t.Fatalf("poki icon prefix wrong: %s", poki)
	}
	if !strings.Contains(poki, "rgb(26%2C28%2C31)") || !strings.HasSuffix(poki, "%3EP%3C%2Ftext%3E%3C%2Fsvg%3E") {
		t.Fatalf("poki icon does not match Electron: %s", poki)
	}
	adult := letterIcon("Best Porn Games", "https://bestporngames.com/")
	if !strings.Contains(adult, "rgb(27%2C29%2C32)") || !strings.HasSuffix(adult, "%3EB%3C%2Ftext%3E%3C%2Fsvg%3E") {
		t.Fatalf("adult icon does not match Electron: %s", adult)
	}
}

func TestDesktopShortcutParsing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "game.desktop")
	content := "[Desktop Entry]\n# comment\nType=Application\nName=My Launcher\nExec=env FOO=bar \"/opt/My Games/launcher\" --flag %U\n\n[Desktop Action other]\nExec=/should/not/win\n"
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write desktop entry: %v", err)
	}
	name, target := readDesktopShortcut(path)
	if name != "My Launcher" || target != "/opt/My Games/launcher" {
		t.Fatalf("readDesktopShortcut = %q, %q", name, target)
	}
	if missingName, missingTarget := readDesktopShortcut(filepath.Join(t.TempDir(), "missing.desktop")); missingName != "" || missingTarget != "" {
		t.Fatalf("missing desktop entry = %q, %q", missingName, missingTarget)
	}
	if got := desktopExecTarget(`sh -c "echo hi"`); got != "sh" {
		t.Fatalf("desktopExecTarget = %q, want sh", got)
	}
	if got := desktopExecTarget(`/usr/bin/launcher %F`); got != "/usr/bin/launcher" {
		t.Fatalf("desktopExecTarget program = %q", got)
	}
	if got := desktopExecTarget(`%U`); got != "" {
		t.Fatalf("desktopExecTarget field only = %q", got)
	}
	if tokens := splitDesktopExec(`a "b c" d`); len(tokens) != 3 || tokens[1] != "b c" {
		t.Fatalf("splitDesktopExec = %#v", tokens)
	}
}

func TestXdgApplicationDirs(t *testing.T) {
	env := func(values map[string]string) func(string) string {
		return func(key string) string { return values[key] }
	}
	dirs := xdgApplicationDirs(env(map[string]string{"XDG_DATA_HOME": "/tmp/xdg", "HOME": "/home/user"}))
	if len(dirs) < 1 || dirs[0] != filepath.Join("/tmp/xdg", "applications") {
		t.Fatalf("XDG_DATA_HOME dirs = %#v", dirs)
	}
	dirs = xdgApplicationDirs(env(map[string]string{"HOME": "/home/user"}))
	if len(dirs) < 1 || dirs[0] != filepath.Join("/home/user", ".local", "share", "applications") {
		t.Fatalf("HOME dirs = %#v", dirs)
	}
	if dirs = xdgApplicationDirs(env(map[string]string{})); len(dirs) != 2 {
		t.Fatalf("system-only dirs = %#v", dirs)
	}
}

func TestNativeStoreCandidates(t *testing.T) {
	cases := map[string]string{
		"steam":  "com.valvesoftware.Steam",
		"heroic": "com.heroicgameslauncher.hgl",
		"itch":   "io.itch.itch",
	}
	for id, flatpak := range cases {
		names, paths := nativeStoreCandidatesFor("linux", id, "/home/example")
		if len(names) == 0 {
			t.Fatalf("%s has no command names", id)
		}
		foundFlatpak := false
		for _, path := range paths {
			if path == "" {
				t.Fatalf("%s has an empty path", id)
			}
			if strings.Contains(path, flatpak) {
				foundFlatpak = true
			}
		}
		if !foundFlatpak {
			t.Fatalf("%s paths %#v do not include the Flatpak export %s", id, paths, flatpak)
		}
	}
	if names, paths := nativeStoreCandidatesFor("linux", "unknown", "/home/example"); len(names) != 0 || len(paths) != 0 {
		t.Fatalf("unknown store candidates = %#v, %#v", names, paths)
	}
}

func TestMacShortcutsAndNativeStoreCandidates(t *testing.T) {
	dirs := startMenuDirsFor("darwin", func(key string) string {
		if key == "HOME" {
			return "/Users/example"
		}
		return ""
	})
	wantDirs := []string{"/Applications", filepath.Join("/Users/example", "Applications")}
	if strings.Join(dirs, "|") != strings.Join(wantDirs, "|") {
		t.Fatalf("macOS startMenuDirs = %#v, want %#v", dirs, wantDirs)
	}

	root := t.TempDir()
	steamApp := filepath.Join(root, "Steam.app")
	epicApp := filepath.Join(root, "Epic Games Launcher.app")
	for _, dir := range []string{filepath.Join(steamApp, "Contents", "MacOS"), filepath.Join(epicApp, "Contents", "MacOS")} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", dir, err)
		}
	}
	if err := os.WriteFile(filepath.Join(steamApp, "Contents", "MacOS", "steam"), []byte("x"), 0o755); err != nil {
		t.Fatalf("write bundle exe: %v", err)
	}
	service := &Service{}
	service.walkShortcuts(root, 0)
	targets := map[string]string{}
	for _, item := range service.shortcuts {
		targets[item.Name] = item.Target
	}
	if targets["steam"] != steamApp || targets["epic games launcher"] != epicApp {
		t.Fatalf("macOS app shortcuts = %#v", service.shortcuts)
	}
	if len(service.shortcuts) != 2 {
		t.Fatalf("app bundle contents were walked as shortcuts: %#v", service.shortcuts)
	}

	names, paths := nativeStoreCandidatesFor("darwin", "steam", "/Users/example")
	if len(names) != 0 {
		t.Fatalf("macOS steam command names = %#v", names)
	}
	wantPaths := macApplicationPaths("/Users/example", "Steam.app")
	if strings.Join(paths, "|") != strings.Join(wantPaths, "|") {
		t.Fatalf("macOS steam candidates = %#v, want %#v", paths, wantPaths)
	}
	if _, paths := nativeStoreCandidatesFor("darwin", "unknown", "/Users/example"); len(paths) != 0 {
		t.Fatalf("unknown macOS store candidates = %#v", paths)
	}
}

func TestExpandEnv(t *testing.T) {
	t.Setenv("ProgramFiles", filepath.Join(t.TempDir(), "PF"))
	want := filepath.Join(os.Getenv("ProgramFiles"), "Steam", "steam.exe")
	got := expandEnv(`%ProgramFiles%\Steam\steam.exe`)
	got = filepath.FromSlash(strings.ReplaceAll(got, `\`, "/"))
	if got != want {
		t.Fatalf("expandEnv = %q, want %q", got, want)
	}
	if unknown := expandEnv(`%NETSTAR_TEST_MISSING_VAR%\x`); !strings.Contains(unknown, "%NETSTAR_TEST_MISSING_VAR%") {
		t.Fatalf("unknown env var was replaced: %q", unknown)
	}
}
