package main

import (
	"math"
	"net/url"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// Overlay window sizes, in Wails' device-independent points. The pages scale
// their own type from these sizes.
const (
	menuWidth      = 560
	menuHeight     = 600
	menuMinHeight  = 240
	menuMargin     = 12
	keyboardWidth  = 872
	keyboardHeight = 470
	keyboardMinW   = 320
	keyboardMinH   = 260
	keyboardMargin = 24
	statusWidth    = 470
	statusNoticeW  = 640
	statusMargin   = 24
	statusMinW     = 320
	statusMinH     = 260
)

// The Windows extended style for the keyboard: it must stay above fullscreen
// windows, stay off the taskbar, never activate (the focused window keeps the
// keystrokes it types) and keep transparent composition. Wails replaces the
// whole extended style when ExStyle is set, so the base bits for a transparent
// click-through window (WS_EX_LAYERED | WS_EX_TRANSPARENT) are repeated here
// along with WS_EX_TOOLWINDOW and WS_EX_TOPMOST.
const keyboardWindowsExStyle = 0x08000000 | 0x00080000 | 0x00000020 | 0x00000080 | 0x00000008

var statusHeights = map[string]int{
	"audio":         560,
	"wifi":          660,
	"bluetooth":     600,
	"notifications": 780,
}

var statusTitles = map[string]string{
	"audio":         "Audio",
	"wifi":          "Wi-Fi",
	"bluetooth":     "Bluetooth",
	"notifications": "Notifications",
}

// overlayWindow is the part of a Wails overlay window the runner uses. Tests
// can substitute a fake.
type overlayWindow interface {
	Emit(name string, payload any)
	Show()
	Hide()
	Focus()
	Close()
	SetSize(width, height int)
	SetPosition(x, y int)
	Bounds() application.Rect
	SetBounds(bounds application.Rect)
	ExecJS(script string)
	NativeWindow() unsafe.Pointer
	OnClosing(fn func())
}

type wailsOverlayWindow struct {
	window *application.WebviewWindow
}

func (w *wailsOverlayWindow) Emit(name string, payload any) { w.window.EmitEvent(name, payload) }
func (w *wailsOverlayWindow) Show()                         { w.window.Show() }
func (w *wailsOverlayWindow) Hide()                         { w.window.Hide() }
func (w *wailsOverlayWindow) Focus()                        { w.window.Focus() }
func (w *wailsOverlayWindow) Close()                        { w.window.Close() }
func (w *wailsOverlayWindow) SetSize(width, height int)     { w.window.SetSize(width, height) }
func (w *wailsOverlayWindow) SetPosition(x, y int)          { w.window.SetPosition(x, y) }
func (w *wailsOverlayWindow) Bounds() application.Rect      { return w.window.Bounds() }
func (w *wailsOverlayWindow) SetBounds(bounds application.Rect) {
	w.window.SetBounds(bounds)
}
func (w *wailsOverlayWindow) ExecJS(script string) { w.window.ExecJS(script) }
func (w *wailsOverlayWindow) NativeWindow() unsafe.Pointer {
	return w.window.NativeWindow()
}
func (w *wailsOverlayWindow) OnClosing(fn func()) {
	w.window.RegisterHook(events.Common.WindowClosing, func(*application.WindowEvent) { fn() })
}

func safeOverlayArea(area application.Rect) application.Rect {
	if area.Width <= 0 {
		area.Width = 1280
	}
	if area.Height <= 0 {
		area.Height = 720
	}
	return area
}

func clampInt(value, low, high int) int {
	if high < low {
		return low
	}
	if value < low {
		return low
	}
	if value > high {
		return high
	}
	return value
}

func menuFrame(area application.Rect, height int) application.Rect {
	area = safeOverlayArea(area)
	width := clampInt(menuWidth, 1, max(1, area.Width-menuMargin*2))
	wanted := height
	if wanted <= 0 {
		wanted = menuHeight
	}
	bounded := clampInt(wanted, menuMinHeight, max(menuMinHeight, area.Height-menuMargin*2))
	return application.Rect{
		X:      area.X + (area.Width-width)/2,
		Y:      area.Y + (area.Height-bounded)/2,
		Width:  width,
		Height: bounded,
	}
}

func statusFrame(area application.Rect, kind string) application.Rect {
	area = safeOverlayArea(area)
	width := statusWidth
	if kind == "notifications" {
		width = statusNoticeW
	}
	height := statusHeights[kind]
	if height == 0 {
		height = statusHeights["wifi"]
	}
	maxWidth := max(1, area.Width-statusMargin*2)
	maxHeight := max(1, area.Height-statusMargin*2)
	width = clampInt(width, min(statusMinW, maxWidth), maxWidth)
	height = clampInt(height, min(statusMinH, maxHeight), maxHeight)
	x := area.X + area.Width - width - statusMargin
	if x < area.X+statusMargin {
		x = area.X + statusMargin
	}
	y := area.Y + area.Height - height - statusMargin
	if y < area.Y+statusMargin {
		y = area.Y + statusMargin
	}
	return application.Rect{X: x, Y: y, Width: width, Height: height}
}

func keyboardFrame(area application.Rect, zoom float64) application.Rect {
	area = safeOverlayArea(area)
	if zoom <= 0 {
		zoom = 1
	}
	zoom = math.Max(0.6, math.Min(2, zoom))
	maxWidth := max(1, area.Width-keyboardMargin*2)
	maxHeight := max(1, area.Height-keyboardMargin*2)
	width := clampInt(int(math.Round(keyboardWidth*zoom)), min(keyboardMinW, maxWidth), maxWidth)
	height := clampInt(int(math.Round(keyboardHeight*zoom)), min(keyboardMinH, maxHeight), maxHeight)
	return application.Rect{
		X:      area.X + (area.Width-width)/2,
		Y:      area.Y + (area.Height-height)/2,
		Width:  width,
		Height: height,
	}
}

func (r *runner) overlayArea() application.Rect {
	app, launcher := r.get()
	if app == nil {
		return application.Rect{}
	}
	if screen := primaryScreen(app, launcher); screen != nil {
		return screen.WorkArea
	}
	return application.Rect{}
}

func transparentOverlayOptions(title, pageURL string, frame application.Rect) application.WebviewWindowOptions {
	return application.WebviewWindowOptions{
		Title:            title,
		Width:            frame.Width,
		Height:           frame.Height,
		InitialPosition:  application.WindowXY,
		X:                frame.X,
		Y:                frame.Y,
		Frameless:        true,
		DisableResize:    true,
		AlwaysOnTop:      true,
		BackgroundType:   application.BackgroundTypeTransparent,
		BackgroundColour: application.NewRGBA(0, 0, 0, 0),
		URL:              pageURL,
		Windows: application.WindowsWindow{
			HiddenOnTaskbar:                   true,
			DisableFramelessWindowDecorations: true,
		},
	}
}

// showMenuWindow shows or focuses the guide pause card window.
func (r *runner) showMenuWindow() {
	r.mu.Lock()
	win := r.menuWin
	factory := r.newOverlayWindow
	height := r.menuHeight
	r.mu.Unlock()
	frame := menuFrame(r.overlayArea(), height)
	if win == nil && factory != nil {
		win = factory(transparentOverlayOptions("NetStar Launcher Menu", "/src/menu/", frame))
		r.mu.Lock()
		r.menuWin = win
		r.mu.Unlock()
	}
	if win == nil {
		return
	}
	win.SetBounds(frame)
	win.Show()
	win.Focus()
}

// resizeMenuWindow fits the card to the rows its page measured.
func (r *runner) resizeMenuWindow(height int) {
	if height <= 0 {
		return
	}
	r.mu.Lock()
	r.menuHeight = height
	win := r.menuWin
	r.mu.Unlock()
	if win == nil {
		return
	}
	frame := menuFrame(r.overlayArea(), height)
	if bounds := win.Bounds(); bounds != frame {
		win.SetBounds(frame)
	}
}

func (r *runner) closeMenuWindow() {
	r.mu.Lock()
	win := r.menuWin
	r.mu.Unlock()
	if win != nil {
		win.Hide()
	}
}

// showStatusWindow opens one quick controls panel in a fresh window, so the
// panel URL and its page state are always for the requested kind.
func (r *runner) showStatusWindow(kind string) {
	if kind == "" {
		kind = "audio"
	}
	r.mu.Lock()
	old := r.statusWin
	r.statusWin = nil
	factory := r.newOverlayWindow
	r.mu.Unlock()
	if old != nil {
		old.Close()
	}
	if factory == nil {
		return
	}
	frame := statusFrame(r.overlayArea(), kind)
	title := "NetStar Launcher quick controls"
	if label := statusTitles[kind]; label != "" {
		title = "NetStar Launcher " + label
	}
	win := factory(transparentOverlayOptions(title, "/src/status/?panel="+url.QueryEscape(kind), frame))
	win.OnClosing(func() { r.statusWindowGone(win, kind) })
	r.mu.Lock()
	r.statusWin = win
	r.mu.Unlock()
	win.SetBounds(frame)
	win.Show()
	win.Focus()
}

func (r *runner) statusWindowGone(win overlayWindow, kind string) {
	r.mu.Lock()
	if r.statusWin != win {
		r.mu.Unlock()
		return
	}
	r.statusWin = nil
	closed := r.statusClosed
	r.mu.Unlock()
	if closed != nil {
		closed(kind)
	}
}

func (r *runner) closeStatusWindow() {
	r.mu.Lock()
	win := r.statusWin
	r.statusWin = nil
	r.mu.Unlock()
	if win != nil {
		win.Close()
	}
}

// showKeyboardWindow creates the on-screen keyboard window on first use and
// shows it without taking focus. It is hidden on close and kept for reuse.
func (r *runner) showKeyboardWindow(mode string) {
	_ = mode
	r.mu.Lock()
	win := r.keyboardWin
	factory := r.newOverlayWindow
	zoom := r.keyboardZoom
	if zoom <= 0 {
		zoom = 1
		r.keyboardZoom = zoom
	}
	r.mu.Unlock()
	frame := keyboardFrame(r.overlayArea(), zoom)
	if win == nil && factory != nil {
		options := transparentOverlayOptions("NetStar Launcher Keyboard", "/src/keyboard/", frame)
		options.IgnoreMouseEvents = true
		options.Windows.ExStyle = keyboardWindowsExStyle
		win = factory(options)
		r.mu.Lock()
		r.keyboardWin = win
		r.mu.Unlock()
	}
	if win == nil {
		return
	}
	win.SetBounds(frame)
	win.Show()
}

func (r *runner) hideKeyboardWindow() {
	r.mu.Lock()
	win := r.keyboardWin
	r.mu.Unlock()
	if win != nil {
		win.Hide()
	}
}

func (r *runner) resizeKeyboardWindow(zoom float64) {
	if zoom <= 0 {
		return
	}
	r.mu.Lock()
	r.keyboardZoom = zoom
	win := r.keyboardWin
	r.mu.Unlock()
	if win == nil {
		return
	}
	win.SetBounds(keyboardFrame(r.overlayArea(), zoom))
}

func (r *runner) moveKeyboardWindow(dx, dy int) {
	if dx == 0 && dy == 0 {
		return
	}
	r.mu.Lock()
	win := r.keyboardWin
	r.mu.Unlock()
	if win == nil {
		return
	}
	area := safeOverlayArea(r.overlayArea())
	bounds := win.Bounds()
	x := bounds.X + dx
	y := bounds.Y + dy
	if x < area.X {
		x = area.X
	}
	if x+bounds.Width > area.X+area.Width {
		x = area.X + area.Width - bounds.Width
	}
	if y < area.Y {
		y = area.Y
	}
	if y+bounds.Height > area.Y+area.Height {
		y = area.Y + area.Height - bounds.Height
	}
	if x == bounds.X && y == bounds.Y {
		return
	}
	win.SetPosition(x, y)
}
