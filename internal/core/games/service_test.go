package games

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

func newTestService(t *testing.T) (*Service, *deps.Deps) {
	t.Helper()
	root := t.TempDir()
	t.Setenv("APPDATA", filepath.Join(root, "roaming"))
	t.Setenv("ProgramData", filepath.Join(root, "programdata"))
	profile := filepath.Join(root, "profile")
	if err := os.MkdirAll(profile, 0o755); err != nil {
		t.Fatalf("mkdir profile: %v", err)
	}
	d := &deps.Deps{ProfileDir: profile, AppDataDir: root}
	return New(d), d
}

func entriesOf(t *testing.T, result map[string]any) []map[string]any {
	t.Helper()
	list, ok := result["entries"].([]map[string]any)
	if !ok {
		t.Fatalf("entries is %T, want []map[string]any", result["entries"])
	}
	return list
}

func writeStore(t *testing.T, d *deps.Deps, value any) {
	t.Helper()
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		t.Fatalf("marshal store: %v", err)
	}
	if err := os.WriteFile(filepath.Join(d.ProfileDir, FileName), data, 0o644); err != nil {
		t.Fatalf("write games.json: %v", err)
	}
}

func TestPlatforms(t *testing.T) {
	service, _ := newTestService(t)
	platforms := service.Platforms()
	if len(platforms) != 195 {
		t.Fatalf("platforms = %d, want 195", len(platforms))
	}
	first := platforms[0]
	if first["slug"] != "cave3rd" || first["name"] != "Cave 3rd Generation" || first["category"] != "Arcade" {
		t.Fatalf("first platform = %#v", first)
	}
	if platform := findPlatform("MAME"); platform == nil || platform.Slug != "mame" {
		t.Fatalf("findPlatform(MAME) = %#v", platform)
	}
	if platform := findPlatform("no-such-platform"); platform != nil {
		t.Fatalf("findPlatform(unknown) = %#v", platform)
	}
}

func TestListEmptyShape(t *testing.T) {
	service, _ := newTestService(t)
	result := service.List()
	if _, ok := result["entries"].([]map[string]any); !ok {
		t.Fatalf("entries missing or wrong type: %#v", result)
	}
	if len(entriesOf(t, result)) != 0 {
		t.Fatalf("fresh store is not empty: %#v", result)
	}
}

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

func TestAddWebValidationAndShape(t *testing.T) {
	service, _ := newTestService(t)

	empty := service.AddWeb(map[string]any{"url": "  "})
	if empty["ok"] != false || empty["error"] != msgEnterAddress {
		t.Fatalf("empty add = %#v", empty)
	}
	bad := service.AddWeb(map[string]any{"url": "http://"})
	if bad["ok"] != false || bad["error"] != msgNotAddress {
		t.Fatalf("bad add = %#v", bad)
	}
	ftp := service.AddWeb(map[string]any{"url": "ftp://example.com"})
	if ftp["ok"] != false || ftp["error"] != msgWebOnly {
		t.Fatalf("ftp add = %#v", ftp)
	}

	result := service.AddWeb(map[string]any{"url": "www.Example.com", "category": "puzzle"})
	if result["ok"] != true {
		t.Fatalf("add web = %#v", result)
	}
	list := entriesOf(t, result)
	if len(list) != 1 {
		t.Fatalf("entries = %d, want 1", len(list))
	}
	entry := list[0]
	if entry["kind"] != "web" || entry["name"] != "example.com" || entry["url"] != "https://www.example.com/" {
		t.Fatalf("entry = %#v", entry)
	}
	if entry["target"] != "" || entry["platform"] != "" || entry["adult"] != false {
		t.Fatalf("entry fields = %#v", entry)
	}
	if entry["category"] != "puzzle" || entry["padGuard"] != true {
		t.Fatalf("entry category/guard = %#v", entry)
	}
	if art, present := entry["art"]; !present || art != nil {
		t.Fatalf("entry art = %v (present=%v), want null", art, present)
	}
	id, _ := entry["id"].(string)
	if !uuidPattern.MatchString(id) {
		t.Fatalf("id %q is not a v4 uuid", id)
	}
	if icon, _ := entry["icon"].(string); !strings.HasPrefix(icon, "data:image/svg+xml;charset=utf-8,") {
		t.Fatalf("web entry icon = %q, want letter fallback", entry["icon"])
	}

	dup := service.AddWeb(map[string]any{"url": "https://www.example.com"})
	if dup["ok"] != false || dup["error"] != msgAlreadyWeb {
		t.Fatalf("duplicate add = %#v", dup)
	}

	named := service.AddWeb(map[string]any{"url": "example.org/game?a=1#top", "name": "  My Game  ", "category": "space"})
	if named["ok"] != true {
		t.Fatalf("named add = %#v", named)
	}
	found := false
	for _, item := range entriesOf(t, named) {
		if item["name"] == "My Game" {
			found = true
			if item["url"] != "https://example.org/game?a=1#top" || item["category"] != "other" {
				t.Fatalf("named entry = %#v", item)
			}
		}
	}
	if !found {
		t.Fatal("named web game missing from list")
	}
}

func TestAddPcAddsPersistsAndChecksDuplicates(t *testing.T) {
	service, d := newTestService(t)
	gameFile := filepath.Join(t.TempDir(), "MyGame.exe")
	if err := os.WriteFile(gameFile, []byte("MZ"), 0o644); err != nil {
		t.Fatalf("write game file: %v", err)
	}
	var gotTitle, gotStart string
	d.PickFile = func(title, button, start string) (string, bool) {
		gotTitle, gotStart = title, start
		return gameFile, true
	}

	result := service.AddPc("", map[string]any{"category": "action"})
	if result == nil || result["ok"] != true {
		t.Fatalf("add pc = %#v", result)
	}
	if gotTitle != "Add a PC game" {
		t.Fatalf("picker title=%q", gotTitle)
	}
	if runtime.GOOS == "windows" {
		if !strings.HasSuffix(gotStart, filepath.Join("Microsoft", "Windows", "Start Menu", "Programs")) {
			t.Fatalf("picker start=%q, want the Start Menu Programs folder", gotStart)
		}
	} else if home, err := os.UserHomeDir(); err != nil || gotStart != home {
		t.Fatalf("picker start=%q, want home %q (err=%v)", gotStart, home, err)
	}
	list := entriesOf(t, result)
	if len(list) != 1 {
		t.Fatalf("entries = %d, want 1", len(list))
	}
	entry := list[0]
	if entry["kind"] != "pc" || entry["name"] != "MyGame" || entry["target"] != gameFile || entry["category"] != "action" {
		t.Fatalf("entry = %#v", entry)
	}
	if entry["padGuard"] != true || entry["adult"] != false || entry["url"] != "" || entry["platform"] != "" {
		t.Fatalf("entry fields = %#v", entry)
	}

	// The store on disk is {entries: [...]} with the cleaned fields.
	raw, err := os.ReadFile(filepath.Join(d.ProfileDir, FileName))
	if err != nil {
		t.Fatalf("read games.json: %v", err)
	}
	var disk struct {
		Entries []map[string]any `json:"entries"`
	}
	if err := json.Unmarshal(raw, &disk); err != nil {
		t.Fatalf("parse games.json: %v\n%s", err, raw)
	}
	if len(disk.Entries) != 1 || disk.Entries[0]["target"] != gameFile || disk.Entries[0]["padGuard"] != true {
		t.Fatalf("disk entries = %#v", disk.Entries)
	}
	// A previous copy is kept beside the store.
	if _, err := os.Stat(filepath.Join(d.ProfileDir, FileName+".bak")); err == nil {
		t.Fatal("expected no backup before the second write")
	}

	if dup := service.AddPc("", map[string]any{}); dup["ok"] != false || dup["error"] != msgAlreadyHere {
		t.Fatalf("duplicate add = %#v", dup)
	}

	// A new service reads the same store back.
	reloaded := New(d).List()
	if len(entriesOf(t, reloaded)) != 1 || entriesOf(t, reloaded)[0]["target"] != gameFile {
		t.Fatalf("reloaded = %#v", reloaded)
	}

	cancelled := New(d)
	d.PickFile = func(string, string, string) (string, bool) { return "", false }
	if got := cancelled.AddPc("", map[string]any{}); got != nil {
		t.Fatalf("cancelled add = %#v, want nil", got)
	}
	d.PickFile = nil
	if got := cancelled.AddPc("", map[string]any{}); got != nil {
		t.Fatalf("add without picker = %#v, want nil", got)
	}
}

func TestUpdateRemoveAndPersistence(t *testing.T) {
	service, d := newTestService(t)
	added := service.AddWeb(map[string]any{"url": "example.com"})
	id := entriesOf(t, added)[0]["id"].(string)

	updated := service.Update(id, map[string]any{
		"name":     "  Renamed  ",
		"url":      "new.example/path?x=1",
		"category": "rpg",
	})
	if updated["ok"] != true {
		t.Fatalf("update = %#v", updated)
	}
	entry := entriesOf(t, updated)[0]
	if entry["name"] != "Renamed" || entry["url"] != "https://new.example/path?x=1" || entry["category"] != "rpg" {
		t.Fatalf("updated entry = %#v", entry)
	}

	bad := service.Update(id, map[string]any{"url": "ftp://new.example"})
	if bad["ok"] != false || bad["error"] != msgWebOnly {
		t.Fatalf("bad url update = %#v", bad)
	}
	bad = service.Update(id, map[string]any{"url": "http://"})
	if bad["ok"] != false || bad["error"] != msgNotAddress {
		t.Fatalf("bad parse update = %#v", bad)
	}
	missing := service.Update("nope", map[string]any{"name": "X"})
	if missing["ok"] != false || missing["error"] != msgNotHere {
		t.Fatalf("missing update = %#v", missing)
	}

	// The update survived a fresh read of the store.
	reloaded := New(d).List()
	entry = entriesOf(t, reloaded)[0]
	if entry["name"] != "Renamed" || entry["url"] != "https://new.example/path?x=1" {
		t.Fatalf("reloaded after update = %#v", entry)
	}

	removed := service.Remove(id)
	if removed["ok"] != true || len(entriesOf(t, removed)) != 0 {
		t.Fatalf("remove = %#v", removed)
	}
	if again := service.Remove(id); again["ok"] != false || again["error"] != msgNotHere {
		t.Fatalf("second remove = %#v", again)
	}
	if _, err := os.Stat(filepath.Join(d.ProfileDir, FileName+".bak")); err != nil {
		t.Fatalf("expected backup after several writes: %v", err)
	}
}

func TestRomPlatformAndPcUpdates(t *testing.T) {
	service, d := newTestService(t)
	writeStore(t, d, map[string]any{"entries": []any{
		map[string]any{"id": "r1", "kind": "rom", "name": "Old Rom", "target": "/roms/game.zip", "platform": "snes", "padGuard": false},
		map[string]any{"id": "p1", "kind": "pc", "name": "Old PC", "target": "/games/old.exe", "padGuard": true},
	}})

	bad := service.Update("r1", map[string]any{"platform": "not-a-platform"})
	if bad["ok"] != false || bad["error"] != `"not-a-platform" is not a platform NetStar Launcher knows.` {
		t.Fatalf("bad platform = %#v", bad)
	}
	ok := service.Update("r1", map[string]any{"platform": "MAME", "name": "MAME Game"})
	if ok["ok"] != true {
		t.Fatalf("rom update = %#v", ok)
	}
	rom := findEntry(entriesOf(t, ok), "r1")
	if rom["platform"] != "mame" || rom["name"] != "MAME Game" {
		t.Fatalf("rom entry = %#v", rom)
	}

	pcUpdated := service.Update("p1", map[string]any{"target": "/games/new.exe", "padGuard": false})
	if pcUpdated["ok"] != true {
		t.Fatalf("pc update = %#v", pcUpdated)
	}
	pc := findEntry(entriesOf(t, pcUpdated), "p1")
	if pc["target"] != "/games/new.exe" || pc["padGuard"] != false {
		t.Fatalf("pc entry = %#v", pc)
	}
}

func TestLegacyArrayStoreCleaningAndSorting(t *testing.T) {
	service, d := newTestService(t)
	writeStore(t, d, []any{
		map[string]any{"id": "a", "kind": "pc", "name": "game 10", "target": `/x/ten.exe`, "extra": "drop"},
		map[string]any{"id": "b", "kind": "pc", "name": "Game 2", "target": `/x/two.exe`, "category": "bogus", "padGuard": false},
		map[string]any{"id": "c", "kind": "web", "name": "Apple", "url": "https://apple.example/", "icon": "data:image/png;base64,AAA"},
		map[string]any{"id": "d", "kind": "pc", "name": "", "target": "/x/nameless.exe"},
		map[string]any{"id": "e", "kind": "rom", "name": "No platform", "target": "/x/game.zip"},
		map[string]any{"id": "f", "kind": "nope", "name": "Wrong kind", "target": "/x/x.exe"},
		"not an object",
	})

	result := service.List()
	list := entriesOf(t, result)
	if len(list) != 3 {
		t.Fatalf("cleaned entries = %d, want 3: %#v", len(list), list)
	}
	// Case-insensitive natural order: Apple, Game 2, game 10.
	if list[0]["name"] != "Apple" || list[1]["name"] != "Game 2" || list[2]["name"] != "game 10" {
		t.Fatalf("sort order = %v, %v, %v", list[0]["name"], list[1]["name"], list[2]["name"])
	}
	two := list[1]
	if two["category"] != "other" || two["padGuard"] != false || two["adult"] != false {
		t.Fatalf("cleaned pc entry = %#v", two)
	}
	if _, dropped := two["extra"]; dropped {
		t.Fatalf("extra field was kept: %#v", two)
	}
	apple := list[0]
	if apple["icon"] != "data:image/png;base64,AAA" || apple["padGuard"] != true || apple["category"] != "other" {
		t.Fatalf("cleaned web entry = %#v", apple)
	}

	// A broken main file falls back to the .bak copy.
	if err := os.WriteFile(filepath.Join(d.ProfileDir, FileName), []byte("{broken"), 0o644); err != nil {
		t.Fatalf("break store: %v", err)
	}
	if err := os.WriteFile(filepath.Join(d.ProfileDir, FileName+".bak"), []byte(`{"entries":[{"id":"b2","kind":"web","name":"Backup Game","url":"https://backup.example/"}]}`), 0o644); err != nil {
		t.Fatalf("write backup: %v", err)
	}
	backupList := entriesOf(t, service.List())
	if len(backupList) != 1 || backupList[0]["name"] != "Backup Game" {
		t.Fatalf("backup fallback = %#v", backupList)
	}
}

func TestAdultGateAndLaunch(t *testing.T) {
	service, d := newTestService(t)
	writeStore(t, d, map[string]any{"entries": []any{
		map[string]any{"id": "ad", "kind": "pc", "name": "Adult Game", "target": "/games/adult.exe", "adult": true},
		map[string]any{"id": "pc", "kind": "pc", "name": "Plain Game", "target": "/games/plain.exe"},
		map[string]any{"id": "web", "kind": "web", "name": "Web Game", "url": "https://game.example/"},
		map[string]any{"id": "rom", "kind": "rom", "name": "Old Rom", "target": "/roms/old.zip", "platform": "snes"},
	}})

	locked := entriesOf(t, service.List())
	if len(locked) != 3 {
		t.Fatalf("locked entries = %d, want 3", len(locked))
	}
	for _, entry := range locked {
		if entry["id"] == "ad" {
			t.Fatal("adult game listed while locked")
		}
	}
	service.ParentalOpen = func() bool { return true }
	opened := entriesOf(t, service.List())
	if len(opened) != 4 {
		t.Fatalf("opened entries = %d, want 4", len(opened))
	}

	var launchedFiles []string
	var launchedURLs []string
	d.LaunchFile = func(path string, args []string) error {
		launchedFiles = append(launchedFiles, path)
		return nil
	}
	d.LaunchURL = func(rawURL string) error {
		launchedURLs = append(launchedURLs, rawURL)
		return nil
	}

	if result := service.Launch("pc"); result["ok"] != true || result["name"] != "Plain Game" || result["padGuard"] != true {
		t.Fatalf("pc launch = %#v", result)
	}
	if len(launchedFiles) != 1 || launchedFiles[0] != "/games/plain.exe" {
		t.Fatalf("launched files = %v", launchedFiles)
	}
	if result := service.Launch("web"); result["ok"] != true {
		t.Fatalf("web launch = %#v", result)
	}
	if len(launchedURLs) != 1 || launchedURLs[0] != "https://game.example/" {
		t.Fatalf("launched URLs = %v", launchedURLs)
	}
	if result := service.Launch("ad"); result["ok"] != true {
		t.Fatalf("adult launch while open = %#v", result)
	}
	if result := service.Launch("nope"); result["ok"] != false || result["error"] != msgNotHere {
		t.Fatalf("unknown launch = %#v", result)
	}
	if result := service.Launch("rom"); result["ok"] != false || result["error"] != msgNoEmulation {
		t.Fatalf("rom launch = %#v", result)
	}

	// Locked: an adult game refuses to start.
	service.ParentalOpen = nil
	if result := service.Launch("ad"); result["ok"] != false || result["error"] != msgAdultLocked {
		t.Fatalf("adult launch while locked = %#v", result)
	}
	// Callback errors are shown with their real reason.
	d.LaunchFile = func(string, []string) error { return errors.New("no permission") }
	d.LaunchURL = func(string) error { return errors.New("brave missing") }
	if result := service.Launch("pc"); result["ok"] != false || result["error"] != "no permission" {
		t.Fatalf("file error = %#v", result)
	}
	if result := service.Launch("web"); result["ok"] != false || result["error"] != "brave missing" {
		t.Fatalf("url error = %#v", result)
	}
	// Missing callbacks give the same wording as the Electron shell.
	d.LaunchFile = nil
	d.LaunchURL = nil
	if result := service.Launch("pc"); result["ok"] != false || result["error"] != msgNoLauncher {
		t.Fatalf("pc without callback = %#v", result)
	}
	if result := service.Launch("web"); result["ok"] != false || result["error"] != msgBraveNeeded {
		t.Fatalf("web without callback = %#v", result)
	}
}

func TestWebIconsFromCaches(t *testing.T) {
	service, d := newTestService(t)
	writeStore(t, d, map[string]any{"entries": []any{
		map[string]any{"id": "w1", "kind": "web", "name": "Logo Site", "url": "https://logo.example/"},
		map[string]any{"id": "w2", "kind": "web", "name": "Cached Site", "url": "https://cached.example/"},
		map[string]any{"id": "w3", "kind": "web", "name": "Letter Site", "url": "https://letter.example/"},
	}})
	if err := os.MkdirAll(filepath.Join(d.ProfileDir, "site-icons"), 0o755); err != nil {
		t.Fatalf("mkdir site-icons: %v", err)
	}
	if err := os.WriteFile(filepath.Join(d.ProfileDir, "site-icons", "logo.example.svg"), []byte("<svg/>"), 0o644); err != nil {
		t.Fatalf("write site icon: %v", err)
	}
	if err := os.WriteFile(filepath.Join(d.ProfileDir, "favicon-cache.json"),
		[]byte(`{"https://cached.example":{"icon":"data:image/png;base64,FAV","at":1},"https://cached.example:bad":{}}`), 0o644); err != nil {
		t.Fatalf("write favicon cache: %v", err)
	}
	list := entriesOf(t, service.List())
	byID := map[string]map[string]any{}
	for _, entry := range list {
		byID[entry["id"].(string)] = entry
	}
	if icon := byID["w1"]["icon"].(string); icon != "data:image/svg+xml;base64,PHN2Zy8+" {
		t.Fatalf("site icon = %q", icon)
	}
	if icon := byID["w2"]["icon"].(string); icon != "data:image/png;base64,FAV" {
		t.Fatalf("cached icon = %q", icon)
	}
	if icon := byID["w3"]["icon"].(string); !strings.HasPrefix(icon, "data:image/svg+xml;charset=utf-8,") {
		t.Fatalf("letter icon = %q", icon)
	}
}

func TestPadGuardCallbacks(t *testing.T) {
	service, d := newTestService(t)
	var armed []string
	cancels := 0
	var forgotten []string
	service.OnGuardArm = func(label, target string) {
		armed = append(armed, label+"|"+target)
	}
	service.OnGuardCancel = func() { cancels++ }
	service.OnGuardForget = func(target string) { forgotten = append(forgotten, target) }

	writeStore(t, d, map[string]any{"entries": []any{
		map[string]any{"id": "p1", "kind": "pc", "name": "Old PC", "target": "/games/old.exe", "padGuard": true},
		map[string]any{"id": "p2", "kind": "pc", "name": "Free PC", "target": "/games/free.exe", "padGuard": false},
	}})
	d.LaunchFile = func(path string, args []string) error { return nil }
	if result := service.Launch("p1"); result["ok"] != true {
		t.Fatalf("guarded launch = %#v", result)
	}
	if len(armed) != 1 || armed[0] != "Old PC|/games/old.exe" {
		t.Fatalf("armed = %#v", armed)
	}
	d.LaunchFile = func(path string, args []string) error { return errors.New("launch failed") }
	if result := service.Launch("p1"); result["ok"] != false {
		t.Fatalf("failed launch = %#v", result)
	}
	if len(armed) != 2 || cancels != 1 {
		t.Fatalf("failed launch armed=%#v cancels=%d", armed, cancels)
	}
	// An unguarded game never arms or cancels the guard.
	d.LaunchFile = func(path string, args []string) error { return nil }
	if result := service.Launch("p2"); result["ok"] != true {
		t.Fatalf("unguarded launch = %#v", result)
	}
	if len(armed) != 2 || cancels != 1 {
		t.Fatalf("unguarded game touched guard: armed=%#v cancels=%d", armed, cancels)
	}

	// A name-only edit leaves the guard alone.
	if result := service.Update("p1", map[string]any{"name": "New Name"}); result["ok"] != true {
		t.Fatalf("rename = %#v", result)
	}
	if len(forgotten) != 0 {
		t.Fatalf("rename forgot guard: %#v", forgotten)
	}
	// Switching the guard off forgets the game's executable.
	if result := service.Update("p1", map[string]any{"padGuard": false}); result["ok"] != true {
		t.Fatalf("opt out = %#v", result)
	}
	if len(forgotten) != 1 || forgotten[0] != "/games/old.exe" {
		t.Fatalf("opt-out forgotten = %#v", forgotten)
	}

	// Changing the target while guarded forgets both the new and the old target.
	writeStore(t, d, map[string]any{"entries": []any{
		map[string]any{"id": "p1", "kind": "pc", "name": "Old PC", "target": "/games/old.exe", "padGuard": true},
	}})
	forgotten = nil
	if result := service.Update("p1", map[string]any{"target": "/games/new.exe"}); result["ok"] != true {
		t.Fatalf("retarget = %#v", result)
	}
	if len(forgotten) != 2 || forgotten[0] != "/games/new.exe" || forgotten[1] != "/games/old.exe" {
		t.Fatalf("retarget forgotten = %#v", forgotten)
	}

	// Removing a guarded game forgets it; removing an unguarded game does not.
	writeStore(t, d, map[string]any{"entries": []any{
		map[string]any{"id": "p1", "kind": "pc", "name": "Old PC", "target": "/games/old.exe", "padGuard": true},
		map[string]any{"id": "p2", "kind": "pc", "name": "Free PC", "target": "/games/free.exe", "padGuard": false},
	}})
	forgotten = nil
	if result := service.Remove("p1"); result["ok"] != true {
		t.Fatalf("remove guarded = %#v", result)
	}
	if result := service.Remove("p2"); result["ok"] != true {
		t.Fatalf("remove unguarded = %#v", result)
	}
	if len(forgotten) != 1 || forgotten[0] != "/games/old.exe" {
		t.Fatalf("remove forgotten = %#v", forgotten)
	}
}
