package main

import (
	"strings"
	"sync"
	"testing"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type fakeOverlayWindow struct {
	mu          sync.Mutex
	options     application.WebviewWindowOptions
	bounds      application.Rect
	shown       int
	hidden      int
	focused     int
	closed      int
	scripts     []string
	closingHook func()
}

func (f *fakeOverlayWindow) Emit(name string, payload any) {}
func (f *fakeOverlayWindow) Show() {
	f.mu.Lock()
	f.shown++
	f.mu.Unlock()
}
func (f *fakeOverlayWindow) Hide() {
	f.mu.Lock()
	f.hidden++
	f.mu.Unlock()
}
func (f *fakeOverlayWindow) Focus() {
	f.mu.Lock()
	f.focused++
	f.mu.Unlock()
}
func (f *fakeOverlayWindow) Close() {
	f.mu.Lock()
	f.closed++
	hook := f.closingHook
	f.mu.Unlock()
	if hook != nil {
		hook()
	}
}
func (f *fakeOverlayWindow) SetSize(width, height int) {
	f.mu.Lock()
	f.bounds.Width, f.bounds.Height = width, height
	f.mu.Unlock()
}
func (f *fakeOverlayWindow) SetPosition(x, y int) {
	f.mu.Lock()
	f.bounds.X, f.bounds.Y = x, y
	f.mu.Unlock()
}
func (f *fakeOverlayWindow) Bounds() application.Rect {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.bounds
}
func (f *fakeOverlayWindow) SetBounds(bounds application.Rect) {
	f.mu.Lock()
	f.bounds = bounds
	f.mu.Unlock()
}
func (f *fakeOverlayWindow) ExecJS(script string) {
	f.mu.Lock()
	f.scripts = append(f.scripts, script)
	f.mu.Unlock()
}
func (f *fakeOverlayWindow) NativeWindow() unsafe.Pointer { return nil }
func (f *fakeOverlayWindow) OnClosing(fn func()) {
	f.mu.Lock()
	f.closingHook = fn
	f.mu.Unlock()
}

func TestOverlayFramesStayInsideWorkArea(t *testing.T) {
	area := application.Rect{X: 0, Y: 0, Width: 1920, Height: 1040}
	if got := menuFrame(area, 0); got.Width != menuWidth || got.Height != menuHeight || got.X != (1920-menuWidth)/2 || got.Y != (1040-menuHeight)/2 {
		t.Fatalf("menuFrame default = %#v", got)
	}
	if got := menuFrame(area, 4000); got.Height != 1040-menuMargin*2 {
		t.Fatalf("menuFrame cap = %#v", got)
	}
	if got := menuFrame(area, 100); got.Height != menuMinHeight {
		t.Fatalf("menuFrame floor = %#v", got)
	}
	if got := statusFrame(area, "notifications"); got.Width != statusNoticeW || got.Height != statusHeights["notifications"] {
		t.Fatalf("statusFrame notifications = %#v", got)
	}
	if got := statusFrame(area, "audio"); got.Width != statusWidth || got.Height != statusHeights["audio"] {
		t.Fatalf("statusFrame audio = %#v", got)
	}
	if got := statusFrame(application.Rect{Width: 400, Height: 300}, "notifications"); got.X < 0 || got.Y < 0 || got.X+got.Width > 400 || got.Y+got.Height > 300 {
		t.Fatalf("statusFrame small area = %#v", got)
	}
	if got := keyboardFrame(area, 1); got.Width != keyboardWidth || got.Height != keyboardHeight || got.X != (1920-keyboardWidth)/2 || got.Y != (1040-keyboardHeight)/2 {
		t.Fatalf("keyboardFrame 1 = %#v", got)
	}
	if got := keyboardFrame(area, 2); got.Width != 1744 || got.Height != 940 {
		t.Fatalf("keyboardFrame 2 = %#v", got)
	}
	if got := keyboardFrame(application.Rect{Width: 500, Height: 360}, 2); got.X < 0 || got.Y < 0 || got.Width > 500-keyboardMargin*2 || got.Height > 360-keyboardMargin*2 {
		t.Fatalf("keyboardFrame small area = %#v", got)
	}
}

func TestOverlayWindowsLifecycle(t *testing.T) {
	r := &runner{}
	created := make([]*fakeOverlayWindow, 0, 4)
	r.newOverlayWindow = func(options application.WebviewWindowOptions) overlayWindow {
		win := &fakeOverlayWindow{options: options, bounds: application.Rect{X: options.X, Y: options.Y, Width: options.Width, Height: options.Height}}
		created = append(created, win)
		return win
	}
	statusClosed := ""
	r.statusClosed = func(kind string) { statusClosed = kind }

	// Guide card: made once, resized, hidden, then reused.
	r.showMenuWindow()
	if len(created) != 1 || created[0].options.URL != "/src/menu/" {
		t.Fatalf("menu window options = %#v created=%d", created, len(created))
	}
	if created[0].shown != 1 || created[0].focused != 1 {
		t.Fatalf("menu show/focus = %d/%d", created[0].shown, created[0].focused)
	}
	r.resizeMenuWindow(500)
	if got := created[0].bounds; got.Height != 500 || got.Width != menuWidth {
		t.Fatalf("menu bounds after resize = %#v", got)
	}
	r.closeMenuWindow()
	if created[0].hidden != 1 {
		t.Fatalf("menu hide count = %d", created[0].hidden)
	}
	r.showMenuWindow()
	if len(created) != 1 || created[0].shown != 2 {
		t.Fatalf("menu was not reused: created=%d shown=%d", len(created), created[0].shown)
	}
	r.closeMenuWindow()

	// Quick controls: a fresh window per panel; replacing closes the old one.
	r.showStatusWindow("notifications")
	if len(created) != 2 {
		t.Fatalf("status window not created: %d", len(created))
	}
	first := created[1]
	if !strings.Contains(first.options.URL, "/src/status/?panel=notifications") {
		t.Fatalf("status URL = %q", first.options.URL)
	}
	if first.bounds.Width != statusNoticeW || first.shown != 1 || first.focused != 1 {
		t.Fatalf("status window = %#v shown=%d focused=%d", first.bounds, first.shown, first.focused)
	}
	r.showStatusWindow("audio")
	if first.closed != 1 {
		t.Fatalf("old status window not closed: %d", first.closed)
	}
	second := created[2]
	if !strings.Contains(second.options.URL, "panel=audio") || second.bounds.Width != statusWidth {
		t.Fatalf("second status window = %#v URL=%q", second.bounds, second.options.URL)
	}
	r.closeStatusWindow()
	if second.closed != 1 {
		t.Fatalf("status close count = %d", second.closed)
	}
	// Closing a live status window through the OS tells the shell its kind.
	r.showStatusWindow("wifi")
	third := created[3]
	if third.closingHook == nil {
		t.Fatal("status window has no closing hook")
	}
	third.closingHook()
	if statusClosed != "wifi" {
		t.Fatalf("statusClosed = %q", statusClosed)
	}

	// Keyboard: no-activate transparent window, reused, zoomed and moved.
	r.showKeyboardWindow("text")
	kbIndex := len(created) - 1
	kb := created[kbIndex]
	if kb.options.URL != "/src/keyboard/" || !kb.options.IgnoreMouseEvents {
		t.Fatalf("keyboard options = %#v", kb.options)
	}
	if kb.options.Windows.ExStyle != keyboardWindowsExStyle {
		t.Fatalf("keyboard ExStyle = %#x", kb.options.Windows.ExStyle)
	}
	if kb.shown != 1 || kb.focused != 0 {
		t.Fatalf("keyboard show/focus = %d/%d", kb.shown, kb.focused)
	}
	if kb.bounds.Width != keyboardWidth || kb.bounds.Height != keyboardHeight {
		t.Fatalf("keyboard bounds = %#v", kb.bounds)
	}
	r.resizeKeyboardWindow(1.5)
	// The fallback work area is 1280x720, so the zoomed 1308x705 window is
	// capped to the work area with a 24 point margin on every side.
	if kb.bounds.Width != 1280-keyboardMargin*2 || kb.bounds.Height != 720-keyboardMargin*2 || kb.bounds.X != keyboardMargin || kb.bounds.Y != keyboardMargin {
		t.Fatalf("keyboard zoomed bounds = %#v", kb.bounds)
	}
	before := kb.bounds
	r.moveKeyboardWindow(-5000, -5000)
	if kb.bounds.X != 0 || kb.bounds.Y != 0 || kb.bounds.Width != before.Width || kb.bounds.Height != before.Height {
		t.Fatalf("keyboard moved bounds = %#v", kb.bounds)
	}
	r.hideKeyboardWindow()
	if kb.hidden != 1 {
		t.Fatalf("keyboard hide count = %d", kb.hidden)
	}
	r.showKeyboardWindow("pin")
	if len(created) != kbIndex+1 || kb.shown != 2 {
		t.Fatalf("keyboard was not reused: created=%d shown=%d", len(created), kb.shown)
	}
}
