//go:build linux

package platform

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
)

// x11Injector sends input to the focused window through XTest on an X11
// session. Wayland does not let a normal client move the shared pointer or
// inject keys into another window, so Wayland sessions report the adapter as
// unavailable instead of pretending it works.
type x11Injector struct {
	mu      sync.Mutex
	loaded  bool
	loadErr string
	x11     uintptr
	xtst    uintptr
	display unsafe.Pointer

	xOpenDisplay  func(string) unsafe.Pointer
	xCloseDisplay func(unsafe.Pointer) int32
	xFlush        func(unsafe.Pointer) int32
	xSync         func(unsafe.Pointer, int32) int32
	xKeysymToKey  func(unsafe.Pointer, uintptr) uint8
	xStringToKey  func(string) uintptr
	xRootWindow   func(unsafe.Pointer) uintptr
	xQueryPointer func(unsafe.Pointer, uintptr, *uintptr, *uintptr, *int32, *int32, *int32, *int32, *uint32) int32
	xFakeMotion   func(unsafe.Pointer, int32, int32, int32, uintptr) int32
	xFakeRel      func(unsafe.Pointer, int32, int32, uintptr) int32
	xFakeButton   func(unsafe.Pointer, uint32, int32, uintptr) int32
	xFakeKey      func(unsafe.Pointer, uint32, int32, uintptr) int32

	remainderX int
	remainderY int
}

func newInjector() Injector { return &x11Injector{} }

func x11Session() bool {
	if strings.TrimSpace(os.Getenv("DISPLAY")) == "" {
		return false
	}
	if strings.EqualFold(os.Getenv("XDG_SESSION_TYPE"), "wayland") {
		return false
	}
	// XWayland sets DISPLAY beside WAYLAND_DISPLAY. Treat that session as
	// Wayland-limited: XTest reaches X11 clients only, not native Wayland ones.
	if strings.TrimSpace(os.Getenv("WAYLAND_DISPLAY")) != "" {
		return false
	}
	return true
}

func (x *x11Injector) load() error {
	x.mu.Lock()
	defer x.mu.Unlock()
	return x.loadLocked()
}

func (x *x11Injector) loadLocked() error {
	if x.loaded {
		if x.loadErr != "" {
			return errors.New(x.loadErr)
		}
		return nil
	}
	x.loaded = true
	if strings.TrimSpace(os.Getenv("DISPLAY")) == "" {
		x.loadErr = "Input injection needs an X11 display (DISPLAY is not set)."
		return errors.New(x.loadErr)
	}
	if strings.EqualFold(os.Getenv("XDG_SESSION_TYPE"), "wayland") || strings.TrimSpace(os.Getenv("WAYLAND_DISPLAY")) != "" {
		x.loadErr = "Input injection is limited to X11 sessions on Linux; this is a Wayland session."
		return errors.New(x.loadErr)
	}
	x11, err := purego.Dlopen("libX11.so.6", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		x.loadErr = "libX11.so.6 is not available: " + err.Error()
		return errors.New(x.loadErr)
	}
	xtst, err := purego.Dlopen("libXtst.so.6", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		x.loadErr = "libXtst.so.6 is not available: " + err.Error()
		return errors.New(x.loadErr)
	}
	x.x11 = x11
	x.xtst = xtst
	purego.RegisterLibFunc(&x.xOpenDisplay, x11, "XOpenDisplay")
	purego.RegisterLibFunc(&x.xCloseDisplay, x11, "XCloseDisplay")
	purego.RegisterLibFunc(&x.xFlush, x11, "XFlush")
	purego.RegisterLibFunc(&x.xSync, x11, "XSync")
	purego.RegisterLibFunc(&x.xKeysymToKey, x11, "XKeysymToKeycode")
	purego.RegisterLibFunc(&x.xStringToKey, x11, "XStringToKeysym")
	purego.RegisterLibFunc(&x.xRootWindow, x11, "XDefaultRootWindow")
	purego.RegisterLibFunc(&x.xQueryPointer, x11, "XQueryPointer")
	purego.RegisterLibFunc(&x.xFakeButton, xtst, "XTestFakeButtonEvent")
	purego.RegisterLibFunc(&x.xFakeKey, xtst, "XTestFakeKeyEvent")
	// XTestFakeRelativeMotionEvent has been in libXtst since XTest 2.2.
	if _, err := purego.Dlsym(xtst, "XTestFakeRelativeMotionEvent"); err == nil {
		purego.RegisterLibFunc(&x.xFakeRel, xtst, "XTestFakeRelativeMotionEvent")
	} else {
		purego.RegisterLibFunc(&x.xFakeMotion, xtst, "XTestFakeMotionEvent")
	}
	x.display = x.xOpenDisplay("")
	if x.display == nil {
		x.loadErr = "Could not open the X11 display."
		return errors.New(x.loadErr)
	}
	return nil
}

func (x *x11Injector) Available() (bool, string) {
	if !x11Session() {
		if strings.TrimSpace(os.Getenv("DISPLAY")) == "" {
			return false, "Input injection needs an X11 display (DISPLAY is not set)."
		}
		return false, "Input injection is limited to X11 sessions on Linux; this is a Wayland session."
	}
	if err := x.load(); err != nil {
		return false, err.Error()
	}
	return true, ""
}

func (x *x11Injector) RequestAccess() bool {
	ok, _ := x.Available()
	return ok
}

func (x *x11Injector) ready() error {
	if err := x.load(); err != nil {
		return err
	}
	if x.display == nil {
		return errors.New("Could not open the X11 display.")
	}
	return nil
}

func (x *x11Injector) MoveMouse(dx, dy int) error {
	if dx == 0 && dy == 0 {
		return nil
	}
	x.mu.Lock()
	defer x.mu.Unlock()
	if err := x.loadLocked(); err != nil {
		return err
	}
	if x.xFakeRel != nil {
		x.xFakeRel(x.display, int32(dx), int32(dy), 0)
	} else {
		// Older libXtst has no relative call: read the pointer position and
		// move to it plus the delta.
		root := x.xRootWindow(x.display)
		var rootReturn, childReturn uintptr
		var rootX, rootY, winX, winY int32
		var mask uint32
		if root == 0 || x.xQueryPointer(x.display, root, &rootReturn, &childReturn, &rootX, &rootY, &winX, &winY, &mask) == 0 {
			return errors.New("could not read the pointer position for XTest motion")
		}
		x.xFakeMotion(x.display, -1, rootX+int32(dx), rootY+int32(dy), 0)
	}
	x.xFlush(x.display)
	return nil
}

func (x *x11Injector) MouseButton(button string, down bool) error {
	return x.buttonEvent(1, down, button == "right")
}

func (x *x11Injector) buttonEvent(button uint32, down bool, right bool) error {
	x.mu.Lock()
	defer x.mu.Unlock()
	if err := x.loadLocked(); err != nil {
		return err
	}
	if right {
		button = 3
	}
	press := int32(0)
	if down {
		press = 1
	}
	x.xFakeButton(x.display, button, press, 0)
	x.xFlush(x.display)
	return nil
}

func (x *x11Injector) Wheel(amount int, horizontal bool) error {
	if amount == 0 {
		return nil
	}
	x.mu.Lock()
	defer x.mu.Unlock()
	if err := x.loadLocked(); err != nil {
		return err
	}
	// X11 wheels are buttons (4 up, 5 down, 6 left, 7 right) in whole
	// notches. Keep the remainder so small smooth-scroll steps add up.
	remainder := &x.remainderY
	if horizontal {
		remainder = &x.remainderX
	}
	*remainder += amount
	for *remainder >= 120 {
		*remainder -= 120
		button := uint32(4)
		if horizontal {
			button = 7
		}
		x.fakeButtonLocked(button, true)
		x.fakeButtonLocked(button, false)
	}
	for *remainder <= -120 {
		*remainder += 120
		button := uint32(5)
		if horizontal {
			button = 6
		}
		x.fakeButtonLocked(button, true)
		x.fakeButtonLocked(button, false)
	}
	x.xFlush(x.display)
	return nil
}

func (x *x11Injector) fakeButtonLocked(button uint32, down bool) {
	press := int32(0)
	if down {
		press = 1
	}
	x.xFakeButton(x.display, button, press, 0)
}

func (x *x11Injector) fakeKeyLocked(vk int, down bool) {
	keycode := x.keycodeForVirtualKeyLocked(vk)
	if keycode == 0 {
		return
	}
	press := int32(0)
	if down {
		press = 1
	}
	x.xFakeKey(x.display, uint32(keycode), press, 0)
}

func (x *x11Injector) keycodeForVirtualKeyLocked(vk int) uint8 {
	if vk == 0 {
		return 0
	}
	// Virtual-key codes for letters and digits are ASCII upper case.
	if (vk >= 'A' && vk <= 'Z') || (vk >= '0' && vk <= '9') {
		keysym := x.xStringToKey(strings.ToLower(string(rune(vk))))
		if keysym == 0 {
			return 0
		}
		return x.xKeysymToKey(x.display, keysym)
	}
	names := map[int]string{
		0x08: "BackSpace", 0x09: "Tab", 0x0d: "Return", 0x10: "Shift_L", 0x11: "Control_L",
		0x12: "Alt_L", 0x13: "Pause", 0x14: "Caps_Lock", 0x1b: "Escape", 0x20: "space",
		0x21: "Prior", 0x22: "Next", 0x23: "End", 0x24: "Home", 0x25: "Left", 0x26: "Up",
		0x27: "Right", 0x28: "Down", 0x2d: "Insert", 0x2e: "Delete", 0x5b: "Super_L",
		0x5c: "Super_R", 0x5d: "Menu", 0x90: "Num_Lock", 0x91: "Scroll_Lock",
		0xa0: "Shift_L", 0xa1: "Shift_R", 0xa2: "Control_L", 0xa3: "Control_R",
		0xa4: "Alt_L", 0xa5: "Alt_R", 0xb0: "XF86AudioNext", 0xb1: "XF86AudioPrev",
		0xb2: "XF86AudioStop", 0xb3: "XF86AudioPlay", 0xba: "semicolon", 0xbb: "equal",
		0xbc: "comma", 0xbd: "minus", 0xbe: "period", 0xbf: "slash", 0xc0: "grave",
		0xdb: "bracketleft", 0xdc: "backslash", 0xdd: "bracketright", 0xde: "apostrophe",
	}
	if name, ok := names[vk]; ok {
		keysym := x.xStringToKey(name)
		if keysym == 0 {
			return 0
		}
		return x.xKeysymToKey(x.display, keysym)
	}
	// Function keys F1-F24.
	if vk >= 0x70 && vk <= 0x87 {
		name := fmt.Sprintf("F%d", vk-0x6f)
		if keysym := x.xStringToKey(name); keysym != 0 {
			return x.xKeysymToKey(x.display, keysym)
		}
	}
	return 0
}

func (x *x11Injector) KeyPress(vk int, modifiers ...int) error {
	if vk <= 0 {
		return fmt.Errorf("unknown key code %d", vk)
	}
	x.mu.Lock()
	defer x.mu.Unlock()
	if err := x.loadLocked(); err != nil {
		return err
	}
	if x.keycodeForVirtualKeyLocked(vk) == 0 {
		return fmt.Errorf("key %d has no X11 keycode in this layout", vk)
	}
	for _, mod := range modifiers {
		if mod > 0 {
			x.fakeKeyLocked(mod, true)
		}
	}
	x.fakeKeyLocked(vk, true)
	x.fakeKeyLocked(vk, false)
	for i := len(modifiers) - 1; i >= 0; i-- {
		if modifiers[i] > 0 {
			x.fakeKeyLocked(modifiers[i], false)
		}
	}
	x.xFlush(x.display)
	return nil
}

// x11CharKeysym maps printable ASCII to X11 keysyms, with whether Shift is
// needed for the US layout. X11 keymaps are layout-dependent; XKeysymToKeycode
// resolves the symbol when the layout has it.
func x11CharKeysym(r rune) (name string, shift bool, ok bool) {
	if r >= 'a' && r <= 'z' {
		return string(r), false, true
	}
	if r >= 'A' && r <= 'Z' {
		return strings.ToLower(string(r)), true, true
	}
	if r >= '0' && r <= '9' {
		return string(r), false, true
	}
	table := map[rune]struct {
		name  string
		shift bool
	}{
		' ': {"space", false}, '\n': {"Return", false}, '\t': {"Tab", false},
		'!': {"1", true}, '@': {"2", true}, '#': {"3", true}, '$': {"4", true}, '%': {"5", true},
		'^': {"6", true}, '&': {"7", true}, '*': {"8", true}, '(': {"9", true}, ')': {"0", true},
		'-': {"minus", false}, '_': {"minus", true}, '=': {"equal", false}, '+': {"equal", true},
		'[': {"bracketleft", false}, '{': {"bracketleft", true}, ']': {"bracketright", false},
		'}': {"bracketright", true}, '\\': {"backslash", false}, '|': {"backslash", true},
		';': {"semicolon", false}, ':': {"semicolon", true}, '\'': {"apostrophe", false},
		'"': {"apostrophe", true}, ',': {"comma", false}, '<': {"comma", true},
		'.': {"period", false}, '>': {"period", true}, '/': {"slash", false},
		'?': {"slash", true}, '`': {"grave", false}, '~': {"grave", true},
	}
	if entry, found := table[r]; found {
		return entry.name, entry.shift, true
	}
	return "", false, false
}

func (x *x11Injector) TypeText(text string) error {
	x.mu.Lock()
	defer x.mu.Unlock()
	if err := x.loadLocked(); err != nil {
		return err
	}
	shiftKeysym := x.xStringToKey("Shift_L")
	var shiftCode uint8
	if shiftKeysym != 0 {
		shiftCode = x.xKeysymToKey(x.display, shiftKeysym)
	}
	for _, r := range text {
		name, shift, ok := x11CharKeysym(r)
		if !ok {
			return fmt.Errorf("X11 typing supports ASCII text only; %q is not ASCII", string(r))
		}
		keysym := x.xStringToKey(name)
		if keysym == 0 {
			return fmt.Errorf("X11 has no keysym for %q", string(r))
		}
		code := x.xKeysymToKey(x.display, keysym)
		if code == 0 {
			return fmt.Errorf("X11 has no keycode for %q in this layout", string(r))
		}
		shifted := shift && shiftCode != 0
		if shifted {
			x.xFakeKey(x.display, uint32(shiftCode), 1, 0)
		}
		x.xFakeKey(x.display, uint32(code), 1, 0)
		x.xFakeKey(x.display, uint32(code), 0, 0)
		if shifted {
			x.xFakeKey(x.display, uint32(shiftCode), 0, 0)
		}
	}
	x.xFlush(x.display)
	return nil
}
