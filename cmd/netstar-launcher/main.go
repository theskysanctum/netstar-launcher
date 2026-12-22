// Command netstar-launcher is the Wails v3 shell for NetStar Launcher.
//
// One window shows the shared launcher page: the desktop view is the Windows 7
// Start menu panel, and the console view fills the display. The shell has a
// tray icon, a global hotkey, single-instance handling and a close button that
// puts the launcher away instead of stopping it.
package main

import (
	"bytes"
	"fmt"
	"log"
	"log/slog"
	"math"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	netstar "github.com/theskysanctum/netstar-launcher"
	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/logbook"
	"github.com/theskysanctum/netstar-launcher/internal/core/media"
	"github.com/theskysanctum/netstar-launcher/internal/core/settings"
	"github.com/theskysanctum/netstar-launcher/internal/core/shell"
	"github.com/theskysanctum/netstar-launcher/internal/core/sites"
	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

// version is the shell version shown in About. Release builds can set it with -ldflags.
var version = "0.1.0"

const (
	appName        = "NetStar Launcher"
	appDescription = "A launcher for apps, games and the web."
	uniqueID       = "com.netstar.launcher"
	// toggleShortcut matches the Electron launcher's toggle shortcut.
	toggleShortcut = "CmdOrCtrl+Alt+Space"
	// guideShortcut matches the Electron launcher's guide card shortcut.
	guideShortcut = "CmdOrCtrl+Alt+G"
	// keyboardShortcut matches the Electron launcher's on-screen keyboard shortcut.
	keyboardShortcut = "CmdOrCtrl+Alt+K"
)

// statusShortcuts open or close a quick controls panel from anywhere.
var statusShortcuts = []struct {
	kind        string
	accelerator string
}{
	{"audio", "CmdOrCtrl+Alt+Shift+V"},
	{"wifi", "CmdOrCtrl+Alt+Shift+W"},
	{"bluetooth", "CmdOrCtrl+Alt+Shift+B"},
	{"notifications", "CmdOrCtrl+Alt+Shift+N"},
}

// playerWindow is the part of the film player window the runner uses. The
// Wails window satisfies it through wailsPlayerWindow, and tests use a fake.
type playerWindow interface {
	Emit(name string, payload any)
	Show()
	Focus()
	Fullscreen()
	Close()
	SetAlwaysOnTop(on bool)
	OnClosing(fn func())
}

// wailsPlayerWindow connects the runner to one Wails film player window.
type wailsPlayerWindow struct {
	window *application.WebviewWindow
}

func (w *wailsPlayerWindow) Emit(name string, payload any) { w.window.EmitEvent(name, payload) }
func (w *wailsPlayerWindow) Show()                         { w.window.Show() }
func (w *wailsPlayerWindow) Focus()                        { w.window.Focus() }
func (w *wailsPlayerWindow) Fullscreen()                   { w.window.Fullscreen() }
func (w *wailsPlayerWindow) Close()                        { w.window.Close() }
func (w *wailsPlayerWindow) SetAlwaysOnTop(on bool)        { w.window.SetAlwaysOnTop(on) }
func (w *wailsPlayerWindow) OnClosing(fn func()) {
	w.window.RegisterHook(events.Common.WindowClosing, func(*application.WindowEvent) { fn() })
}

// filesWindow is the part of the file manager window the runner uses. The
// Wails window satisfies it through wailsFilesWindow, and tests use a fake.
type filesWindow interface {
	Show()
	Focus()
	Fullscreen()
	Hide()
	Close()
	SetAlwaysOnTop(on bool)
	OnClosing(fn func())
}

// wailsFilesWindow connects the runner to one Wails file manager window.
type wailsFilesWindow struct {
	window *application.WebviewWindow
}

func (w *wailsFilesWindow) Show()                  { w.window.Show() }
func (w *wailsFilesWindow) Focus()                 { w.window.Focus() }
func (w *wailsFilesWindow) Fullscreen()            { w.window.Fullscreen() }
func (w *wailsFilesWindow) Hide()                  { w.window.Hide() }
func (w *wailsFilesWindow) Close()                 { w.window.Close() }
func (w *wailsFilesWindow) SetAlwaysOnTop(on bool) { w.window.SetAlwaysOnTop(on) }
func (w *wailsFilesWindow) OnClosing(fn func()) {
	w.window.RegisterHook(events.Common.WindowClosing, func(*application.WindowEvent) { fn() })
}

// toastWindow is the part of the notification window the runner uses. The
// Wails window satisfies it through wailsToastWindow, and tests use a fake.
type toastWindow interface {
	Emit(name string, payload any)
	Show()
	Hide()
	SetSize(width, height int)
	SetPosition(x, y int)
}

// wailsToastWindow connects the runner to one Wails notification window.
type wailsToastWindow struct {
	window *application.WebviewWindow
}

func (w *wailsToastWindow) Emit(name string, payload any) { w.window.EmitEvent(name, payload) }
func (w *wailsToastWindow) Show()                         { w.window.Show() }
func (w *wailsToastWindow) Hide()                         { w.window.Hide() }
func (w *wailsToastWindow) SetSize(width, height int)     { w.window.SetSize(width, height) }
func (w *wailsToastWindow) SetPosition(x, y int)          { w.window.SetPosition(x, y) }

// runner owns the window and the quit state shared by the tray, the hotkey,
// the close hook and a second instance launch.
type runner struct {
	windowed   bool
	profileDir string
	quitting   atomic.Bool
	relaunch   atomic.Bool
	// visible mirrors the window's shown state so background workers and the
	// pad layer can read it without a main-thread round trip through Wails.
	visible atomic.Bool

	// onHide runs before the window is put away (for example, to lock the Adult shelf).
	onHide func()

	// Layout state: the view the page draws, the full-screen sheets and the
	// display picked in Settings. All three are guarded by mu.
	menuStyle       string
	settingsVisible bool
	pinVisible      bool
	targetScreen    *application.Screen

	mu     sync.Mutex
	app    *application.App
	window *application.WebviewWindow

	// The film player window and the film it shows. player holds the film and
	// the stream token the page plays through /media/film/<token>.
	player    *media.Player
	playerWin playerWindow
	// newPlayerWindow creates the film player window. The entry point sets it
	// to a Wails window; tests set a fake.
	newPlayerWindow func(application.WebviewWindowOptions) playerWindow
	// playerScreen returns the screen the player fills. Nil uses the launcher's
	// screen from Wails.
	playerScreen func() *application.Screen
	// The file manager window. It is made on first use and kept until its own
	// close button or Escape closes it.
	filesWin       filesWindow
	newFilesWindow func(application.WebviewWindowOptions) filesWindow
	filesScreen    func() *application.Screen
	// The notification window: one transparent window sized to the stack of
	// cards. It is made on the first card and hidden when the last one goes.
	toastWin       toastWindow
	newToastWindow func(application.WebviewWindowOptions) toastWindow
	// Overlay windows: the guide pause card, quick controls panels and the
	// on-screen keyboard. menuWin and keyboardWin are kept between opens;
	// statusWin is made fresh for each quick controls panel.
	menuWin          overlayWindow
	menuHeight       int
	statusWin        overlayWindow
	statusClosed     func(kind string)
	keyboardWin      overlayWindow
	keyboardZoom     float64
	newOverlayWindow func(application.WebviewWindowOptions) overlayWindow
	// showLauncher brings the launcher back when the player or the file manager
	// closes. Nil uses show().
	showLauncher func()
}

func (r *runner) setApp(app *application.App) {
	r.mu.Lock()
	r.app = app
	r.mu.Unlock()
}

func (r *runner) setWindow(window *application.WebviewWindow) {
	r.mu.Lock()
	r.window = window
	r.mu.Unlock()
}

func (r *runner) get() (*application.App, *application.WebviewWindow) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.app, r.window
}

// setMenuStyle records the view the page draws and re-places the window when
// the view changes between the Start menu panel and the console screen.
func (r *runner) setMenuStyle(style string) {
	if style == "" {
		return
	}
	r.mu.Lock()
	changed := r.menuStyle != style
	r.menuStyle = style
	r.mu.Unlock()
	if changed {
		r.applyLayout()
	}
}

// setSheets records whether Settings or the PIN prompt is open. Both need the
// whole display even when the menu panel is the view underneath.
func (r *runner) setSheets(settingsVisible, pinVisible bool) {
	r.mu.Lock()
	changed := r.settingsVisible != settingsVisible || r.pinVisible != pinVisible
	r.settingsVisible = settingsVisible
	r.pinVisible = pinVisible
	r.mu.Unlock()
	if changed {
		r.applyLayout()
	}
}

// setTargetScreen records the display picked in Settings.
func (r *runner) setTargetScreen(screen *application.Screen) {
	r.mu.Lock()
	r.targetScreen = screen
	r.mu.Unlock()
}

// applyLayout places the launcher window for the current view: the Start menu
// panel for the desktop menu, or the whole display for the console view and
// the full-screen sheets. --windowed keeps its normal development window.
func (r *runner) applyLayout() {
	if r.windowed || r.quitting.Load() {
		return
	}
	app, window := r.get()
	if window == nil {
		return
	}
	r.mu.Lock()
	panel := launcherPanel(r.menuStyle, r.settingsVisible, r.pinVisible)
	screen := r.targetScreen
	r.mu.Unlock()
	if screen == nil {
		screen = primaryScreen(app, window)
	}
	bounds := launcherWindowBounds(screen, panel)
	window.SetSize(bounds.Width, bounds.Height)
	window.SetPosition(bounds.X, bounds.Y)
}

// initialWindowOptions sets the first window rectangle before Wails creates
// the window, so it opens as the panel or the full-display view without a move.
func (r *runner) initialWindowOptions() application.WebviewWindowOptions {
	if r.windowed {
		return launcherWindowOptions(true, launcherBounds{})
	}
	r.mu.Lock()
	panel := launcherPanel(r.menuStyle, r.settingsVisible, r.pinVisible)
	screen := r.targetScreen
	r.mu.Unlock()
	return launcherWindowOptions(false, launcherWindowBounds(screen, panel))
}

// show brings the launcher to the front in the shape its current view needs:
// the Start menu panel for the desktop menu, or the whole display for the
// console view and the full-screen sheets.
func (r *runner) show() {
	if r.quitting.Load() {
		return
	}
	_, window := r.get()
	if window == nil {
		return
	}
	r.applyLayout()
	if !r.visible.Load() {
		window.Show()
		r.visible.Store(true)
	}
	window.Focus()
}

// hide puts the launcher away without stopping it.
func (r *runner) hide() {
	if r.onHide != nil {
		r.onHide()
	}
	r.visible.Store(false)
	_, window := r.get()
	if window != nil {
		window.Hide()
	}
}

// toggle shows a hidden launcher and hides a visible one.
func (r *runner) toggle() {
	if r.quitting.Load() {
		return
	}
	_, window := r.get()
	if window == nil {
		return
	}
	if r.visible.Load() {
		r.hide()
		return
	}
	r.show()
}

// quit stops the launcher for real. The close hook lets the window close.
func (r *runner) quit() {
	app, _ := r.get()
	if app == nil {
		return
	}
	r.quitting.Store(true)
	app.Quit()
}

// releaseTaskbarOnShutdown restores the taskbar during Wails shutdown only
// when the quit did not come from the app itself. Sign-out and shutdown can
// end the process before app.Run returns; a normal quit restores the taskbar
// after app.Run instead, once the launcher window is gone, so an auto-hide
// taskbar slides back off the screen.
func (r *runner) releaseTaskbarOnShutdown(release func()) {
	if r.quitting.Load() {
		return
	}
	release()
}

// runAppAndRelease runs the Wails event loop, then restores the taskbar before
// any relaunch starts the next process or a fatal error exits without running
// deferred cleanup.
func runAppAndRelease(run func() error, release func()) error {
	err := run()
	release()
	return err
}

// onSecondInstance brings the running launcher forward, or quits it when the
// second launch was `--quit` (how an installer asks the launcher to stand down).
func (r *runner) onSecondInstance(data application.SecondInstanceData) {
	if hasArg(data.Args, "--quit") {
		r.quit()
		return
	}
	r.show()
}

func hasArg(args []string, want string) bool {
	for _, arg := range args {
		if arg == want {
			return true
		}
	}
	return false
}

// launcherAssets serves the existing page from the embedded copy of src/ and
// the theme files. The page opens at its directory URL, /src/desktop/, so
// every relative link (../ui-scale.js, ../../vendor/netstar-core/...,
// desktop.css, desktop.js, ../wails-bridge.js) resolves exactly as it does
// under Electron. http.FileServer answers a direct /index.html request with a
// 301 redirect, and WebKitGTK does not follow redirects on the wails://
// scheme, so those paths are served as /src/desktop/ instead.
// smokePageScript and smokeHarness are filled only by the smoke build. When
// smokePageScript is set, the asset handler serves the harness script and adds
// its script tag to the overlay pages. Production builds leave it empty.
var smokePageScript string

func launcherAssets(r *runner) http.Handler {
	files := http.FileServer(http.FS(netstar.WebFiles()))
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if smokePageScript != "" {
			if req.URL.Path == "/smoke-harness.js" {
				w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
				w.Header().Set("Cache-Control", "no-store")
				_, _ = w.Write([]byte(smokePageScript))
				return
			}
			switch req.URL.Path {
			case "/src/status/", "/src/menu/", "/src/keyboard/":
				serveSmokePage(w, req, files)
				return
			}
		}
		if strings.HasPrefix(req.URL.Path, "/media/film/") {
			if r == nil {
				http.NotFound(w, req)
				return
			}
			r.serveFilm(w, req)
			return
		}
		if strings.HasPrefix(req.URL.Path, sites.SiteIconsPathPrefix) {
			serveSiteIcon(w, req, r)
			return
		}
		switch req.URL.Path {
		case "/", "/index.html", "/src/desktop/index.html":
			req = req.Clone(req.Context())
			req.URL.Path = "/src/desktop/"
		case "/src/player/index.html":
			req = req.Clone(req.Context())
			req.URL.Path = "/src/player/"
		case "/src/files/index.html":
			req = req.Clone(req.Context())
			req.URL.Path = "/src/files/"
		}
		files.ServeHTTP(w, req)
	})
}

type smokePageBuffer struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (b *smokePageBuffer) Header() http.Header {
	if b.header == nil {
		b.header = make(http.Header)
	}
	return b.header
}

func (b *smokePageBuffer) WriteHeader(code int) {
	if b.status == 0 {
		b.status = code
	}
}

func (b *smokePageBuffer) Write(p []byte) (int, error) {
	if b.status == 0 {
		b.status = http.StatusOK
	}
	return b.body.Write(p)
}

// serveSmokePage serves one overlay page with the smoke harness script added
// before the closing body tag. It is used only when the smoke build is active.
func serveSmokePage(w http.ResponseWriter, req *http.Request, files http.Handler) {
	rec := &smokePageBuffer{header: make(http.Header)}
	files.ServeHTTP(rec, req)
	status := rec.status
	if status == 0 {
		status = http.StatusOK
	}
	body := rec.body.Bytes()
	if status == http.StatusOK {
		body = []byte(strings.Replace(string(body), "</body>", "<script src=\"/smoke-harness.js\"></script></body>", 1))
	}
	for key, values := range rec.header {
		if strings.EqualFold(key, "Content-Length") {
			continue
		}
		for _, value := range values {
			w.Header().Add(key, value)
		}
	}
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

// filmContentTypes maps the Media Center's video extensions to the type the
// webview's video element expects.
var filmContentTypes = map[string]string{
	".mp4":  "video/mp4",
	".mkv":  "video/x-matroska",
	".webm": "video/webm",
	".mov":  "video/quicktime",
	".m4v":  "video/mp4",
	".avi":  "video/x-msvideo",
	".wmv":  "video/x-ms-wmv",
	".mpg":  "video/mpeg",
	".mpeg": "video/mpeg",
	".ts":   "video/mp2t",
	".m2ts": "video/mp2t",
	".flv":  "video/x-flv",
	".ogv":  "video/ogg",
}

// serveSiteIcon serves one logo from the profile's site-icons folder. The
// launcher page gets local URLs in the sites payload, so it never has to
// receive or parse every logo as a base64 data URL.
func serveSiteIcon(w http.ResponseWriter, req *http.Request, r *runner) {
	if r == nil || r.profileDir == "" {
		http.NotFound(w, req)
		return
	}
	if req.Method != http.MethodGet && req.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	name := strings.TrimPrefix(req.URL.Path, sites.SiteIconsPathPrefix)
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, `/\`) {
		http.NotFound(w, req)
		return
	}
	contentType := sites.SiteIconContentType(name)
	if contentType == "" {
		http.NotFound(w, req)
		return
	}
	handle, err := os.Open(filepath.Join(r.profileDir, "site-icons", name))
	if err != nil {
		http.NotFound(w, req)
		return
	}
	defer handle.Close()
	info, err := handle.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, req)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "private, max-age=86400")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, req, name, info.ModTime(), handle)
}

// serveFilm streams the one film the player has open. The URL carries a random
// token, so the page never sees a path and an old URL stops working as soon as
// another film opens or the player closes.
func (r *runner) serveFilm(w http.ResponseWriter, req *http.Request) {
	token := strings.TrimPrefix(req.URL.Path, "/media/film/")
	if token == "" || strings.Contains(token, "/") {
		http.NotFound(w, req)
		return
	}
	r.mu.Lock()
	player := r.player
	r.mu.Unlock()
	if player == nil {
		http.NotFound(w, req)
		return
	}
	file, ok := player.File(token)
	if !ok {
		http.NotFound(w, req)
		return
	}
	if req.Method != http.MethodGet && req.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	handle, err := os.Open(file)
	if err != nil {
		http.NotFound(w, req)
		return
	}
	defer handle.Close()
	info, err := handle.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, req)
		return
	}
	if contentType := filmContentTypes[strings.ToLower(filepath.Ext(file))]; contentType != "" {
		w.Header().Set("Content-Type", contentType)
	}
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(w, req, filepath.Base(file), info.ModTime(), handle)
}

func primaryScreen(app *application.App, launcher *application.WebviewWindow) *application.Screen {
	if launcher != nil {
		if screen, err := launcher.GetScreen(); err == nil && screen != nil {
			return screen
		}
	}
	if app == nil {
		return nil
	}
	screens := app.Screen.GetAll()
	for _, screen := range screens {
		if screen != nil && screen.IsPrimary {
			return screen
		}
	}
	if len(screens) > 0 {
		return screens[0]
	}
	return nil
}

// playerOpen reports whether the film player window is open.
func (r *runner) playerOpen() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.playerWin != nil
}

// getPlayer returns the film player state, creating it on first use.
func (r *runner) getPlayer() *media.Player {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.player == nil {
		r.player = media.NewPlayer()
	}
	return r.player
}

// playerCurrent returns the film on screen for the player page. The page gets
// the title and the stream URL, not the file path; the URL token stops working
// when another film opens or the window closes.
func (r *runner) playerCurrent() map[string]any {
	film := r.getPlayer().Current()
	if film.File == "" || film.Src == "" {
		return map[string]any{}
	}
	return map[string]any{"open": true, "title": film.Title, "src": film.Src}
}

func (r *runner) setPlayerState(playing, ended bool) {
	r.getPlayer().SetState(playing, ended)
}

func (r *runner) setPlayerFrame(jpeg []byte) {
	r.getPlayer().SetFrame(jpeg)
}

func (r *runner) playerNowPlaying() map[string]any {
	return r.getPlayer().NowPlaying()
}

func (r *runner) playerArtwork() (string, []byte) {
	return r.getPlayer().Artwork()
}

// playerAction sends one pad action to the player page.
func (r *runner) playerAction(action string) {
	r.mu.Lock()
	window := r.playerWin
	r.mu.Unlock()
	if window != nil {
		window.Emit("media:action", action)
	}
}

// playerWindowOptions sizes the player window to the screen the launcher is
// on and centres it there, so Fullscreen() lands on that screen instead of
// the primary display.
func playerWindowOptions(screen *application.Screen) application.WebviewWindowOptions {
	width, height := 1280, 800
	if screen != nil && screen.Bounds.Width > 0 && screen.Bounds.Height > 0 {
		width, height = screen.Bounds.Width, screen.Bounds.Height
	}
	return application.WebviewWindowOptions{
		Title:            "NetStar Launcher media",
		Width:            width,
		Height:           height,
		InitialPosition:  application.WindowCentered,
		Screen:           screen,
		Frameless:        true,
		AlwaysOnTop:      true,
		DisableResize:    true,
		BackgroundColour: application.NewRGB(0, 0, 0),
		URL:              "/src/player/",
		Windows: application.WindowsWindow{
			HiddenOnTaskbar:                   true,
			DisableFramelessWindowDecorations: true,
		},
		Mac: application.MacWindow{
			// The film starts on its own, and Escape closes the player instead of
			// leaving fullscreen first.
			DisableEscapeExitsFullscreen: true,
			WebviewPreferences: application.MacWebviewPreferences{
				EnableAutoplayWithoutUserAction: application.Enabled,
			},
		},
	}
}

// openPlayer shows a film in the full-screen player window, reusing the
// window when it is already up. The caller hides the launcher after a success.
// The runner lock guards only the film and window pointers; every Wails window
// call runs without it, because a closing hook runs on the main thread and
// locks the runner too.
func (r *runner) openPlayer(item media.Item) map[string]any {
	if r.quitting.Load() {
		return map[string]any{"ok": false, "error": "NetStar Launcher is closing."}
	}
	player := r.getPlayer()
	r.mu.Lock()
	film := player.Open(item.Path, item.Title)
	window := r.playerWin
	factory := r.newPlayerWindow
	screenFn := r.playerScreen
	r.mu.Unlock()
	if film.Src == "" {
		return map[string]any{"ok": false, "error": "That film cannot be played."}
	}
	payload := map[string]any{"open": true, "title": film.Title, "src": film.Src}
	if window != nil {
		window.Emit("media:open", payload)
		window.Show()
		window.Focus()
		return map[string]any{"ok": true, "file": item.Path, "title": item.Title}
	}
	if factory == nil {
		return map[string]any{"ok": false, "error": "The player is not available."}
	}
	var screen *application.Screen
	if screenFn != nil {
		screen = screenFn()
	} else {
		app, launcher := r.get()
		if app == nil {
			return map[string]any{"ok": false, "error": "The player is not available."}
		}
		screen = primaryScreen(app, launcher)
	}
	window = factory(playerWindowOptions(screen))
	if window == nil {
		return map[string]any{"ok": false, "error": "The player is not available."}
	}
	window.OnClosing(func() {
		r.playerClosed(window)
	})
	r.mu.Lock()
	// A second open can create its own window while this one is being built.
	if existing := r.playerWin; existing != nil {
		r.mu.Unlock()
		window.Close()
		existing.Emit("media:open", payload)
		existing.Show()
		existing.Focus()
		return map[string]any{"ok": true, "file": item.Path, "title": item.Title}
	}
	// The old window may have closed while this one was being built, which
	// clears the film; put the film back before the page asks for it.
	failed := false
	if current := player.Current(); current.Src == "" {
		if player.Open(item.Path, item.Title).Src == "" {
			failed = true
		}
	}
	if failed {
		r.mu.Unlock()
		window.Close()
		return map[string]any{"ok": false, "error": "That film cannot be played."}
	}
	r.playerWin = window
	r.mu.Unlock()
	window.SetAlwaysOnTop(true)
	window.Fullscreen()
	window.Show()
	window.Focus()
	return map[string]any{"ok": true, "file": item.Path, "title": item.Title}
}

// playerClosed clears the film when its window closes by any path (Escape,
// B, Alt+F4 or the taskbar) and brings the launcher back unless the app is
// quitting or another film has opened.
func (r *runner) playerClosed(window playerWindow) {
	r.mu.Lock()
	if r.playerWin != window {
		r.mu.Unlock()
		return
	}
	r.playerWin = nil
	if r.player != nil {
		r.player.Close()
	}
	show := r.showLauncher
	r.mu.Unlock()
	if !r.quitting.Load() {
		if show == nil {
			show = r.show
		}
		go func() {
			time.Sleep(40 * time.Millisecond)
			if !r.quitting.Load() && !r.playerOpen() {
				show()
			}
		}()
	}
}

// closePlayer closes the player window when the page or the pad asks for it.
func (r *runner) closePlayer() {
	r.mu.Lock()
	window := r.playerWin
	r.mu.Unlock()
	if window == nil {
		return
	}
	window.Close()
}

// filesWindowOptions sizes the file manager window to the launcher's screen and
// centres it there. The window is transparent so the desktop shows through the
// page's scrim, like the launcher and the old Electron file manager.
func filesWindowOptions(screen *application.Screen) application.WebviewWindowOptions {
	width, height := 1280, 800
	if screen != nil && screen.Bounds.Width > 0 && screen.Bounds.Height > 0 {
		width, height = screen.Bounds.Width, screen.Bounds.Height
	}
	return application.WebviewWindowOptions{
		Title:            "Files",
		Width:            width,
		Height:           height,
		InitialPosition:  application.WindowCentered,
		Screen:           screen,
		Frameless:        true,
		AlwaysOnTop:      true,
		DisableResize:    true,
		BackgroundType:   application.BackgroundTypeTransparent,
		BackgroundColour: application.NewRGBA(0, 0, 0, 0),
		URL:              "/src/files/",
		Windows: application.WindowsWindow{
			HiddenOnTaskbar:                   true,
			DisableFramelessWindowDecorations: true,
		},
		Mac: application.MacWindow{
			// Escape closes the file manager from the page instead of leaving
			// fullscreen first.
			DisableEscapeExitsFullscreen: true,
		},
	}
}

// filesOpen reports whether the file manager window is open.
func (r *runner) filesOpen() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.filesWin != nil
}

// openFiles shows the file manager window, reusing the window and its folder
// when it is already up. The caller hides the launcher after a success.
// Every Wails window call runs without the runner lock, because a closing hook
// runs on the main thread and locks the runner too.
func (r *runner) openFiles() map[string]any {
	if r.quitting.Load() {
		return map[string]any{"ok": false, "error": "NetStar Launcher is closing."}
	}
	r.mu.Lock()
	window := r.filesWin
	factory := r.newFilesWindow
	screenFn := r.filesScreen
	r.mu.Unlock()
	if window != nil {
		window.Show()
		window.Focus()
		return map[string]any{"ok": true}
	}
	if factory == nil {
		return map[string]any{"ok": false, "error": "The file manager is not available."}
	}
	var screen *application.Screen
	if screenFn != nil {
		screen = screenFn()
	} else {
		app, launcher := r.get()
		if app == nil {
			return map[string]any{"ok": false, "error": "The file manager is not available."}
		}
		screen = primaryScreen(app, launcher)
	}
	window = factory(filesWindowOptions(screen))
	if window == nil {
		return map[string]any{"ok": false, "error": "The file manager is not available."}
	}
	window.OnClosing(func() {
		r.filesClosed(window)
	})
	r.mu.Lock()
	// A second press can create its own window while this one is being built.
	if existing := r.filesWin; existing != nil {
		r.mu.Unlock()
		window.Close()
		existing.Show()
		existing.Focus()
		return map[string]any{"ok": true}
	}
	r.filesWin = window
	r.mu.Unlock()
	window.SetAlwaysOnTop(true)
	window.Fullscreen()
	window.Show()
	window.Focus()
	return map[string]any{"ok": true}
}

// filesClosed clears the window when it closes by any path and brings the
// launcher back unless the app is quitting or another file manager window is open.
func (r *runner) filesClosed(window filesWindow) {
	r.mu.Lock()
	if r.filesWin != window {
		r.mu.Unlock()
		return
	}
	r.filesWin = nil
	show := r.showLauncher
	r.mu.Unlock()
	if !r.quitting.Load() {
		if show == nil {
			show = r.show
		}
		go func() {
			time.Sleep(40 * time.Millisecond)
			if !r.quitting.Load() && !r.filesOpen() {
				show()
			}
		}()
	}
}

// hideFiles hides the file manager window while it opens a file in its own app.
func (r *runner) hideFiles() {
	r.mu.Lock()
	window := r.filesWin
	r.mu.Unlock()
	if window != nil {
		window.Hide()
	}
}

// showFiles shows the file manager window again when a file cannot be opened.
func (r *runner) showFiles() {
	r.mu.Lock()
	window := r.filesWin
	r.mu.Unlock()
	if window != nil {
		window.Show()
		window.Focus()
	}
}

// closeFiles closes the file manager window when its page asks for it.
func (r *runner) closeFiles() {
	r.mu.Lock()
	window := r.filesWin
	r.mu.Unlock()
	if window == nil {
		return
	}
	window.Close()
}

const (
	launcherPanelHeight = 570
	launcherPanelAspect = 460.0 / 570.0
	launcherUIShortSide = 900.0
	launcherUIMaxScale  = 2.4
)

// launcherBounds is a window rectangle in device-independent pixels.
type launcherBounds struct {
	X      int
	Y      int
	Width  int
	Height int
}

// launcherUIScale matches src/ui-scale.js: the short side of the work area
// decides how large the controls are for a television at 10-20 feet.
func launcherUIScale(workArea application.Rect) float64 {
	short := workArea.Width
	if workArea.Height < short {
		short = workArea.Height
	}
	if short < 1 {
		short = 1
	}
	scale := float64(short) / launcherUIShortSide
	if scale < 1 {
		return 1
	}
	if scale > launcherUIMaxScale {
		return launcherUIMaxScale
	}
	return scale
}

// panelBounds is the Windows 7 Start menu panel's rectangle: a narrow panel
// taller than it is wide, standing at the bottom left of the work area with
// its foot on the taskbar. The sizes match the old Electron shell.
func panelBounds(workArea application.Rect) launcherBounds {
	if workArea.Width <= 0 || workArea.Height <= 0 {
		return launcherBounds{X: 12, Y: 0, Width: 460, Height: 570}
	}
	scale := launcherUIScale(workArea)
	height := int(math.Round(launcherPanelHeight * scale))
	if limit := workArea.Height - int(math.Round(24*scale)); height > limit {
		height = limit
	}
	if height < 240 {
		height = 240
	}
	return launcherBounds{
		X:      workArea.X + int(math.Round(12*scale)),
		Y:      workArea.Y + workArea.Height - height,
		Width:  int(math.Round(float64(height) * launcherPanelAspect)),
		Height: height,
	}
}

// launcherPanel reports whether the window is the desktop Start menu panel:
// only the desktop menu view, without the full-screen Settings sheet or PIN
// prompt over it.
func launcherPanel(menuStyle string, settingsVisible, pinVisible bool) bool {
	return menuStyle != "consoleui" && !settingsVisible && !pinVisible
}

// launcherWindowBounds picks the panel for the desktop menu, or the whole
// display for the console view and the full-screen sheets.
func launcherWindowBounds(screen *application.Screen, panel bool) launcherBounds {
	return launcherWindowBoundsFor(screen, panel, platform.TaskbarHidden())
}

// launcherWindowBoundsFor places the panel on the display's bottom edge when
// the Windows taskbar is hidden, even if the cached work area still carries
// the taskbar's old strip.
func launcherWindowBoundsFor(screen *application.Screen, panel, taskbarHidden bool) launcherBounds {
	if panel {
		var workArea application.Rect
		if screen != nil {
			workArea = screen.WorkArea
			if taskbarHidden {
				workArea = screen.Bounds
			}
		}
		return panelBounds(workArea)
	}
	if screen == nil {
		return launcherBounds{Width: 1280, Height: 800}
	}
	bounds := screen.Bounds
	return launcherBounds{X: bounds.X, Y: bounds.Y, Width: bounds.Width, Height: bounds.Height}
}

// launcherWindowOptions builds the main launcher window. A normal launch is a
// frameless, transparent, always-on-top window that is not on the taskbar: the
// Start menu panel for the desktop view, or the whole display for the console
// view and the full-screen sheets. --windowed keeps a normal centred window
// for the runtime checks and development.
func launcherWindowOptions(windowed bool, bounds launcherBounds) application.WebviewWindowOptions {
	if windowed {
		return application.WebviewWindowOptions{
			Title:            appName,
			Width:            1280,
			Height:           800,
			MinWidth:         640,
			MinHeight:        480,
			BackgroundColour: application.NewRGB(6, 7, 15),
			URL:              "/src/desktop/",
		}
	}
	return application.WebviewWindowOptions{
		Title:            appName,
		X:                bounds.X,
		Y:                bounds.Y,
		Width:            bounds.Width,
		Height:           bounds.Height,
		Frameless:        true,
		DisableResize:    true,
		AlwaysOnTop:      true,
		InitialPosition:  application.WindowXY,
		BackgroundType:   application.BackgroundTypeTransparent,
		BackgroundColour: application.NewRGBA(0, 0, 0, 0),
		URL:              "/src/desktop/",
		Windows: application.WindowsWindow{
			HiddenOnTaskbar:                   true,
			DisableFramelessWindowDecorations: true,
		},
	}
}

func main() {
	// The taskbar watchdog is this same executable started with hidden
	// arguments. It must run before any Wails or profile setup.
	if handled, code := platform.RunTaskbarWatchdog(os.Args[1:]); handled {
		os.Exit(code)
	}
	windowed := hasArg(os.Args[1:], "--windowed")

	profileDir, err := settings.DefaultDir()
	if err != nil {
		log.Printf("netstar: cannot find the profile folder: %v", err)
		profileDir = filepath.Join(".", settings.ProfileFolder)
	}
	logbook.Install(profileDir)
	d := &deps.Deps{
		ProfileDir:      profileDir,
		AppDataDir:      filepath.Dir(profileDir),
		Assets:          netstar.WebFiles(),
		LaunchFile:      platform.LaunchFile,
		LaunchURL:       platform.LaunchURL,
		OpenURL:         platform.OpenURL,
		OpenFolder:      platform.OpenFolder,
		OpenPath:        platform.OpenPath,
		TrashPath:       platform.TrashPath,
		ListDrives:      platform.ListDrives,
		ExtractIcon:     platform.FileIcon,
		ResolveShortcut: platform.ResolveShortcut,
	}
	service := shell.New(profileDir, version, windowed, d)
	initialPrefs := service.Prefs()
	initialStyle, _ := initialPrefs["menuStyle"].(string)
	if initialStyle == "" {
		initialStyle = "menu"
	}

	r := &runner{windowed: windowed, profileDir: profileDir, menuStyle: initialStyle, player: media.NewPlayer()}
	var displayOnce sync.Once

	// Production builds drop the Wails system log. Set NETSTAR_WAILS_DEBUG=1
	// to see asset requests and webview events when the page does not load.
	var wailsLogger *slog.Logger
	if os.Getenv("NETSTAR_WAILS_DEBUG") != "" {
		wailsLogger = slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelDebug}))
	}
	app := application.New(application.Options{
		Name:        appName,
		Description: appDescription,
		Icon:        netstar.TrayIcon(),
		Logger:      wailsLogger,
		LogLevel:    slog.LevelDebug,
		Services: []application.Service{
			application.NewService(service),
		},
		Assets: application.AssetOptions{
			Handler: launcherAssets(r),
		},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID:               uniqueID,
			OnSecondInstanceLaunch: r.onSecondInstance,
		},
		// Linux: the application id matches the desktop file's StartupWMClass
		// (and the Wayland surface app id), and hiding the last window keeps the
		// launcher in the tray.
		Linux: application.LinuxOptions{
			ApplicationID:                 uniqueID,
			DisableQuitOnLastWindowClosed: true,
		},
		Windows: application.WindowsOptions{
			// Electron allowed a film to start without a click; WebView2 needs
			// the same permission or the player page waits for a gesture.
			AdditionalBrowserArgs: []string{"--autoplay-policy=no-user-gesture-required"},
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: false,
		},
		ErrorHandler: func(err error) {
			log.Printf("netstar: %v", err)
		},
	})
	r.setApp(app)
	if !windowed {
		var screen *application.Screen
		if id, _ := initialPrefs["displayId"].(string); id != "" {
			screen = app.Screen.GetByID(id)
		}
		if screen == nil {
			screen = app.Screen.GetPrimary()
		}
		if screen == nil {
			if screens := app.Screen.GetAll(); len(screens) > 0 {
				screen = screens[0]
			}
		}
		r.setTargetScreen(screen)
	}
	r.newPlayerWindow = func(options application.WebviewWindowOptions) playerWindow {
		return &wailsPlayerWindow{window: app.Window.NewWithOptions(options)}
	}
	r.newFilesWindow = func(options application.WebviewWindowOptions) filesWindow {
		return &wailsFilesWindow{window: app.Window.NewWithOptions(options)}
	}
	r.newToastWindow = func(options application.WebviewWindowOptions) toastWindow {
		return &wailsToastWindow{window: app.Window.NewWithOptions(options)}
	}
	r.newOverlayWindow = func(options application.WebviewWindowOptions) overlayWindow {
		return &wailsOverlayWindow{window: app.Window.NewWithOptions(options)}
	}

	// A second launch with --quit has already asked the running launcher to
	// stop inside application.New. As the first instance, exit quietly.
	if hasArg(os.Args[1:], "--quit") {
		return
	}

	// Normal launches on Windows hide Explorer's taskbar while the shell runs
	// and put it back on quit, shutdown or crash. --windowed leaves it alone.
	var taskbar *platform.TaskbarSession
	if !windowed {
		session, err := platform.TakeOverTaskbar(profileDir)
		if err != nil {
			log.Printf("netstar: Explorer's taskbar stays visible: %v", err)
		} else if session != nil {
			taskbar = session
			defer taskbar.Release()
			app.OnShutdown(func() { r.releaseTaskbarOnShutdown(taskbar.Release) })
		}
	}

	service.HideWindow = r.hide
	service.QuitApp = r.quit
	service.ToggleWindow = r.toggle
	service.LauncherOpen = func() bool {
		return r.visible.Load()
	}
	service.PrefsChanged = func(saved map[string]any) {
		if style, _ := saved["menuStyle"].(string); style != "" {
			r.setMenuStyle(style)
		}
		app.Event.Emit("shell:prefs-changed", saved)
	}
	service.LayoutChanged = func(settingsVisible, pinVisible bool) {
		r.setSheets(settingsVisible, pinVisible)
	}
	service.ParentalChanged = func(unlocked bool) {
		app.Event.Emit("shell:parental", unlocked)
	}
	service.EmitEvent = func(name string, data any) {
		if r.quitting.Load() {
			return
		}
		app.Event.Emit(name, data)
	}
	service.OpenFilesWindow = r.openFiles
	service.HideFilesWindow = r.hideFiles
	service.ShowFilesWindow = r.showFiles
	service.CloseFilesWindow = r.closeFiles
	service.OpenMediaPlayer = r.openPlayer
	service.CloseMediaPlayer = r.closePlayer
	service.PlayerCurrent = r.playerCurrent
	service.SetPlayerState = r.setPlayerState
	service.SetPlayerFrame = r.setPlayerFrame
	service.PlayerNowPlaying = r.playerNowPlaying
	service.PlayerArtwork = r.playerArtwork
	service.MediaPlayerOpen = r.playerOpen
	service.MediaPlayerAction = r.playerAction
	service.ReadClipboard = func() string {
		text, _ := app.Clipboard.Text()
		return text
	}
	service.WriteClipboard = func(text string) {
		app.Clipboard.SetText(text)
	}
	service.ToastPresenter = r.updateToasts
	service.ShowStatusWindow = r.showStatusWindow
	service.CloseStatusWindow = r.closeStatusWindow
	service.ShowMenuWindow = r.showMenuWindow
	service.CloseMenuWindow = r.closeMenuWindow
	service.ResizeMenuWindow = r.resizeMenuWindow
	service.ShowKeyboardWindow = r.showKeyboardWindow
	service.HideKeyboardWindow = r.hideKeyboardWindow
	service.ResizeKeyboardWindow = r.resizeKeyboardWindow
	service.MoveKeyboardWindow = r.moveKeyboardWindow
	r.statusClosed = service.StatusWindowClosed
	// The screen the launcher lives on is the saved displayId, with the primary display as the default.
	// Moving is done through the Wails screen list, so it works on every platform Wails can draw on.
	service.ListDisplays = func() []map[string]any {
		screens := app.Screen.GetAll()
		if len(screens) == 0 {
			return []map[string]any{}
		}
		selected := ""
		if saved := service.Prefs(); saved != nil {
			selected, _ = saved["displayId"].(string)
		}
		hasSelected := false
		for _, screen := range screens {
			if screen.ID == selected {
				hasSelected = true
				break
			}
		}
		if !hasSelected {
			selected = ""
			for _, screen := range screens {
				if screen.IsPrimary {
					selected = screen.ID
					break
				}
			}
		}
		choices := make([]map[string]any, 0, len(screens))
		for index, screen := range screens {
			label := screen.Name
			if label == "" {
				label = fmt.Sprintf("Display %d", index+1)
			}
			choices = append(choices, map[string]any{
				"id": screen.ID, "label": label,
				"primary": screen.IsPrimary, "current": screen.ID == selected,
				"width": screen.Bounds.Width, "height": screen.Bounds.Height,
				"scale": float64(screen.ScaleFactor),
			})
		}
		return choices
	}
	service.ApplyDisplay = func(id string) {
		if r.quitting.Load() {
			return
		}
		_, window := r.get()
		if window == nil {
			return
		}
		screen := app.Screen.GetByID(id)
		if screen == nil {
			return
		}
		if r.windowed {
			// The development window stays a normal centred window on the chosen display.
			if current, err := window.GetScreen(); err == nil && current != nil && current.ID == id {
				return
			}
			window.SetScreen(screen)
			return
		}
		// The panel and the full-display views are placed from the screen's work area or bounds.
		r.setTargetScreen(screen)
		r.applyLayout()
	}
	r.onHide = func() { service.LockParental() }

	window := app.Window.NewWithOptions(r.initialWindowOptions())
	r.setWindow(window)
	r.visible.Store(true)

	service.ChooseFolder = func(title, button, start string) (string, bool) {
		folder, ok := chooseFolder(app, title, button, start)
		return folder, !ok
	}
	d.PickFolder = func(title, button, start string) (string, bool) {
		return chooseFolder(app, title, button, start)
	}
	d.PickFile = func(title, button, start string) (string, bool) {
		return chooseFile(app, title, button, start)
	}
	d.PickFolders = func(title, button, start string) ([]string, bool) {
		return chooseFolders(app, title, button, start)
	}
	d.SaveFile = func(title, defaultName string) (string, bool) {
		return chooseSaveFile(app, title, defaultName)
	}
	d.Confirm = func(title, message, detail, action string) bool {
		return confirmDialog(app, title, message, detail, action)
	}
	d.Relaunch = func() {
		r.relaunch.Store(true)
		go func() {
			time.Sleep(300 * time.Millisecond)
			r.quit()
		}()
	}
	service.StartSitesRefresh()

	// The pad layer runs beside the page: controller bridge, loopback feed,
	// owner watch, pointer mapping and Start-button toggle.
	service.StartPad()

	// The phone server runs beside the page. A port that is already taken is
	// logged once and stays visible in LinkState; the launcher keeps working.
	if err := service.StartPhone(); err != nil {
		log.Printf("netstar: NetStar Remote did not start: %v", err)
	}

	// Closing the window puts the launcher away; only Quit (tray or --quit) stops it.
	window.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
		if r.quitting.Load() {
			return
		}
		r.hide()
		e.Cancel()
	})

	// The page re-reads its lists each time it comes back into view.
	window.RegisterHook(events.Common.WindowShow, func(*application.WindowEvent) {
		r.visible.Store(true)
		// The controller can change the view during start-up, before the
		// window exists; place it again now that Wails has made it.
		r.applyLayout()
		app.Event.Emit("shell:shown")
		// Put the launcher on its saved display once the window and screen list exist.
		displayOnce.Do(func() {
			saved := service.Prefs()
			id, _ := saved["displayId"].(string)
			if id == "" {
				return
			}
			go func() {
				time.Sleep(300 * time.Millisecond)
				service.ApplyDisplay(id)
			}()
		})
	})
	window.RegisterHook(events.Common.WindowHide, func(*application.WindowEvent) {
		r.visible.Store(false)
		app.Event.Emit("shell:hidden")
	})

	// Tray icon: click toggles the launcher, menu shows or hides it, opens
	// Settings, or quits.
	showSettings := func(section, origin string) {
		r.show()
		app.Event.Emit("shell:open-settings", section, origin)
	}
	service.OpenSettingsWindow = func(section string) {
		showSettings(section, "bar")
	}
	tray := app.SystemTray.New()
	tray.SetIcon(netstar.TrayIcon())
	tray.SetTooltip(fmt.Sprintf("%s — launcher (Ctrl+Alt+Space), keyboard (Ctrl+Alt+K), guide card (Ctrl+Alt+G)", appName))
	menu := app.NewMenu()
	menu.Add("Show launcher").OnClick(func(*application.Context) {
		r.show()
	})
	menu.Add("Hide launcher").OnClick(func(*application.Context) {
		r.hide()
	})
	menu.Add("Guide card").OnClick(func(*application.Context) {
		service.ToggleMenu()
	})
	quick := menu.AddSubmenu("Quick controls")
	quick.Add("Audio").OnClick(func(*application.Context) {
		service.ToggleStatus("audio")
	})
	quick.Add("Wi-Fi").OnClick(func(*application.Context) {
		service.ToggleStatus("wifi")
	})
	quick.Add("Bluetooth").OnClick(func(*application.Context) {
		service.ToggleStatus("bluetooth")
	})
	quick.Add("Notifications").OnClick(func(*application.Context) {
		service.ToggleStatus("notifications")
	})
	menu.Add("Settings…").OnClick(func(*application.Context) {
		showSettings("wifi", "tray")
	})
	menu.AddSeparator()
	menu.Add("Quit NetStar Launcher").OnClick(func(*application.Context) {
		r.quit()
	})
	tray.SetMenu(menu)
	tray.OnClick(r.toggle)

	// Global hotkeys: show or hide the launcher, the guide card and the
	// on-screen keyboard, and the quick controls panels, from anywhere.
	if err := app.GlobalShortcut.Register(toggleShortcut, r.toggle); err != nil {
		log.Printf("netstar: could not register %s; use the tray icon instead: %v", toggleShortcut, err)
	}
	if err := app.GlobalShortcut.Register(guideShortcut, func() { service.ToggleMenu() }); err != nil {
		log.Printf("netstar: could not register %s; use the tray or the pad's Guide button instead: %v", guideShortcut, err)
	}
	if err := app.GlobalShortcut.Register(keyboardShortcut, func() { service.ToggleKeyboard() }); err != nil {
		log.Printf("netstar: could not register %s; use L3 on the controller or the tray instead: %v", keyboardShortcut, err)
	}
	for _, shortcut := range statusShortcuts {
		kind := shortcut.kind
		if err := app.GlobalShortcut.Register(shortcut.accelerator, func() { service.ToggleStatus(kind) }); err != nil {
			log.Printf("netstar: could not register %s for %s controls; use the tray instead: %v", shortcut.accelerator, kind, err)
		}
	}

	startSmoke(service, r)
	runErr := runAppAndRelease(app.Run, taskbar.Release)
	service.StopPad()
	service.StopPhone()
	service.StopNowPlaying()
	if runErr != nil {
		log.Fatalf("netstar: %v", runErr)
	}
	service.StopToasts()
	if r.relaunch.Load() {
		if exe, err := os.Executable(); err == nil {
			cmd := exec.Command(exe, os.Args[1:]...)
			cmd.Dir, _ = os.Getwd()
			if err := cmd.Start(); err != nil {
				log.Printf("netstar: could not restart: %v", err)
			}
		}
	}
}

// updateToasts shows the notification window with the current stack of cards,
// or hides it when there are none. The panels are sized for a television seen
// from a sofa: 480 by 112 points with a 14 point gap, top right of the work
// area.
func (r *runner) updateToasts(cards []map[string]any) {
	r.mu.Lock()
	win := r.toastWin
	factory := r.newToastWindow
	r.mu.Unlock()
	if len(cards) == 0 {
		if win != nil {
			win.Hide()
		}
		return
	}
	const (
		cardWidth  = 480
		cardHeight = 112
		gap        = 14
		margin     = 28
	)
	width := cardWidth
	height := len(cards)*cardHeight + (len(cards)-1)*gap
	x, y := 0, 0
	if app, launcher := r.get(); app != nil {
		if screen := primaryScreen(app, launcher); screen != nil {
			area := screen.WorkArea
			if platform.TaskbarHidden() {
				area = screen.Bounds
			}
			x = area.X + area.Width - width - margin
			y = area.Y + margin
		}
	}
	if win == nil && factory != nil {
		win = factory(application.WebviewWindowOptions{
			Title:            "NetStar Launcher notification",
			Width:            width,
			Height:           height,
			InitialPosition:  application.WindowXY,
			X:                x,
			Y:                y,
			Frameless:        true,
			DisableResize:    true,
			AlwaysOnTop:      true,
			BackgroundType:   application.BackgroundTypeTransparent,
			BackgroundColour: application.NewRGBA(0, 0, 0, 0),
			URL:              "/src/toast/",
			Windows: application.WindowsWindow{
				HiddenOnTaskbar:                   true,
				DisableFramelessWindowDecorations: true,
			},
		})
		r.mu.Lock()
		r.toastWin = win
		r.mu.Unlock()
	}
	if win == nil {
		return
	}
	win.SetSize(width, height)
	win.SetPosition(x, y)
	win.Show()
	win.Emit("toast:cards", cards)
}

// selectionResult turns a dialog answer into the picker contract: ok is true
// only when the user chose a path and the dialog did not fail.
func selectionResult(path string, err error) (string, bool) {
	if err != nil || path == "" {
		return "", false
	}
	return path, true
}

func chooseFolder(app *application.App, title, button, start string) (string, bool) {
	dialog := app.Dialog.OpenFile().
		SetTitle(title).
		SetButtonText(button).
		CanChooseDirectories(true).
		CanChooseFiles(false).
		CanCreateDirectories(true)
	if start != "" {
		dialog = dialog.SetDirectory(start)
	}
	folder, err := dialog.PromptForSingleSelection()
	return selectionResult(folder, err)
}

func chooseSaveFile(app *application.App, title, defaultName string) (string, bool) {
	dialog := app.Dialog.SaveFile().
		SetMessage(title).
		SetFilename(defaultName).
		AddFilter("NetStar Launcher profile", "*.json")
	if home, err := os.UserHomeDir(); err == nil {
		docs := filepath.Join(home, "Documents")
		if info, statErr := os.Stat(docs); statErr == nil && info.IsDir() {
			dialog = dialog.SetDirectory(docs)
		}
	}
	path, err := dialog.PromptForSingleSelection()
	return selectionResult(path, err)
}

func confirmDialog(app *application.App, title, message, detail, action string) bool {
	var choice atomic.Bool
	dialog := app.Dialog.Question().
		SetTitle(title).
		SetMessage(message + "\n\n" + detail)
	cancel := dialog.AddButton("Cancel")
	cancel.SetAsCancel()
	dialog.SetDefaultButton(cancel)
	dialog.AddButton(action).OnClick(func() {
		choice.Store(true)
	})
	dialog.Show()
	return choice.Load()
}

func chooseFolders(app *application.App, title, button, start string) ([]string, bool) {
	dialog := app.Dialog.OpenFile().
		SetTitle(title).
		SetButtonText(button).
		CanChooseDirectories(true).
		CanChooseFiles(false).
		CanCreateDirectories(true)
	if start != "" {
		dialog = dialog.SetDirectory(start)
	}
	folders, err := dialog.PromptForMultipleSelection()
	if err != nil {
		return nil, false
	}
	out := make([]string, 0, len(folders))
	for _, folder := range folders {
		if strings.TrimSpace(folder) != "" {
			out = append(out, folder)
		}
	}
	if len(out) == 0 {
		return nil, false
	}
	return out, true
}

func chooseFile(app *application.App, title, button, start string) (string, bool) {
	dialog := app.Dialog.OpenFile().
		SetTitle(title).
		SetButtonText(button).
		CanChooseDirectories(false).
		CanChooseFiles(true).
		// On macOS a .app bundle is a folder. Selecting it as a file lets the
		// programs and games pickers return the bundle path itself.
		TreatsFilePackagesAsDirectories(false)
	if start != "" {
		dialog = dialog.SetDirectory(start)
	}
	file, err := dialog.PromptForSingleSelection()
	return selectionResult(file, err)
}
