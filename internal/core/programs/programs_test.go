package programs

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", path, err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func findProgram(list map[string]any, id string) map[string]any {
	rows, _ := list["programs"].([]map[string]any)
	for _, row := range rows {
		if row["id"] == id {
			return row
		}
	}
	return nil
}

func programIDs(list map[string]any) []string {
	rows, _ := list["programs"].([]map[string]any)
	out := make([]string, 0, len(rows))
	for _, row := range rows {
		id, _ := row["id"].(string)
		out = append(out, id)
	}
	return out
}

func TestListShippedPermanentAndStored(t *testing.T) {
	profile := t.TempDir()
	appData := t.TempDir()
	base := t.TempDir()

	exeA := filepath.Join(t.TempDir(), "Alpha Tool.exe")
	exeB := filepath.Join(t.TempDir(), "zeta.exe")
	writeFile(t, exeA, "a")
	writeFile(t, exeB, "b")

	store := map[string]any{"programs": []any{
		map[string]any{"id": "p-zeta", "name": "Zeta", "target": exeB, "category": "weird"},
		map[string]any{"id": "p-alpha", "name": "alpha", "target": exeA, "category": "media"},
		map[string]any{"id": "broken", "name": "No Target", "target": ""},
	}}
	data, _ := json.Marshal(store)
	writeFile(t, filepath.Join(profile, "programs.json"), string(data))

	// One cached icon left by the Electron build must be read back.
	iconBytes := []byte{0x89, 0x50, 0x4e, 0x47, 0x01}
	writeFile(t, filepath.Join(profile, "program-icons", "p-alpha.png"), string(iconBytes))

	s := New(&deps.Deps{ProfileDir: profile, AppDataDir: appData})
	s.baseDir = base

	list := s.List(true)
	ids := programIDs(list)

	// Installable family tiles show even when their checkout is missing.
	downloads := findProgram(list, "netstar-downloads")
	if downloads == nil {
		t.Fatalf("netstar-downloads missing from %v", ids)
	}
	if downloads["missing"] != true || downloads["installable"] != true || downloads["shipped"] != true {
		t.Fatalf("unexpected downloads tile: %v", downloads)
	}
	if downloads["tint"] != 25 || downloads["label"] != "Downloads" || downloads["glyph"] != "download" {
		t.Fatalf("unexpected downloads fields: %v", downloads)
	}
	if findProgram(list, "netstar-store") != nil {
		t.Fatalf("netstar-store must be hidden without its checkout")
	}

	// Brave is always listed as a permanent tile.
	brave := findProgram(list, "brave")
	if brave == nil {
		t.Fatalf("brave missing from %v", ids)
	}
	if brave["permanent"] != true || brave["name"] != "Brave" || brave["category"] != "internet" {
		t.Fatalf("unexpected brave tile: %v", brave)
	}
	if _, ok := brave["missing"]; !ok {
		t.Fatalf("check=true must set missing on permanent tiles: %v", brave)
	}

	rows, _ := list["programs"].([]map[string]any)
	seen := map[string]int{}
	for i, row := range rows {
		id, _ := row["id"].(string)
		seen[id] = i
	}
	if seen["p-alpha"] == 0 || seen["p-zeta"] == 0 {
		t.Fatalf("stored programs missing: %v", ids)
	}
	if seen["p-alpha"] > seen["p-zeta"] {
		t.Fatalf("stored programs not sorted A to Z: %v", ids)
	}
	if seen["p-zeta"] < seen["brave"] || seen["netstar-downloads"] > seen["brave"] {
		t.Fatalf("order must be shipped, permanent, stored: %v", ids)
	}
	alpha := findProgram(list, "p-alpha")
	zeta := findProgram(list, "p-zeta")
	if alpha["category"] != "media" || alpha["missing"] != false {
		t.Fatalf("unexpected alpha: %v", alpha)
	}
	if zeta["category"] != "other" || zeta["missing"] != false {
		t.Fatalf("unexpected zeta: %v", zeta)
	}
	wantIcon := "data:image/png;base64," + base64.StdEncoding.EncodeToString(iconBytes)
	if alpha["icon"] != wantIcon {
		t.Fatalf("cached icon not loaded: %q", alpha["icon"])
	}
	if findProgram(list, "broken") != nil {
		t.Fatalf("entry without a target must be skipped")
	}

	// check=false does not add missing to user-added entries.
	unchecked := s.List(false)
	alpha = findProgram(unchecked, "p-alpha")
	if _, ok := alpha["missing"]; ok {
		t.Fatalf("check=false must not add missing: %v", alpha)
	}

	// A checkout beside the launcher makes the tile present.
	writeFile(t, filepath.Join(base, "netstar-store", "package.json"), "{}")
	writeFile(t, filepath.Join(base, "netstar-downloads", "package.json"), "{}")
	withFolders := s.List(true)
	if row := findProgram(withFolders, "netstar-store"); row == nil || row["missing"] != false {
		t.Fatalf("store checkout not found: %v", row)
	}
	if row := findProgram(withFolders, "netstar-downloads"); row == nil || row["missing"] != false {
		t.Fatalf("downloads checkout not found: %v", row)
	}
}

func TestBundledGitIcon(t *testing.T) {
	icon := bundledIcon("git")
	if !strings.HasPrefix(icon, "data:image/svg+xml;base64,") {
		t.Fatalf("git mark not bundled: %q", icon)
	}
	if bundledIcon("vlc") != "" {
		t.Fatalf("unexpected bundled mark for vlc")
	}
}

func TestResolvePathWildcards(t *testing.T) {
	root := t.TempDir()
	if got := resolvePath(filepath.Join(root, "missing.exe")); got != "" {
		t.Fatalf("missing path resolved to %q", got)
	}
	plain := filepath.Join(root, "plain.exe")
	writeFile(t, plain, "x")
	if got := resolvePath(plain); got != plain {
		t.Fatalf("plain path: got %q want %q", got, plain)
	}

	older := filepath.Join(root, "Audacity 1.0", "bin", "Audacity-1.exe")
	newer := filepath.Join(root, "Audacity 2.0", "bin", "Audacity-2.exe")
	writeFile(t, older, "x")
	writeFile(t, newer, "x")
	pattern := filepath.Join(root, "Audacity *", "bin", "Audacity*.exe")
	if got := resolvePath(pattern); got != newer {
		t.Fatalf("wildcard path: got %q want newest %q", got, newer)
	}

	// Wildcard also matches files inside a versioned folder, highest first.
	discordOld := filepath.Join(root, "Discord", "app-1.0", "Discord.exe")
	discordNew := filepath.Join(root, "Discord", "app-2.0", "Discord.exe")
	writeFile(t, discordOld, "x")
	writeFile(t, discordNew, "x")
	discordPattern := filepath.Join(root, "Discord", "app-*", "Discord.exe")
	if got := resolvePath(discordPattern); got != discordNew {
		t.Fatalf("discord wildcard: got %q want %q", got, discordNew)
	}
}

func TestCompareNames(t *testing.T) {
	names := []string{"zeta", "Alpha", "alpha 2", "alpha 10", "beta"}
	sortStrings := func(list []string) []string {
		out := append([]string{}, list...)
		for i := 0; i < len(out); i++ {
			for j := i + 1; j < len(out); j++ {
				if compareNames(out[i], out[j]) > 0 {
					out[i], out[j] = out[j], out[i]
				}
			}
		}
		return out
	}
	got := sortStrings(names)
	want := []string{"Alpha", "alpha 2", "alpha 10", "beta", "zeta"}
	for i := range want {
		if !strings.EqualFold(got[i], want[i]) {
			t.Fatalf("compareNames order: got %v want %v", got, want)
		}
	}
}

func TestAddUpdateRemoveAndLaunch(t *testing.T) {
	profile := t.TempDir()
	appData := t.TempDir()
	exeA := filepath.Join(t.TempDir(), "My Tool.exe")
	exeB := filepath.Join(t.TempDir(), "Other.exe")
	writeFile(t, exeA, "a")
	writeFile(t, exeB, "b")
	dir := t.TempDir()

	var picked string
	var pickOK bool = true
	titleSeen := ""
	d := &deps.Deps{
		ProfileDir: profile,
		AppDataDir: appData,
		PickFile: func(title, button, start string) (string, bool) {
			titleSeen = title
			return picked, pickOK
		},
	}
	var launchedPath string
	var launchedArgs []string
	launchErr := error(nil)
	d.LaunchFile = func(path string, args []string) error {
		launchedPath = path
		launchedArgs = args
		return launchErr
	}
	s := New(d)
	s.baseDir = t.TempDir()

	picked = exeA
	result := s.Add("", "media")
	if result["ok"] != true {
		t.Fatalf("add failed: %v", result)
	}
	if titleSeen != "Add a program" {
		t.Fatalf("picker title: %q", titleSeen)
	}
	added := findProgram(result, "p-alpha")
	if added != nil {
		t.Fatalf("unexpected seeded entry")
	}
	rows, _ := s.List(false)["programs"].([]map[string]any)
	var created map[string]any
	for _, row := range rows {
		if row["name"] == "My Tool" {
			created = row
		}
	}
	if created == nil {
		t.Fatalf("new program not in list: %v", rows)
	}
	if created["category"] != "media" {
		t.Fatalf("category not saved: %v", created)
	}
	newID, _ := created["id"].(string)
	if len(newID) != 36 || strings.Count(newID, "-") != 4 {
		t.Fatalf("id is not a UUID: %q", newID)
	}

	// The store keeps the Electron shape and is sorted.
	var stored struct {
		Programs []struct {
			ID       string `json:"id"`
			Name     string `json:"name"`
			Target   string `json:"target"`
			Category string `json:"category"`
		} `json:"programs"`
	}
	raw, err := os.ReadFile(filepath.Join(profile, "programs.json"))
	if err != nil {
		t.Fatalf("programs.json not written: %v", err)
	}
	if err := json.Unmarshal(raw, &stored); err != nil {
		t.Fatalf("bad programs.json: %v", err)
	}
	if len(stored.Programs) != 1 || stored.Programs[0].Name != "My Tool" || stored.Programs[0].Target != exeA {
		t.Fatalf("unexpected store: %+v", stored)
	}

	// The same file twice is refused.
	dup := s.Add("Second", "media")
	if dup["ok"] != false || dup["error"] != "That program is already here." {
		t.Fatalf("duplicate add: %v", dup)
	}

	// Cancelled add keeps the list and writes nothing new.
	picked = exeB
	pickOK = false
	cancelled := s.Add("Other", "development")
	if cancelled["ok"] != false || cancelled["cancelled"] != true {
		t.Fatalf("cancelled add: %v", cancelled)
	}
	if _, ok := cancelled["programs"]; !ok {
		t.Fatalf("cancelled add must still return programs: %v", cancelled)
	}
	if len(s.List(false)["programs"].([]map[string]any)) == 0 {
		t.Fatalf("list emptied after cancelled add")
	}
	pickOK = true
	picked = exeA

	// PickTarget returns the chosen file.
	pt := s.PickTarget()
	if pt["ok"] != true || pt["target"] != exeA {
		t.Fatalf("pick target: %v", pt)
	}

	// Update checks its inputs.
	if got := s.Update(newID, map[string]any{"target": "  "}); got["error"] != "Choose a program file." {
		t.Fatalf("empty target: %v", got)
	}
	if got := s.Update(newID, map[string]any{"target": filepath.Join(t.TempDir(), "nope.exe")}); got["error"] != "That program could not be found." {
		t.Fatalf("missing target: %v", got)
	}
	if got := s.Update(newID, map[string]any{"target": dir}); got["error"] != "Choose a program file, not a folder." {
		t.Fatalf("folder target: %v", got)
	}
	if got := s.Update("brave", map[string]any{"target": exeB}); got["error"] != "That app is permanent." {
		t.Fatalf("permanent update: %v", got)
	}
	if got := s.Update("netstar-store", map[string]any{"target": exeB}); got["error"] != "That app is permanent." {
		t.Fatalf("shipped update: %v", got)
	}
	if got := s.Update("ghost", map[string]any{"target": exeB}); got["error"] != "That program is not here." {
		t.Fatalf("unknown update: %v", got)
	}

	// Moving to another file with no name keeps a name from the new file.
	quoted := `"` + exeB + `"`
	updated := s.Update(newID, map[string]any{"target": quoted, "name": "", "category": "development", "icon": "not-a-data-url"})
	if updated["ok"] != true {
		t.Fatalf("update failed: %v", updated)
	}
	moved := findProgram(updated, newID)
	if moved == nil || moved["name"] != "Other" || moved["target"] != exeB || moved["category"] != "development" || moved["icon"] != "" {
		t.Fatalf("unexpected updated entry: %v", moved)
	}
	// A valid data URL icon is kept.
	icon := "data:image/png;base64,AAAA"
	withIcon := s.Update(newID, map[string]any{"target": exeB, "name": "Renamed", "icon": icon})
	if withIcon["ok"] != true || findProgram(withIcon, newID)["icon"] != icon {
		t.Fatalf("icon update failed: %v", findProgram(withIcon, newID))
	}

	// Launch runs the program through the callback.
	launched := s.Launch(newID)
	if launched["ok"] != true || launchedPath != exeB || len(launchedArgs) != 0 {
		t.Fatalf("launch: %v path=%q args=%v", launched, launchedPath, launchedArgs)
	}
	launchErr = errors.New("cannot start")
	if failed := s.Launch(newID); failed["ok"] != false || failed["error"] != "cannot start" {
		t.Fatalf("launch error: %v", failed)
	}
	launchErr = nil
	if missing := s.Launch("ghost"); missing["ok"] != false || missing["error"] != "Program not found" {
		t.Fatalf("unknown launch: %v", missing)
	}

	// Remove refuses permanent entries, deletes the file, and updates the store.
	if got := s.Remove("brave"); got["error"] != "That app is permanent." {
		t.Fatalf("permanent remove: %v", got)
	}
	if got := s.Remove("netstar-downloads"); got["error"] != "That app is permanent." {
		t.Fatalf("shipped remove: %v", got)
	}
	if got := s.Remove("ghost"); got["error"] != "That program is not here." {
		t.Fatalf("unknown remove: %v", got)
	}
	removed := s.Remove(newID)
	if removed["ok"] != true || findProgram(removed, newID) != nil {
		t.Fatalf("remove failed: %v", removed)
	}
	raw, _ = os.ReadFile(filepath.Join(profile, "programs.json"))
	if err := json.Unmarshal(raw, &stored); err != nil || len(stored.Programs) != 0 {
		t.Fatalf("store not emptied: %s (%v)", raw, err)
	}
}

func TestAddQuotesAndCleanup(t *testing.T) {
	profile := t.TempDir()
	exe := filepath.Join(t.TempDir(), "quoted.exe")
	writeFile(t, exe, "x")
	d := &deps.Deps{
		ProfileDir: profile,
		AppDataDir: t.TempDir(),
		PickFile:   func(string, string, string) (string, bool) { return exe, true },
	}
	s := New(d)
	s.baseDir = t.TempDir()
	if got := s.Add("Quoted", "internet"); got["ok"] != true {
		t.Fatalf("add: %v", got)
	}
	rows := s.List(false)["programs"].([]map[string]any)
	var id string
	for _, row := range rows {
		if row["name"] == "Quoted" {
			id, _ = row["id"].(string)
		}
	}
	if id == "" {
		t.Fatalf("program not found")
	}
	// A quoted target with the same value is not treated as a move. Windows
	// paths ignore case; on case-sensitive systems a case change is a new path.
	got := s.Update(id, map[string]any{"target": `"` + exe + `"`, "name": "Quoted"})
	if got["ok"] != true {
		t.Fatalf("quoted update: %v", got)
	}
	if runtime.GOOS == "windows" {
		upper := strings.ToUpper(exe)
		got = s.Update(id, map[string]any{"target": `"` + upper + `"`, "name": "Quoted"})
		if got["ok"] != true {
			t.Fatalf("case-changed quoted update: %v", got)
		}
	}
}

func TestLaunchShippedAndExtensionDelegation(t *testing.T) {
	profile := t.TempDir()
	appData := t.TempDir()
	s := New(&deps.Deps{ProfileDir: profile, AppDataDir: appData})
	s.baseDir = t.TempDir()

	// Missing checkout.
	got := s.Launch("netstar-downloads")
	if got["ok"] != false || got["error"] != "NetStar Downloads is not installed beside the launcher." {
		t.Fatalf("missing shipped launch: %v", got)
	}
	// Present checkout still cannot run without Electron.
	writeFile(t, filepath.Join(s.baseDir, "netstar-downloads", "package.json"), "{}")
	got = s.Launch("netstar-downloads")
	if got["ok"] != false || !strings.Contains(asString(got["error"]), "no Electron runtime") {
		t.Fatalf("present shipped launch: %v", got)
	}

	// Extension launch delegates to the extensions service.
	if got := s.Launch("extension:ghost"); got["error"] != "That extension is not installed." {
		t.Fatalf("missing extension launch: %v", got)
	}
	extDir := filepath.Join(appData, "NetStar Shell", "Extensions", "demo")
	writeFile(t, filepath.Join(extDir, "extension.json"), `{"name":"Demo","kind":"app"}`)
	writeFile(t, filepath.Join(extDir, "package.json"), `{"name":"demo"}`)
	got = s.Launch("extension:demo")
	if got["ok"] != false || !strings.Contains(asString(got["error"]), "Electron runtime") {
		t.Fatalf("app extension launch: %v", got)
	}
}

func TestNilDepsDoesNotPanic(t *testing.T) {
	s := New(nil)
	if got := s.PickTarget(); got["ok"] != false {
		t.Fatalf("pick target without deps: %v", got)
	}
	if got := s.Add("", ""); got["ok"] != false {
		t.Fatalf("add without deps: %v", got)
	}
}

func TestUpdateAcceptsAppBundle(t *testing.T) {
	profile := t.TempDir()
	exe := filepath.Join(t.TempDir(), "Tool.exe")
	writeFile(t, exe, "x")
	appBundle := filepath.Join(t.TempDir(), "Tool.app")
	if err := os.MkdirAll(filepath.Join(appBundle, "Contents", "MacOS"), 0o755); err != nil {
		t.Fatalf("mkdir app bundle: %v", err)
	}
	d := &deps.Deps{
		ProfileDir: profile,
		AppDataDir: t.TempDir(),
		PickFile:   func(string, string, string) (string, bool) { return exe, true },
	}
	s := New(d)
	s.baseDir = t.TempDir()
	if got := s.Add("Tool", "utilities"); got["ok"] != true {
		t.Fatalf("add: %v", got)
	}
	rows := s.List(false)["programs"].([]map[string]any)
	id := ""
	for _, row := range rows {
		if row["name"] == "Tool" {
			id, _ = row["id"].(string)
		}
	}
	if id == "" {
		t.Fatalf("added program not found: %v", rows)
	}
	if got := s.Update(id, map[string]any{"target": appBundle}); got["ok"] != true {
		t.Fatalf("update to .app bundle: %v", got)
	}
	rows = s.List(false)["programs"].([]map[string]any)
	found := false
	for _, row := range rows {
		if row["id"] == id {
			found = row["target"] == appBundle
		}
	}
	if !found {
		t.Fatalf("updated target not the app bundle: %v", rows)
	}
	folder := filepath.Join(t.TempDir(), "Folder")
	if err := os.MkdirAll(folder, 0o755); err != nil {
		t.Fatalf("mkdir folder: %v", err)
	}
	if got := s.Update(id, map[string]any{"target": folder}); got["error"] != "Choose a program file, not a folder." {
		t.Fatalf("plain folder target: %v", got)
	}
}

func TestDarwinAppDetectionAndStartFolder(t *testing.T) {
	root := t.TempDir()
	apps := filepath.Join(root, "Applications")
	for _, app := range []string{"Brave Browser.app", "Visual Studio Code.app", "GIMP.app"} {
		if err := os.MkdirAll(filepath.Join(apps, app), 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", app, err)
		}
	}
	brave := filepath.Join(apps, "Brave Browser.app")
	if got := firstAppInRoots([]string{"Brave Browser.app"}, []string{apps}); got != brave {
		t.Fatalf("firstAppInRoots = %q, want %q", got, brave)
	}
	entries := macInstalledAppEntries([]string{apps}, func(name string) (string, error) {
		if name == "git" {
			return "/usr/bin/git", nil
		}
		return "", errors.New("not found")
	})
	byID := map[string]string{}
	for _, entry := range entries {
		byID[entry.ID] = entry.Target
	}
	if byID["vscode"] != filepath.Join(apps, "Visual Studio Code.app") {
		t.Fatalf("vscode target = %q", byID["vscode"])
	}
	if byID["gimp"] != filepath.Join(apps, "GIMP.app") {
		t.Fatalf("gimp target = %q", byID["gimp"])
	}
	if byID["git"] != "/usr/bin/git" {
		t.Fatalf("git target = %q", byID["git"])
	}
	if _, ok := byID["7zip"]; ok {
		t.Fatalf("windows-only 7zip appeared on macOS: %v", entries)
	}
	roots := darwinApplicationRoots("/Users/example")
	if len(roots) != 2 || roots[0] != "/Applications" || roots[1] != filepath.Join("/Users/example", "Applications") {
		t.Fatalf("darwinApplicationRoots = %#v", roots)
	}
	if got := startFolderFor("darwin", func() (string, error) { return "/Users/example", nil }, nil); got != "/Applications" {
		t.Fatalf("macOS start folder = %q", got)
	}
	if got := startFolderFor("linux", func() (string, error) { return "/home/example", nil }, nil); got != "/home/example" {
		t.Fatalf("Linux start folder = %q", got)
	}
}
