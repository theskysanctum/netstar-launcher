package shell

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

type launchRecorder struct {
	files []string
	urls  []string
}

func newTestShell(t *testing.T, rec *launchRecorder) *Shell {
	t.Helper()
	appData := t.TempDir()
	profile := filepath.Join(appData, "netstar-shell")
	if err := os.MkdirAll(profile, 0o755); err != nil {
		t.Fatal(err)
	}
	d := &deps.Deps{
		ProfileDir: profile,
		AppDataDir: appData,
		LaunchFile: func(path string, args []string) error {
			rec.files = append(rec.files, path)
			return nil
		},
		LaunchURL: func(url string) error {
			rec.urls = append(rec.urls, url)
			return nil
		},
		PickFile: func(title, button, start string) (string, bool) {
			return filepath.Join(profile, "picked.png"), true
		},
	}
	return New(profile, "test", true, d)
}

func TestBoundSiteCalls(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)

	payload := s.Sites()
	sites, _ := payload["sites"].([]map[string]any)
	if len(sites) == 0 {
		t.Fatalf("Sites returned no sites: %v", payload)
	}
	if _, ok := payload["sorts"]; !ok {
		t.Fatalf("Sites payload has no sorts")
	}

	added := s.AddSite(map[string]any{"name": "Example", "url": "https://example.com/", "kind": "video"})
	if added["ok"] != true {
		t.Fatalf("AddSite failed: %v", added)
	}
	id := ""
	rows, _ := added["added"].([]map[string]any)
	for _, row := range rows {
		if row["name"] == "Example" {
			id, _ = row["id"].(string)
		}
	}
	if id == "" {
		t.Fatalf("added site has no id: %v", added["added"])
	}

	edited := s.EditSite(id, map[string]any{"name": "Example Two", "url": "https://example.com/"})
	if edited["ok"] != true {
		t.Fatalf("EditSite failed: %v", edited)
	}
	removed := s.RemoveSite(id)
	if removed["ok"] != true {
		t.Fatalf("RemoveSite failed: %v", removed)
	}

	launched := s.LaunchSite("builtin:youtube")
	if launched["ok"] != true {
		t.Fatalf("LaunchSite failed: %v", launched)
	}
	if len(rec.urls) != 1 || !strings.Contains(rec.urls[0], "youtube.com") {
		t.Fatalf("LaunchSite did not call LaunchURL: %v", rec.urls)
	}

	// A custom icon picked through the file picker comes back as a data URL.
	if err := os.WriteFile(filepath.Join(s.d.ProfileDir, "picked.png"), []byte{0x89, 'P', 'N', 'G'}, 0o644); err != nil {
		t.Fatal(err)
	}
	icon := s.PickIcon()
	if icon["ok"] != true || !strings.HasPrefix(icon["dataUrl"].(string), "data:image/png;base64,") {
		t.Fatalf("PickIcon failed: %v", icon)
	}
}

func TestBoundProgramAndExtensionCalls(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)

	programs := s.Programs()
	rows, _ := programs["programs"].([]map[string]any)
	if len(rows) == 0 {
		t.Fatalf("Programs returned no rows: %v", programs)
	}

	// A new program comes from the file picker; point the picker at a real temp file.
	exe := filepath.Join(t.TempDir(), "hello.exe")
	if err := os.WriteFile(exe, []byte("MZ"), 0o644); err != nil {
		t.Fatal(err)
	}
	s.d.PickFile = func(title, button, start string) (string, bool) { return exe, true }
	added := s.AddProgram("Hello", "utilities")
	if added["ok"] != true {
		t.Fatalf("AddProgram failed: %v", added)
	}
	var addedID string
	addRows, _ := added["programs"].([]map[string]any)
	for _, row := range addRows {
		if row["name"] == "Hello" {
			addedID, _ = row["id"].(string)
		}
	}
	if addedID == "" {
		t.Fatalf("added program not in list: %v", added)
	}

	if got := s.LaunchProgram(addedID); got["ok"] != true {
		t.Fatalf("LaunchProgram failed: %v", got)
	}
	if len(rec.files) != 1 || rec.files[0] != exe {
		t.Fatalf("LaunchProgram did not start the file: %v", rec.files)
	}
	if got := s.RemoveProgram(addedID); got["ok"] != true {
		t.Fatalf("RemoveProgram failed: %v", got)
	}

	// An extension folder in the shared folder shows up on the Extensions call.
	extDir := filepath.Join(s.d.AppDataDir, "NetStar Shell", "Extensions", "hello-ext")
	if err := os.MkdirAll(extDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(extDir, "extension.json"), []byte(`{"name":"Hello Ext","description":"Says hi","version":"1.0.0","kind":"python"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(extDir, "main.py"), []byte("print('hi')\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	exts := s.Extensions()
	found := false
	for _, ext := range exts {
		if ext["id"] == "hello-ext" && ext["name"] == "Hello Ext" {
			found = true
		}
	}
	if !found {
		t.Fatalf("Extensions did not list the test extension: %v", exts)
	}
}

func TestBoundGamingAndGamesCalls(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)

	gaming := s.Gaming()
	games, _ := gaming["games"].([]map[string]any)
	webGames, _ := gaming["webGames"].([]map[string]any)
	if len(games) == 0 || len(webGames) < 500 {
		t.Fatalf("Gaming returned too little: %d games, %d web games", len(games), len(webGames))
	}
	firstWebID, _ := webGames[0]["id"].(string)
	if got := s.LaunchGame(firstWebID); got["ok"] != true {
		t.Fatalf("LaunchGame failed: %v", got)
	}
	if len(rec.urls) != 1 {
		t.Fatalf("LaunchGame did not call LaunchURL: %v", rec.urls)
	}

	platforms := s.GamePlatforms()
	if len(platforms) == 0 {
		t.Fatalf("GamePlatforms returned no rows")
	}

	added := s.AddWebGame(map[string]any{"name": "Test Web Game", "url": "https://example.com/play"})
	if added["ok"] != true {
		t.Fatalf("AddWebGame failed: %v", added)
	}
	var gameID string
	entries, _ := added["entries"].([]map[string]any)
	for _, row := range entries {
		if row["name"] == "Test Web Game" {
			gameID, _ = row["id"].(string)
		}
	}
	if gameID == "" {
		t.Fatalf("web game not in entries: %v", added)
	}
	if got := s.LaunchMyGame(gameID); got["ok"] != true {
		t.Fatalf("LaunchMyGame failed: %v", got)
	}
	if len(rec.urls) != 2 {
		t.Fatalf("LaunchMyGame did not call LaunchURL: %v", rec.urls)
	}
	removed := s.RemoveGame(gameID)
	if removed["ok"] != true {
		t.Fatalf("RemoveGame failed: %v", removed)
	}

	list := s.MyGames()
	if _, ok := list["entries"]; !ok {
		t.Fatalf("MyGames has no entries key: %v", list)
	}
}

func TestBoundEmulationAndPhoneCalls(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)

	roms := t.TempDir()
	if got := s.SetGamingPath("roms", roms); got["ok"] != true {
		t.Fatalf("SetGamingPath failed: %v", got)
	}
	scan := s.Emulation()
	if scan == nil {
		t.Fatalf("Emulation returned nil")
	}
	manage := s.EmulationManage()
	if manage == nil {
		t.Fatalf("EmulationManage returned nil")
	}

	// The phone server is not started in this test; state still answers.
	state := s.LinkState()
	if state == nil {
		t.Fatalf("LinkState returned nil")
	}
	if _, ok := state["running"]; !ok {
		t.Fatalf("LinkState has no running field: %v", state)
	}
	if devices := s.LinkDevices(); len(devices) != 0 {
		t.Fatalf("LinkDevices should start empty: %v", devices)
	}
	rotated := s.LinkNewCode()
	if rotated == nil {
		t.Fatalf("LinkNewCode returned nil")
	}
	if got := s.LinkRemoveAll(); got == nil {
		t.Fatalf("LinkRemoveAll returned nil")
	}
}
