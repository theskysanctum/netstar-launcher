package main

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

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

func TestPanelBounds(t *testing.T) {
	tests := []struct {
		name     string
		workArea application.Rect
		want     launcherBounds
	}{
		{"full HD work area", application.Rect{Width: 1920, Height: 1020}, launcherBounds{X: 14, Y: 374, Width: 521, Height: 646}},
		{"125 percent DIPs", application.Rect{Width: 1536, Height: 816}, launcherBounds{X: 12, Y: 246, Width: 460, Height: 570}},
		{"4K work area", application.Rect{Width: 3840, Height: 2100}, launcherBounds{X: 28, Y: 770, Width: 1073, Height: 1330}},
		{"short work area", application.Rect{Width: 1024, Height: 300}, launcherBounds{X: 12, Y: 24, Width: 223, Height: 276}},
	}
	for _, tc := range tests {
		if got := panelBounds(tc.workArea); got != tc.want {
			t.Errorf("%s: panelBounds = %#v, want %#v", tc.name, got, tc.want)
		}
	}
}

func TestLauncherWindowBounds(t *testing.T) {
	screen := &application.Screen{
		Bounds:   application.Rect{X: 0, Y: 0, Width: 1536, Height: 864},
		WorkArea: application.Rect{X: 0, Y: 0, Width: 1536, Height: 816},
	}
	if got := launcherWindowBounds(screen, true); got != (launcherBounds{X: 12, Y: 246, Width: 460, Height: 570}) {
		t.Fatalf("panel bounds = %#v", got)
	}
	if got := launcherWindowBounds(screen, false); got != (launcherBounds{X: 0, Y: 0, Width: 1536, Height: 864}) {
		t.Fatalf("display bounds = %#v", got)
	}
	// With Explorer's taskbar hidden the panel uses the whole display, so its
	// foot sits on the bottom edge where the taskbar was.
	if got := launcherWindowBoundsFor(screen, true, true); got != (launcherBounds{X: 12, Y: 294, Width: 460, Height: 570}) {
		t.Fatalf("taskbar-hidden panel bounds = %#v", got)
	}
	if got := launcherWindowBoundsFor(screen, false, true); got != (launcherBounds{X: 0, Y: 0, Width: 1536, Height: 864}) {
		t.Fatalf("taskbar-hidden display bounds = %#v", got)
	}
	if !launcherPanel("menu", false, false) || launcherPanel("menu", true, false) ||
		launcherPanel("menu", false, true) || launcherPanel("consoleui", false, false) {
		t.Fatal("launcherPanel chose the wrong view shape")
	}
}

func TestLauncherWindowOptions(t *testing.T) {
	bounds := launcherBounds{X: 12, Y: 246, Width: 460, Height: 570}
	normal := launcherWindowOptions(false, bounds)
	if normal.StartState != application.WindowStateNormal || !normal.Frameless || !normal.DisableResize || !normal.AlwaysOnTop {
		t.Fatalf("normal launcher window flags = %#v", normal)
	}
	if normal.InitialPosition != application.WindowXY || normal.X != 12 || normal.Y != 246 || normal.Width != 460 || normal.Height != 570 {
		t.Fatalf("normal launcher window placement = %#v", normal)
	}
	if normal.BackgroundType != application.BackgroundTypeTransparent || !normal.Windows.HiddenOnTaskbar || !normal.Windows.DisableFramelessWindowDecorations {
		t.Fatalf("normal launcher window style = %#v", normal)
	}
	if normal.MinWidth != 0 || normal.MinHeight != 0 {
		t.Fatalf("normal launcher window constraints = %d x %d, want none", normal.MinWidth, normal.MinHeight)
	}
	windowed := launcherWindowOptions(true, launcherBounds{})
	if windowed.StartState != application.WindowStateNormal || windowed.Frameless || windowed.DisableResize || windowed.AlwaysOnTop {
		t.Fatalf("windowed launcher flags = %#v", windowed)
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
		"/src/wails-runtime.js",
		"/src/wails-bridge.js",
		"/src/ui-scale.js",
		"/src/menu/",
		"/src/menu/menu.css",
		"/src/menu/menu.js",
		"/src/status/",
		"/src/status/status.js",
		"/src/status/status.css",
		"/src/keyboard/",
		"/src/wails-keyboard-bridge.js",
		"/vendor/netstar-core/src/keyboard/keyboard.js",
		"/vendor/netstar-core/src/keyboard/keyboard.css",
		"/vendor/netstar-core/src/keyboard/words.js",
		"/src/player/",
		"/src/player/index.html",
		"/src/player/player.js",
		"/src/player/player-bridge.js",
		"/src/files/",
		"/src/files/index.html",
		"/src/files/files.js",
		"/src/files/files-bridge.js",
		"/src/files/files.css",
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

func TestLauncherAssetsServesSiteIcons(t *testing.T) {
	profile := filepath.Join(t.TempDir(), "netstar-shell")
	icons := filepath.Join(profile, "site-icons")
	if err := os.MkdirAll(icons, 0o755); err != nil {
		t.Fatal(err)
	}
	body := "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>"
	if err := os.WriteFile(filepath.Join(icons, "logo.example.svg"), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	r := &runner{profileDir: profile}
	handler := launcherAssets(r)

	req := httptest.NewRequest(http.MethodGet, "http://example.invalid/site-icons/logo.example.svg", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.String() != body {
		t.Fatalf("GET site icon = %d %q", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "image/svg+xml" {
		t.Fatalf("Content-Type = %q", got)
	}

	for _, tc := range []struct {
		method string
		path   string
		want   int
	}{
		{http.MethodGet, "/site-icons/missing.svg", http.StatusNotFound},
		{http.MethodGet, "/site-icons/logo.example.exe", http.StatusNotFound},
		{http.MethodGet, "/site-icons/sub/logo.example.svg", http.StatusNotFound},
		{http.MethodGet, "/site-icons/..%2Fsecret.svg", http.StatusNotFound},
		{http.MethodGet, "/site-icons/", http.StatusNotFound},
		{http.MethodPost, "/site-icons/logo.example.svg", http.StatusMethodNotAllowed},
	} {
		req := httptest.NewRequest(tc.method, "http://example.invalid"+tc.path, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != tc.want {
			t.Fatalf("%s %s = %d, want %d", tc.method, tc.path, rec.Code, tc.want)
		}
	}

	withoutProfile := launcherAssets(nil)
	req = httptest.NewRequest(http.MethodGet, "http://example.invalid/site-icons/logo.example.svg", nil)
	rec = httptest.NewRecorder()
	withoutProfile.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("site icon without profile = %d, want 404", rec.Code)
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

func TestFilesWindowOptionsUsesScreen(t *testing.T) {
	tv := &application.Screen{ID: "tv", Name: "TV", Bounds: application.Rect{Width: 1920, Height: 1080}}
	opts := filesWindowOptions(tv)
	if opts.Title != "Files" {
		t.Fatalf("files window title = %q, want Files", opts.Title)
	}
	if opts.Screen != tv || opts.InitialPosition != application.WindowCentered {
		t.Fatalf("files window placement = %#v", opts)
	}
	if opts.Width != 1920 || opts.Height != 1080 {
		t.Fatalf("files window size = %dx%d, want the chosen screen", opts.Width, opts.Height)
	}
	if !opts.Frameless || !opts.AlwaysOnTop || !opts.DisableResize || opts.URL != "/src/files/" {
		t.Fatalf("files window flags = %#v", opts)
	}
	if opts.BackgroundType != application.BackgroundTypeTransparent {
		t.Fatalf("files window background type = %v, want transparent", opts.BackgroundType)
	}
	if !opts.Windows.HiddenOnTaskbar || !opts.Windows.DisableFramelessWindowDecorations {
		t.Fatalf("files window Windows options = %#v", opts.Windows)
	}
	if !opts.Mac.DisableEscapeExitsFullscreen {
		t.Fatalf("files window Mac options = %#v", opts.Mac)
	}
	fallback := filesWindowOptions(nil)
	if fallback.Screen != nil || fallback.Width != 1280 || fallback.Height != 800 {
		t.Fatalf("files window fallback = %#v", fallback)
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
	window := &fakePlayerWindow{}
	r.mu.Lock()
	r.playerWin = window
	r.mu.Unlock()
	r.playerClosed(window)
	if r.playerWin != nil || r.player.Current() != (media.Film{}) {
		t.Fatalf("playerClosed left the player open: win=%v current=%#v", r.playerWin != nil, r.player.Current())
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

// fakePlayerWindow stands in for the Wails film player window without a
// display. Close runs the registered closing hook the way Wails does.
type fakePlayerWindow struct {
	mu           sync.Mutex
	options      application.WebviewWindowOptions
	events       []string
	shown        int
	focused      int
	fullscreened int
	alwaysOnTop  bool
	closed       int
	closing      func()
	onShow       func()
}

func (f *fakePlayerWindow) Emit(name string, payload any) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.events = append(f.events, name)
}

func (f *fakePlayerWindow) Show() {
	f.mu.Lock()
	f.shown++
	hook := f.onShow
	f.mu.Unlock()
	if hook != nil {
		hook()
	}
}

func (f *fakePlayerWindow) Focus() {
	f.mu.Lock()
	f.focused++
	f.mu.Unlock()
}

func (f *fakePlayerWindow) Fullscreen() {
	f.mu.Lock()
	f.fullscreened++
	f.mu.Unlock()
}

func (f *fakePlayerWindow) Close() {
	f.mu.Lock()
	f.closed++
	hook := f.closing
	f.mu.Unlock()
	if hook != nil {
		hook()
	}
}

func (f *fakePlayerWindow) SetAlwaysOnTop(on bool) {
	f.mu.Lock()
	f.alwaysOnTop = on
	f.mu.Unlock()
}

func (f *fakePlayerWindow) OnClosing(fn func()) {
	f.mu.Lock()
	f.closing = fn
	f.mu.Unlock()
}

func (f *fakePlayerWindow) counts() (shown, focused, fullscreened, closed int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.shown, f.focused, f.fullscreened, f.closed
}

func (f *fakePlayerWindow) emitted(name string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, event := range f.events {
		if event == name {
			return true
		}
	}
	return false
}

// TestPlayerLifecycleRoundTrip runs the whole player path without a display:
// open a film, stream it with a seek range, open a second film in the same
// window, close the window, and check the film is gone and the launcher is back.
func TestPlayerLifecycleRoundTrip(t *testing.T) {
	dir := t.TempDir()
	firstFile := filepath.Join(dir, "Film.mp4")
	firstBody := "0123456789abcdef"
	if err := os.WriteFile(firstFile, []byte(firstBody), 0o644); err != nil {
		t.Fatal(err)
	}
	secondFile := filepath.Join(dir, "Next.mp4")
	secondBody := "abcdefghij"
	if err := os.WriteFile(secondFile, []byte(secondBody), 0o644); err != nil {
		t.Fatal(err)
	}

	r := &runner{}
	screen := &application.Screen{ID: "tv", Name: "TV", Bounds: application.Rect{Width: 1920, Height: 1080}}
	created := []*fakePlayerWindow{}
	r.playerScreen = func() *application.Screen { return screen }
	r.newPlayerWindow = func(options application.WebviewWindowOptions) playerWindow {
		window := &fakePlayerWindow{options: options}
		created = append(created, window)
		return window
	}
	launcherShown := make(chan struct{}, 1)
	r.showLauncher = func() {
		r.visible.Store(true)
		select {
		case launcherShown <- struct{}{}:
		default:
		}
	}
	r.visible.Store(false)

	result := r.openPlayer(media.Item{Path: firstFile, Title: "Film"})
	if result["ok"] != true {
		t.Fatalf("openPlayer = %#v", result)
	}
	if len(created) != 1 {
		t.Fatalf("created %d player windows, want 1", len(created))
	}
	window := created[0]
	if window.options.Screen != screen || window.options.Width != 1920 || window.options.Height != 1080 {
		t.Fatalf("player window options = %#v", window.options)
	}
	if shown, focused, fullscreened, closed := window.counts(); shown != 1 || focused != 1 || fullscreened != 1 || closed != 0 {
		t.Fatalf("player window counts = shown %d focused %d fullscreen %d closed %d", shown, focused, fullscreened, closed)
	}
	window.mu.Lock()
	alwaysOnTop := window.alwaysOnTop
	window.mu.Unlock()
	if !alwaysOnTop {
		t.Fatal("player window is not always on top")
	}
	if !r.playerOpen() || r.visible.Load() {
		t.Fatalf("open state: playerOpen=%v launcherVisible=%v", r.playerOpen(), r.visible.Load())
	}

	current := r.playerCurrent()
	src, _ := current["src"].(string)
	if src == "" || current["title"] != "Film" {
		t.Fatalf("playerCurrent = %#v", current)
	}
	handler := launcherAssets(r)

	// The stream serves the film and answers a seek range.
	req := httptest.NewRequest(http.MethodGet, "http://example.invalid"+src, nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.String() != firstBody {
		t.Fatalf("GET film = %d %q", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "video/mp4" {
		t.Fatalf("Content-Type = %q", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("Cache-Control = %q", got)
	}
	req = httptest.NewRequest(http.MethodGet, "http://example.invalid"+src, nil)
	req.Header.Set("Range", "bytes=2-5")
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusPartialContent || rec.Body.String() != "2345" {
		t.Fatalf("Range film = %d %q", rec.Code, rec.Body.String())
	}

	// A second film reuses the window, restarts the stream and retires the old token.
	result = r.openPlayer(media.Item{Path: secondFile, Title: "Next"})
	if result["ok"] != true {
		t.Fatalf("second openPlayer = %#v", result)
	}
	if len(created) != 1 {
		t.Fatalf("second film created %d windows, want reuse of the first", len(created))
	}
	if shown, focused, _, _ := window.counts(); shown != 2 || focused != 2 {
		t.Fatalf("reused window counts = shown %d focused %d, want 2/2", shown, focused)
	}
	if !window.emitted("media:open") {
		t.Fatal("reused window did not receive media:open")
	}
	oldReq := httptest.NewRequest(http.MethodGet, "http://example.invalid"+src, nil)
	oldRec := httptest.NewRecorder()
	handler.ServeHTTP(oldRec, oldReq)
	if oldRec.Code != http.StatusNotFound {
		t.Fatalf("old stream after second open = %d, want 404", oldRec.Code)
	}
	next := r.playerCurrent()
	nextSrc, _ := next["src"].(string)
	if nextSrc == "" || nextSrc == src || next["title"] != "Next" {
		t.Fatalf("second playerCurrent = %#v", next)
	}
	req = httptest.NewRequest(http.MethodGet, "http://example.invalid"+nextSrc, nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.String() != secondBody {
		t.Fatalf("GET second film = %d %q", rec.Code, rec.Body.String())
	}

	r.setPlayerState(true, false)
	if now := r.playerNowPlaying(); now["status"] != "Playing" || now["title"] != "Next" {
		t.Fatalf("now playing while open = %#v", now)
	}

	// Closing the window through its closing hook clears the film and brings the
	// launcher back. The timeout catches a close that blocks on the runner lock.
	closed := make(chan struct{})
	go func() {
		window.Close()
		close(closed)
	}()
	select {
	case <-closed:
	case <-time.After(2 * time.Second):
		t.Fatal("player close blocked; possible deadlock")
	}
	select {
	case <-launcherShown:
	case <-time.After(2 * time.Second):
		t.Fatal("launcher did not come back after player close")
	}
	if !r.visible.Load() || r.playerOpen() {
		t.Fatalf("closed state: playerOpen=%v launcherVisible=%v", r.playerOpen(), r.visible.Load())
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
	req = httptest.NewRequest(http.MethodGet, "http://example.invalid"+nextSrc, nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("GET film after close = %d, want 404", rec.Code)
	}
	if !r.mu.TryLock() {
		t.Fatal("runner lock is still held after close")
	}
	r.mu.Unlock()
}

// fakeFilesWindow stands in for the Wails file manager window without a
// display. Close runs the registered closing hook the way Wails does.
type fakeFilesWindow struct {
	mu           sync.Mutex
	options      application.WebviewWindowOptions
	shown        int
	focused      int
	fullscreened int
	hidden       int
	closed       int
	alwaysOnTop  bool
	closing      func()
	onShow       func()
}

func (f *fakeFilesWindow) Show() {
	f.mu.Lock()
	f.shown++
	hook := f.onShow
	f.mu.Unlock()
	if hook != nil {
		hook()
	}
}

func (f *fakeFilesWindow) Focus() {
	f.mu.Lock()
	f.focused++
	f.mu.Unlock()
}

func (f *fakeFilesWindow) Fullscreen() {
	f.mu.Lock()
	f.fullscreened++
	f.mu.Unlock()
}

func (f *fakeFilesWindow) Hide() {
	f.mu.Lock()
	f.hidden++
	f.mu.Unlock()
}

func (f *fakeFilesWindow) Close() {
	f.mu.Lock()
	f.closed++
	hook := f.closing
	f.mu.Unlock()
	if hook != nil {
		hook()
	}
}

func (f *fakeFilesWindow) SetAlwaysOnTop(on bool) {
	f.mu.Lock()
	f.alwaysOnTop = on
	f.mu.Unlock()
}

func (f *fakeFilesWindow) OnClosing(fn func()) {
	f.mu.Lock()
	f.closing = fn
	f.mu.Unlock()
}

func (f *fakeFilesWindow) counts() (shown, focused, fullscreened, hidden, closed int, alwaysOnTop bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.shown, f.focused, f.fullscreened, f.hidden, f.closed, f.alwaysOnTop
}

// TestFilesLifecycleRoundTrip runs the whole file manager window path without
// a display: open, reuse, hide for an external app, show again, close, and
// check the launcher comes back and the next open makes a fresh window.
func TestFilesLifecycleRoundTrip(t *testing.T) {
	r := &runner{}
	screen := &application.Screen{ID: "tv", Name: "TV", Bounds: application.Rect{Width: 1920, Height: 1080}}
	created := []*fakeFilesWindow{}
	r.filesScreen = func() *application.Screen { return screen }
	r.newFilesWindow = func(options application.WebviewWindowOptions) filesWindow {
		window := &fakeFilesWindow{options: options}
		created = append(created, window)
		return window
	}
	launcherShown := make(chan struct{}, 4)
	r.showLauncher = func() {
		r.visible.Store(true)
		launcherShown <- struct{}{}
	}
	r.visible.Store(false)

	result := r.openFiles()
	if result["ok"] != true {
		t.Fatalf("openFiles = %#v", result)
	}
	if len(created) != 1 {
		t.Fatalf("created %d files windows, want 1", len(created))
	}
	window := created[0]
	if window.options.Screen != screen || window.options.Width != 1920 || window.options.Height != 1080 || window.options.URL != "/src/files/" {
		t.Fatalf("files window options = %#v", window.options)
	}
	shown, focused, fullscreened, hidden, closed, alwaysOnTop := window.counts()
	if shown != 1 || focused != 1 || fullscreened != 1 || hidden != 0 || closed != 0 || !alwaysOnTop {
		t.Fatalf("files window counts = shown %d focused %d fullscreen %d hidden %d closed %d onTop %v", shown, focused, fullscreened, hidden, closed, alwaysOnTop)
	}

	if result := r.openFiles(); result["ok"] != true {
		t.Fatalf("second openFiles = %#v", result)
	}
	if len(created) != 1 {
		t.Fatalf("second openFiles created %d windows, want reuse", len(created))
	}
	shown, focused, fullscreened, _, _, _ = window.counts()
	if shown != 2 || focused != 2 || fullscreened != 1 {
		t.Fatalf("reused window counts = shown %d focused %d fullscreen %d", shown, focused, fullscreened)
	}

	r.hideFiles()
	shown, focused, _, hidden, _, _ = window.counts()
	if hidden != 1 || shown != 2 || focused != 2 {
		t.Fatalf("hidden window counts = shown %d focused %d hidden %d", shown, focused, hidden)
	}
	r.showFiles()
	shown, focused, _, _, _, _ = window.counts()
	if shown != 3 || focused != 3 {
		t.Fatalf("reshown window counts = shown %d focused %d", shown, focused)
	}

	r.closeFiles()
	select {
	case <-launcherShown:
	case <-time.After(2 * time.Second):
		t.Fatal("launcher did not come back after files close")
	}
	if r.filesOpen() {
		t.Fatal("files window must be cleared after close")
	}
	_, _, _, _, closed, _ = window.counts()
	if closed != 1 {
		t.Fatalf("files window closed = %d, want 1", closed)
	}
	if !r.mu.TryLock() {
		t.Fatal("runner lock is still held after files close")
	}
	r.mu.Unlock()

	if result := r.openFiles(); result["ok"] != true {
		t.Fatalf("openFiles after close = %#v", result)
	}
	if len(created) != 2 {
		t.Fatalf("created %d files windows after close, want 2", len(created))
	}
	if created[1].options.Screen != screen {
		t.Fatalf("new files window options = %#v", created[1].options)
	}
}

// TestFilesCloseDuringOpenDoesNotDeadlock closes the files window from inside
// Show, the same moment a Wails window could trigger its closing hook on the
// main thread while openFiles is still making window calls.
func TestFilesCloseDuringOpenDoesNotDeadlock(t *testing.T) {
	r := &runner{}
	launcherShown := make(chan struct{}, 1)
	r.showLauncher = func() {
		r.visible.Store(true)
		select {
		case launcherShown <- struct{}{}:
		default:
		}
	}
	r.filesScreen = func() *application.Screen { return nil }
	r.newFilesWindow = func(options application.WebviewWindowOptions) filesWindow {
		window := &fakeFilesWindow{options: options}
		window.onShow = func() { window.Close() }
		return window
	}

	resultCh := make(chan map[string]any, 1)
	go func() {
		resultCh <- r.openFiles()
	}()
	select {
	case result := <-resultCh:
		if result["ok"] != true {
			t.Fatalf("openFiles = %#v", result)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("openFiles blocked while the files window closed on show; possible deadlock")
	}
	select {
	case <-launcherShown:
	case <-time.After(2 * time.Second):
		t.Fatal("launcher did not come back after the files window closed on show")
	}
	if r.filesOpen() {
		t.Fatal("files window must be closed after the closing hook ran")
	}
	if !r.mu.TryLock() {
		t.Fatal("runner lock is still held after close on show")
	}
	r.mu.Unlock()
}

// TestPlayerCloseDuringOpenDoesNotDeadlock closes the player window from
// inside Show, the same moment a Wails window could trigger its closing hook on
// the main thread while openPlayer is still making window calls.
func TestPlayerCloseDuringOpenDoesNotDeadlock(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "Film.mp4")
	if err := os.WriteFile(file, []byte("0123456789"), 0o644); err != nil {
		t.Fatal(err)
	}
	r := &runner{}
	launcherShown := make(chan struct{}, 1)
	r.showLauncher = func() {
		r.visible.Store(true)
		select {
		case launcherShown <- struct{}{}:
		default:
		}
	}
	r.playerScreen = func() *application.Screen { return nil }
	r.newPlayerWindow = func(options application.WebviewWindowOptions) playerWindow {
		window := &fakePlayerWindow{options: options}
		window.onShow = func() { window.Close() }
		return window
	}

	resultCh := make(chan map[string]any, 1)
	go func() {
		resultCh <- r.openPlayer(media.Item{Path: file, Title: "Film"})
	}()
	select {
	case result := <-resultCh:
		if result["ok"] != true {
			t.Fatalf("openPlayer = %#v", result)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("openPlayer blocked while the player closed on show; possible deadlock")
	}
	select {
	case <-launcherShown:
	case <-time.After(2 * time.Second):
		t.Fatal("launcher did not come back after the player closed on show")
	}
	if r.playerOpen() {
		t.Fatal("player window must be closed after the closing hook ran")
	}
	if got := r.playerCurrent(); len(got) != 0 {
		t.Fatalf("playerCurrent after close on show = %#v", got)
	}
	if !r.mu.TryLock() {
		t.Fatal("runner lock is still held after close on show")
	}
	r.mu.Unlock()
}

func TestRunAppAndReleaseRestoresAfterRunReturns(t *testing.T) {
	for _, runErr := range []error{nil, errors.New("run failed")} {
		released := false
		var order []string
		err := runAppAndRelease(
			func() error {
				if released {
					t.Fatal("taskbar released before app.Run returned")
				}
				order = append(order, "run")
				return runErr
			},
			func() {
				released = true
				order = append(order, "release")
			},
		)
		if !errors.Is(err, runErr) {
			t.Fatalf("runAppAndRelease error = %v, want %v", err, runErr)
		}
		if !released || strings.Join(order, ",") != "run,release" {
			t.Fatalf("released = %v, order = %v, want run then release", released, order)
		}
	}
}

func TestShutdownRestoresTaskbarEarlyOnlyForNonAppQuit(t *testing.T) {
	releases := 0

	// Sign-out or shutdown: no app quit, so OnShutdown restores the taskbar.
	external := &runner{}
	external.releaseTaskbarOnShutdown(func() { releases++ })
	if releases != 1 {
		t.Fatalf("shutdown release count = %d, want 1", releases)
	}

	// Normal quit: OnShutdown must wait, then runAppAndRelease restores once.
	normal := &runner{}
	normal.quitting.Store(true)
	normal.releaseTaskbarOnShutdown(func() { releases++ })
	if releases != 1 {
		t.Fatalf("OnShutdown restored after an app quit: count = %d, want 1", releases)
	}
	if err := runAppAndRelease(func() error { return nil }, func() { releases++ }); err != nil {
		t.Fatalf("runAppAndRelease: %v", err)
	}
	if releases != 2 {
		t.Fatalf("normal quit release count = %d, want 2", releases)
	}
}
