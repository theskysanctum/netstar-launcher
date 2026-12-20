package shell

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

func writeShellTestFile(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestOpenFilesWindowCallsHideLauncher(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)
	if result := s.OpenFiles(); result["ok"] != false || result["error"] != "The file manager is not available." {
		t.Fatalf("OpenFiles without callback = %#v", result)
	}

	opened, hidden := 0, 0
	s.OpenFilesWindow = func() map[string]any {
		opened++
		return map[string]any{"ok": true}
	}
	s.HideWindow = func() { hidden++ }
	if result := s.OpenFiles(); result["ok"] != true {
		t.Fatalf("OpenFiles = %#v", result)
	}
	if opened != 1 || hidden != 1 {
		t.Fatalf("OpenFiles calls = opened %d hidden %d, want 1 and 1", opened, hidden)
	}

	// A refusal is passed through and leaves the launcher on screen.
	s.OpenFilesWindow = func() map[string]any {
		return map[string]any{"ok": false, "error": "The file manager is not available."}
	}
	if result := s.OpenFiles(); result["ok"] != false || result["error"] != "The file manager is not available." {
		t.Fatalf("refused OpenFiles = %#v", result)
	}
	if hidden != 1 {
		t.Fatalf("refused OpenFiles hid the launcher: hidden %d", hidden)
	}
	if result := s.FilesClose(); result["ok"] != true {
		t.Fatalf("FilesClose without callback = %#v", result)
	}
}

func TestFilesBoundCallsUseServiceAndPlatformCallbacks(t *testing.T) {
	dir := t.TempDir()
	appData := t.TempDir()
	profile := filepath.Join(appData, "netstar-shell")
	if err := os.MkdirAll(profile, 0o755); err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(dir, "note.txt")
	writeShellTestFile(t, source, "hello")
	var opened []string
	var trashed []string
	openError := error(nil)
	s := New(profile, "test", true, &deps.Deps{
		ProfileDir: profile,
		AppDataDir: appData,
		ListDrives: func() []deps.Drive {
			return []deps.Drive{{Name: "T:", Path: dir, Total: 10, Free: 5}}
		},
		OpenPath: func(path string) error {
			opened = append(opened, path)
			return openError
		},
		TrashPath: func(path string) error {
			trashed = append(trashed, path)
			return os.Remove(path)
		},
	})

	places := s.FilesPlaces()
	if len(places.Drives) != 1 || places.Drives[0].Name != "T:" || places.Drives[0].Path != dir {
		t.Fatalf("FilesPlaces drives = %#v", places.Drives)
	}
	listed := s.FilesList(dir)
	if !listed.OK || len(listed.Entries) != 1 || listed.Entries[0].Name != "note.txt" {
		t.Fatalf("FilesList = %#v", listed)
	}

	if result := s.FilesCopy(source); result["ok"] != true || result["name"] != "note.txt" {
		t.Fatalf("FilesCopy = %#v", result)
	}
	if result := s.FilesPaste(dir); result["ok"] != true || result["name"] != "note (copy).txt" {
		t.Fatalf("FilesPaste = %#v", result)
	}
	copied := filepath.Join(dir, "note (copy).txt")
	if result := s.FilesRename(copied, "renamed.txt"); result["ok"] != true || result["name"] != "renamed.txt" {
		t.Fatalf("FilesRename = %#v", result)
	}
	renamed := filepath.Join(dir, "renamed.txt")
	if result := s.FilesDelete(renamed); result["ok"] != true {
		t.Fatalf("FilesDelete = %#v", result)
	}
	if len(trashed) != 1 || trashed[0] != renamed {
		t.Fatalf("FilesDelete trashed = %v, want %q", trashed, renamed)
	}

	events := []string{}
	hidden, shown, closed := 0, 0, 0
	s.HideFilesWindow = func() {
		hidden++
		events = append(events, "hide")
	}
	s.ShowFilesWindow = func() {
		shown++
		events = append(events, "show")
	}
	s.CloseFilesWindow = func() {
		closed++
		events = append(events, "close")
	}

	if result := s.FilesOpen(source); result["ok"] != true {
		t.Fatalf("FilesOpen = %#v", result)
	}
	if len(opened) != 1 || opened[0] != source || hidden != 1 || shown != 0 {
		t.Fatalf("FilesOpen success: opened %v hidden %d shown %d", opened, hidden, shown)
	}

	openError = errors.New("No app can open this file.")
	if result := s.FilesOpen(source); result["ok"] != false || result["error"] != "No app can open this file." {
		t.Fatalf("FilesOpen failure = %#v", result)
	}
	if hidden != 2 || shown != 1 {
		t.Fatalf("FilesOpen failure: hidden %d shown %d, want 2 and 1", hidden, shown)
	}

	if result := s.FilesClose(); result["ok"] != true {
		t.Fatalf("FilesClose = %#v", result)
	}
	if closed != 1 {
		t.Fatalf("CloseFilesWindow calls = %d, want 1", closed)
	}
	wantEvents := "hide,hide,show,close"
	gotEvents := ""
	for index, event := range events {
		if index > 0 {
			gotEvents += ","
		}
		gotEvents += event
	}
	if gotEvents != wantEvents {
		t.Fatalf("window events = %q, want %q", gotEvents, wantEvents)
	}
}
