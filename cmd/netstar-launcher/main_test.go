package main

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/theskysanctum/netstar-launcher/internal/core/media"
)

func TestSelectionResult(t *testing.T) {
	if path, ok := selectionResult("/Applications/Game.app", nil); !ok || path != "/Applications/Game.app" {
		t.Fatalf("selectionResult success = %q, %v", path, ok)
	}
	if _, ok := selectionResult("", nil); ok {
		t.Fatalf("selectionResult empty path should be cancelled")
	}
	if _, ok := selectionResult("/Applications/Game.app", errors.New("dialog failed")); ok {
		t.Fatalf("selectionResult error should fail")
	}
}

func TestLauncherAssetsServesPageWithoutRedirect(t *testing.T) {
	handler := launcherAssets(nil)
	for _, path := range []string{"/src/desktop/", "/src/desktop/index.html", "/", "/index.html"} {
		req := httptest.NewRequest(http.MethodGet, "http://example.invalid"+path, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: status = %d, want 200", path, rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "<title>NetStar Launcher</title>") {
			t.Fatalf("GET %s: response does not contain the launcher page", path)
		}
	}
}

func TestLauncherAssetsServesRelativeAssets(t *testing.T) {
	handler := launcherAssets(nil)
	for _, path := range []string{
		"/src/desktop/desktop.js",
		"/src/desktop/desktop.css",
		"/src/wails-bridge.js",
		"/src/ui-scale.js",
		"/src/menu/menu.css",
		"/src/player/",
		"/src/player/index.html",
		"/src/player/player.js",
		"/src/player/player-bridge.js",
		"/src/shared/media-title.js",
		"/vendor/netstar-core/src/theme/theme.css",
		"/vendor/netstar-core/src/theme/theme.js",
	} {
		req := httptest.NewRequest(http.MethodGet, "http://example.invalid"+path, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: status = %d, want 200", path, rec.Code)
		}
		if rec.Body.Len() == 0 {
			t.Fatalf("GET %s: empty body", path)
		}
	}
}

func TestFilmStreamUsesTokenAndRange(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "Film.mp4")
	body := "0123456789abcdef"
	if err := os.WriteFile(file, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	r := &runner{player: media.NewPlayer()}
	film := r.player.Open(file, "Film")
	token := strings.TrimPrefix(film.Src, "/media/film/")
	handler := launcherAssets(r)

	req := httptest.NewRequest(http.MethodGet, "http://example.invalid"+film.Src, nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.String() != body {
		t.Fatalf("GET film = %d %q", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "video/mp4" {
		t.Fatalf("Content-Type = %q", got)
	}

	req = httptest.NewRequest(http.MethodGet, "http://example.invalid"+film.Src, nil)
	req.Header.Set("Range", "bytes=2-5")
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusPartialContent || rec.Body.String() != "2345" {
		t.Fatalf("Range film = %d %q", rec.Code, rec.Body.String())
	}

	for _, path := range []string{"/media/film/", "/media/film/wrong", "/media/film/" + token + "/x"} {
		req = httptest.NewRequest(http.MethodGet, "http://example.invalid"+path, nil)
		rec = httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("GET %s = %d, want 404", path, rec.Code)
		}
	}

	r.player.Close()
	req = httptest.NewRequest(http.MethodGet, "http://example.invalid"+film.Src, nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("GET closed film = %d, want 404", rec.Code)
	}
}

func TestPlayerWindowOptionsUsesScreen(t *testing.T) {
	tv := &application.Screen{ID: "tv", Name: "TV", Bounds: application.Rect{Width: 1920, Height: 1080}}
	opts := playerWindowOptions(tv)
	if opts.Screen != tv || opts.InitialPosition != application.WindowCentered {
		t.Fatalf("player window placement = %#v", opts)
	}
	if opts.Width != 1920 || opts.Height != 1080 {
		t.Fatalf("player window size = %dx%d, want the chosen screen", opts.Width, opts.Height)
	}
	if !opts.Frameless || !opts.AlwaysOnTop || opts.URL != "/src/player/" {
		t.Fatalf("player window flags = %#v", opts)
	}
	if !opts.Windows.HiddenOnTaskbar || !opts.Mac.DisableEscapeExitsFullscreen ||
		opts.Mac.WebviewPreferences.EnableAutoplayWithoutUserAction != application.Enabled {
		t.Fatalf("player window platform options = %#v", opts)
	}
	fallback := playerWindowOptions(nil)
	if fallback.Screen != nil || fallback.Width != 1280 || fallback.Height != 800 {
		t.Fatalf("player window fallback = %#v", fallback)
	}
}

func TestPlayerPayloadAndPhoneState(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "Film.mkv")
	if err := os.WriteFile(file, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	r := &runner{player: media.NewPlayer()}
	film := r.player.Open(file, "Film")
	if film.Src == "" {
		t.Fatal("no stream URL")
	}

	current := r.playerCurrent()
	if current["src"] != film.Src || current["title"] != "Film" {
		t.Fatalf("playerCurrent = %#v", current)
	}
	if _, hasFile := current["file"]; hasFile {
		t.Fatalf("player page must not receive the file path: %#v", current)
	}

	r.setPlayerState(true, false)
	now := r.playerNowPlaying()
	if now["title"] != "Film" || now["status"] != "Playing" || now["idle"] != false {
		t.Fatalf("now playing = %#v", now)
	}
	frame := []byte{0xff, 0xd8, 0xff, 0xd9}
	r.setPlayerFrame(frame)
	if kind, data := r.playerArtwork(); kind != "image/jpeg" || string(data) != string(frame) {
		t.Fatalf("artwork = %q %v", kind, data)
	}
	if key, _ := r.playerNowPlaying()["artKey"].(string); key == "" {
		t.Fatalf("phone artKey is empty: %#v", r.playerNowPlaying())
	}

	r.quitting.Store(true)
	window := &application.WebviewWindow{}
	r.mu.Lock()
	r.playerWin = window
	r.mu.Unlock()
	r.playerClosed(window)
	if r.playerWin != nil || r.player.IsOpen() {
		t.Fatalf("playerClosed left the player open: win=%v open=%v", r.playerWin != nil, r.player.IsOpen())
	}
	if got := r.playerCurrent(); len(got) != 0 {
		t.Fatalf("playerCurrent after close = %#v", got)
	}
	if got := r.playerNowPlaying(); got["idle"] != true {
		t.Fatalf("now playing after close = %#v", got)
	}
	if _, data := r.playerArtwork(); len(data) != 0 {
		t.Fatal("artwork after close must be empty")
	}
}
