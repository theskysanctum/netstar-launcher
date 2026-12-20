package shell

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/media"
)

func writeSparseVideo(t *testing.T, path string, size int64) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.Truncate(size); err != nil {
		f.Close()
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestViewSwitchesKeepCompleteMediaLibrary(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)
	root := t.TempDir()
	mediaA := filepath.Join(root, "mediaA")
	mediaB := filepath.Join(root, "mediaB")
	big := int64(6 * 1024 * 1024)

	// The same tree the real-device check uses: six films in mediaA (two levels
	// deep and one at the depth limit), two in mediaB, and files that must stay
	// out (too deep, too small, not video).
	for _, path := range []string{
		filepath.Join(mediaA, "Alpha Film 1080p.mkv"),
		filepath.Join(mediaA, "Long Film 1080p.mkv"),
		filepath.Join(mediaA, "Unplayable Sample.mkv"),
		filepath.Join(mediaA, "Shallow", "Bravo Film 720p.mkv"),
		filepath.Join(mediaA, "Shallow", "Deeper", "Charlie Film.mkv"),
		filepath.Join(mediaA, "Shallow", "Deeper", "Too Deep", "Delta Deep Film.mkv"),
		filepath.Join(mediaA, "Shallow", "Deeper", "Too Deep", "Fourth Level", "Four Deep Film.mkv"),
		filepath.Join(mediaA, "Tiny Trailer.mp4"),
		filepath.Join(mediaA, "Notes.txt"),
		filepath.Join(mediaB, "Echo Film 1080p.mkv"),
		filepath.Join(mediaB, "Freshly Added 1080p.mp4"),
	} {
		if strings.HasSuffix(path, "Tiny Trailer.mp4") {
			writeSparseVideo(t, path, 1024*1024)
			continue
		}
		writeSparseVideo(t, path, big)
	}
	wantTitles := "Alpha Film|Bravo Film|Charlie Film|Delta Deep Film|Echo Film|Freshly Added|Long Film|Unplayable Sample"
	checkLibrary := func(label string, lib media.Library) {
		t.Helper()
		if len(lib.Folders) != 2 {
			t.Fatalf("%s: folders = %v, want 2", label, lib.Folders)
		}
		titles := make([]string, 0, len(lib.Items))
		for _, item := range lib.Items {
			titles = append(titles, item.Title)
		}
		if got := strings.Join(titles, "|"); got != wantTitles {
			t.Fatalf("%s: titles = %q, want %q", label, got, wantTitles)
		}
	}

	s.d.PickFolders = func(title, button, start string) ([]string, bool) {
		return []string{mediaA, mediaB}, true
	}
	checkLibrary("after add", s.MediaAdd())

	// Force view switches redraw the shelf and must leave the saved library whole.
	for _, style := range []string{"consoleui", "menu", "consoleui", "menu", "consoleui"} {
		merged, err := s.SetPrefs(map[string]any{"viewStyle": style})
		if err != nil {
			t.Fatalf("SetPrefs viewStyle %s: %v", style, err)
		}
		if merged["menuStyle"] != style || s.Prefs()["menuStyle"] != style {
			t.Fatalf("viewStyle %s gave menuStyle %v / %v", style, merged["menuStyle"], s.Prefs()["menuStyle"])
		}
		checkLibrary("view "+style, s.Media())
	}

	// A restart reads media.json again and shows the whole saved library.
	restarted := New(s.d.ProfileDir, "test", true, s.d)
	if got := restarted.Prefs()["menuStyle"]; got != "consoleui" {
		t.Fatalf("restart menuStyle = %v, want consoleui", got)
	}
	checkLibrary("after restart", restarted.Media())

	// A folder change updates the list at once, and the next view switch keeps it.
	removed := s.MediaRemove(mediaB)
	if len(removed.Folders) != 1 || len(removed.Items) != 6 {
		t.Fatalf("after remove = %v / %d items", removed.Folders, len(removed.Items))
	}
	s.d.PickFolders = func(string, string, string) ([]string, bool) { return []string{mediaB}, true }
	checkLibrary("after re-add", s.MediaAdd())
	if _, err := s.SetPrefs(map[string]any{"viewStyle": "menu"}); err != nil {
		t.Fatalf("SetPrefs menu after re-add: %v", err)
	}
	checkLibrary("after re-add and view switch", s.Media())
}

func TestBoundMediaCallsAndPlayer(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)
	folder := filepath.Join(t.TempDir(), "Films")
	filmPath := filepath.Join(folder, "Test.Film.2020.1080p.mkv")
	writeSparseVideo(t, filmPath, 6*1024*1024)

	// The folder picker adds the chosen folder and saves media.json.
	pickerTitle, pickerButton := "", ""
	s.d.PickFolders = func(title, button, start string) ([]string, bool) {
		pickerTitle, pickerButton = title, button
		return []string{folder}, true
	}
	lib := s.MediaAdd()
	if pickerTitle != "Media folders" || pickerButton != "Add" {
		t.Fatalf("picker labels = %q / %q", pickerTitle, pickerButton)
	}
	if len(lib.Folders) != 1 || len(lib.Items) != 1 || lib.Items[0].Title != "Test Film 2020" {
		t.Fatalf("MediaAdd = %#v", lib)
	}
	if _, err := os.Stat(filepath.Join(s.d.ProfileDir, media.FileName)); err != nil {
		t.Fatalf("media.json not saved: %v", err)
	}
	if got := s.Media(); len(got.Items) != 1 || got.Items[0].Path != filmPath {
		t.Fatalf("Media = %#v", got)
	}

	// Cancelling the picker keeps the library as it was.
	s.d.PickFolders = func(string, string, string) ([]string, bool) { return nil, false }
	if cancelled := s.MediaAdd(); len(cancelled.Folders) != 1 || len(cancelled.Items) != 1 {
		t.Fatalf("cancelled MediaAdd = %#v", cancelled)
	}
	if rescanned := s.MediaRescan(); len(rescanned.Items) != 1 {
		t.Fatalf("MediaRescan = %#v", rescanned)
	}

	// Playing a film checks it is in the library, opens the player window and hides the launcher.
	opened := false
	var openedItem media.Item
	hidden := false
	s.OpenMediaPlayer = func(item media.Item) map[string]any {
		opened = true
		openedItem = item
		return map[string]any{"ok": true, "file": item.Path, "title": item.Title}
	}
	s.HideWindow = func() { hidden = true }
	played := s.MediaPlay(filmPath)
	if played["ok"] != true || !opened || !hidden || openedItem.Path != filmPath || openedItem.Title != "Test Film 2020" {
		t.Fatalf("MediaPlay = %#v opened=%v hidden=%v item=%#v", played, opened, hidden, openedItem)
	}

	hidden = false
	opened = false
	if missing := s.MediaPlay(filepath.Join(folder, "Missing.mkv")); missing["ok"] != false || opened || hidden {
		t.Fatalf("missing MediaPlay = %#v", missing)
	}
	if empty := s.MediaPlay(""); empty["ok"] != false || !strings.Contains(empty["error"].(string), "No film") {
		t.Fatalf("empty MediaPlay = %#v", empty)
	}
	if noPlayer := s.MediaPlay(filmPath); noPlayer["ok"] != true {
		t.Fatalf("MediaPlay with player = %#v", noPlayer)
	}

	// The player page's bound calls go through the entry point callbacks.
	current := map[string]any{"open": true, "file": filmPath, "title": "Test Film 2020", "src": "/media/film/token"}
	s.PlayerCurrent = func() map[string]any { return current }
	if got := s.MediaPlayerCurrent(); got["src"] != "/media/film/token" {
		t.Fatalf("MediaPlayerCurrent = %#v", got)
	}
	s.PlayerCurrent = nil
	if got := s.MediaPlayerCurrent(); len(got) != 0 {
		t.Fatalf("MediaPlayerCurrent without callback = %#v", got)
	}
	statePlaying, stateEnded := false, false
	s.SetPlayerState = func(playing, ended bool) {
		statePlaying, stateEnded = playing, ended
	}
	s.MediaPlayerState(true, false)
	if !statePlaying || stateEnded {
		t.Fatalf("MediaPlayerState did not reach callback: %v/%v", statePlaying, stateEnded)
	}

	var frameGot []byte
	s.SetPlayerFrame = func(jpeg []byte) { frameGot = append([]byte(nil), jpeg...) }
	smallJPEG := []byte{0xff, 0xd8, 0xff, 0xd9}
	s.MediaPlayerFrame("data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(smallJPEG))
	if string(frameGot) != string(smallJPEG) {
		t.Fatalf("MediaPlayerFrame decoded = %v, want %v", frameGot, smallJPEG)
	}
	frameGot = nil
	s.MediaPlayerFrame("data:image/png;base64," + base64.StdEncoding.EncodeToString(smallJPEG))
	s.MediaPlayerFrame("data:image/jpeg;base64,not-base64")
	s.MediaPlayerFrame("data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(make([]byte, 512*1024+1)))
	if frameGot != nil {
		t.Fatalf("MediaPlayerFrame accepted a bad data URL: %v", frameGot)
	}

	closed := false
	s.CloseMediaPlayer = func() { closed = true }
	if result := s.MediaPlayerClose(); result["ok"] != true || result["open"] != false || !closed {
		t.Fatalf("MediaPlayerClose = %#v closed=%v", result, closed)
	}

	// Removing the folder empties the library.
	removed := s.MediaRemove(folder)
	if len(removed.Folders) != 0 || len(removed.Items) != 0 {
		t.Fatalf("MediaRemove = %#v", removed)
	}

	// Without a player callback the page gets a clear reason.
	s.OpenMediaPlayer = nil
	s.d.PickFolders = func(string, string, string) ([]string, bool) { return []string{folder}, true }
	s.MediaAdd()
	if result := s.MediaPlay(filmPath); result["ok"] != false || !strings.Contains(result["error"].(string), "player") {
		t.Fatalf("MediaPlay without callback = %#v", result)
	}
}
