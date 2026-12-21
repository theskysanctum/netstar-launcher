//go:build darwin

package platform

import (
	"errors"
	"fmt"
	"structs"
	"sync"
	"unicode/utf16"
	"unsafe"

	"github.com/ebitengine/purego"
)

// macOS keyboard and mouse injection goes through CoreGraphics event taps
// (CGEventPost), the same API automation tools use. Posting events needs the
// process to be trusted for Accessibility / PostEvent access; the system
// prompt is shown on first use, never at start-up.
type cgPoint struct {
	_ structs.HostLayout
	X float64
	Y float64
}

const (
	cgEventLeftMouseDown    = 1
	cgEventLeftMouseUp      = 2
	cgEventRightMouseDown   = 3
	cgEventRightMouseUp     = 4
	cgEventMouseMoved       = 5
	cgEventLeftMouseDragged = 6
	cgEventScrollWheel      = 22
	cgEventKeyDown          = 10
	cgEventKeyUp            = 11
	cgMouseButtonLeft       = 0
	cgMouseButtonRight      = 1
	cgScrollUnitLine        = 0
	cgScrollUnitPixel       = 1
	cgHIDEventTap           = 0
	cgSessionEventTap       = 1
	cgAnnotatedSessionTap   = 2

	cgFlagMaskShift   = 1 << 17
	cgFlagMaskControl = 1 << 18
	cgFlagMaskAlt     = 1 << 19
	cgFlagMaskCommand = 1 << 20
)

// Virtual-key codes (Windows numbering, which the phone sends) mapped to
// macOS ANSI key codes. Letters and digits use the physical US key positions,
// which is what CGEventCreateKeyboardEvent expects.
var macKeyCodes = map[int]uint16{
	0x08: 51, 0x09: 48, 0x0d: 36, 0x10: 56, 0x11: 59, 0x12: 58, 0x13: 35, 0x14: 57,
	0x1b: 53, 0x20: 49, 0x21: 116, 0x22: 121, 0x23: 119, 0x24: 115, 0x25: 123,
	0x26: 126, 0x27: 124, 0x28: 125, 0x2d: 114, 0x2e: 117, 0x5b: 55, 0x5c: 55,
	0x5d: 110, 0x90: 71, 0xa0: 56, 0xa1: 56, 0xa2: 59, 0xa3: 59, 0xa4: 58, 0xa5: 58,
	0xba: 41, 0xbb: 24, 0xbc: 43, 0xbd: 27, 0xbe: 47, 0xbf: 44, 0xc0: 50,
	0xdb: 33, 0xdc: 42, 0xdd: 30, 0xde: 39,
	0x30: 29, 0x31: 18, 0x32: 19, 0x33: 20, 0x34: 21, 0x35: 23, 0x36: 22, 0x37: 26, 0x38: 28, 0x39: 25,
	0x41: 0, 0x42: 11, 0x43: 8, 0x44: 2, 0x45: 14, 0x46: 3, 0x47: 5, 0x48: 4, 0x49: 34, 0x4a: 38,
	0x4b: 40, 0x4c: 37, 0x4d: 46, 0x4e: 45, 0x4f: 31, 0x50: 35, 0x51: 12, 0x52: 15, 0x53: 1, 0x54: 17,
	0x55: 32, 0x56: 9, 0x57: 13, 0x58: 7, 0x59: 16, 0x5a: 6,
}

type cgInjector struct {
	mu      sync.Mutex
	loaded  bool
	loadErr string
	cg      uintptr
	cf      uintptr

	axPreflight func() bool
	axRequest   func() bool
	eventCreate func(unsafe.Pointer) unsafe.Pointer
	eventPost   func(uint32, unsafe.Pointer)
	eventLoc    func(unsafe.Pointer) cgPoint
	mouseEvent  func(unsafe.Pointer, uint32, cgPoint, uint32) unsafe.Pointer
	keyEvent    func(unsafe.Pointer, uint16, bool) unsafe.Pointer
	setFlags    func(unsafe.Pointer, uint64)
	setUnicode  func(unsafe.Pointer, uintptr, *uint16)
	scrollEvent func(unsafe.Pointer, uint32, uint32, int32, int32, int32) unsafe.Pointer
	cfRelease   func(unsafe.Pointer)

	// Wheel amounts use the 120-unit notch where the pointer mapping works;
	// keep the part below one line so slow turns add up.
	wheelRestX int
	wheelRestY int
}

func newInjector() Injector { return &cgInjector{} }

func (c *cgInjector) load() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.loadLocked()
}

func (c *cgInjector) loadLocked() error {
	if c.loaded {
		if c.loadErr != "" {
			return errors.New(c.loadErr)
		}
		return nil
	}
	c.loaded = true
	cg, err := purego.Dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		c.loadErr = "CoreGraphics is not available: " + err.Error()
		return errors.New(c.loadErr)
	}
	cf, err := purego.Dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		c.loadErr = "CoreFoundation is not available: " + err.Error()
		return errors.New(c.loadErr)
	}
	c.cg, c.cf = cg, cf
	registerDarwinOptional(cg, "CGPreflightPostEventAccess", &c.axPreflight)
	registerDarwinOptional(cg, "CGRequestPostEventAccess", &c.axRequest)
	purego.RegisterLibFunc(&c.eventCreate, cg, "CGEventCreate")
	purego.RegisterLibFunc(&c.eventPost, cg, "CGEventPost")
	purego.RegisterLibFunc(&c.eventLoc, cg, "CGEventGetLocation")
	purego.RegisterLibFunc(&c.mouseEvent, cg, "CGEventCreateMouseEvent")
	purego.RegisterLibFunc(&c.keyEvent, cg, "CGEventCreateKeyboardEvent")
	purego.RegisterLibFunc(&c.setFlags, cg, "CGEventSetFlags")
	purego.RegisterLibFunc(&c.setUnicode, cg, "CGEventKeyboardSetUnicodeString")
	// The non-variadic form takes vertical and horizontal lines directly.
	purego.RegisterLibFunc(&c.scrollEvent, cg, "CGEventCreateScrollWheelEvent2")
	purego.RegisterLibFunc(&c.cfRelease, cf, "CFRelease")
	return nil
}

func registerDarwinOptional(handle uintptr, name string, fn any) {
	if _, err := purego.Dlsym(handle, name); err != nil {
		return
	}
	purego.RegisterLibFunc(fn, handle, name)
}

func (c *cgInjector) Available() (bool, string) {
	if err := c.load(); err != nil {
		return false, err.Error()
	}
	return true, ""
}

func (c *cgInjector) RequestAccess() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.loadLocked(); err != nil {
		return false
	}
	if c.axRequest != nil {
		return c.axRequest()
	}
	return true
}

func (c *cgInjector) ensureAccessLocked() error {
	if err := c.loadLocked(); err != nil {
		return err
	}
	if c.axPreflight == nil {
		return nil
	}
	if c.axPreflight() {
		return nil
	}
	// Asking once lets macOS show the Accessibility prompt. The input still
	// fails for this call so the caller can report the permission problem.
	if c.axRequest != nil {
		c.axRequest()
	}
	return errors.New("macOS Accessibility permission is needed for keyboard and mouse control (System Settings > Privacy & Security > Accessibility)")
}

func (c *cgInjector) currentPointLocked() cgPoint {
	event := c.eventCreate(nil)
	if event == nil {
		return cgPoint{}
	}
	defer c.cfRelease(event)
	return c.eventLoc(event)
}

func (c *cgInjector) postLocked(event unsafe.Pointer) {
	if event == nil {
		return
	}
	c.eventPost(cgHIDEventTap, event)
	c.cfRelease(event)
}

func (c *cgInjector) MoveMouse(dx, dy int) error {
	if dx == 0 && dy == 0 {
		return nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.ensureAccessLocked(); err != nil {
		return err
	}
	point := c.currentPointLocked()
	point.X += float64(dx)
	point.Y += float64(dy)
	event := c.mouseEvent(nil, cgEventMouseMoved, point, cgMouseButtonLeft)
	c.postLocked(event)
	return nil
}

func (c *cgInjector) MouseButton(button string, down bool) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.ensureAccessLocked(); err != nil {
		return err
	}
	point := c.currentPointLocked()
	eventType := uint32(cgEventLeftMouseDown)
	cgButton := uint32(cgMouseButtonLeft)
	if button == "right" {
		eventType = cgEventRightMouseDown
		cgButton = cgMouseButtonRight
	}
	if !down {
		eventType++
	}
	event := c.mouseEvent(nil, eventType, point, cgButton)
	c.postLocked(event)
	return nil
}

func (c *cgInjector) Wheel(amount int, horizontal bool) error {
	if amount == 0 {
		return nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.ensureAccessLocked(); err != nil {
		return err
	}
	// CoreGraphics scroll units are lines; one line is one wheel notch of
	// 120 units. Keep the remainder so small smooth-scroll steps add up.
	rest := &c.wheelRestY
	if horizontal {
		rest = &c.wheelRestX
	}
	*rest += amount
	lines := *rest / 120
	*rest -= lines * 120
	if lines == 0 {
		return nil
	}
	var event unsafe.Pointer
	if horizontal {
		event = c.scrollEvent(nil, cgScrollUnitLine, 2, 0, int32(lines), 0)
	} else {
		event = c.scrollEvent(nil, cgScrollUnitLine, 1, int32(lines), 0, 0)
	}
	c.postLocked(event)
	return nil
}

func (c *cgInjector) modifierInfo(vk int) (uint16, uint64, bool) {
	switch vk {
	case 0x10, 0xa0, 0xa1:
		return 56, cgFlagMaskShift, true
	case 0x11, 0xa2, 0xa3:
		return 59, cgFlagMaskControl, true
	case 0x12, 0xa4, 0xa5:
		return 58, cgFlagMaskAlt, true
	case 0x5b, 0x5c:
		return 55, cgFlagMaskCommand, true
	}
	return 0, 0, false
}

func (c *cgInjector) keyCode(vk int) (uint16, bool) {
	if code, ok := macKeyCodes[vk]; ok {
		return code, true
	}
	return 0, false
}

func (c *cgInjector) postKeyLocked(code uint16, down bool, flags uint64) {
	event := c.keyEvent(nil, code, down)
	if event == nil {
		return
	}
	c.setFlags(event, flags)
	c.postLocked(event)
}

func (c *cgInjector) KeyPress(vk int, modifiers ...int) error {
	if vk <= 0 {
		return fmt.Errorf("unknown key code %d", vk)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.ensureAccessLocked(); err != nil {
		return err
	}
	code, ok := c.keyCode(vk)
	if !ok {
		return fmt.Errorf("key %d has no macOS key code", vk)
	}
	flags := uint64(0)
	type heldModifier struct {
		code  uint16
		flags uint64
	}
	var held []heldModifier
	for _, mod := range modifiers {
		if modCode, modFlag, isMod := c.modifierInfo(mod); isMod {
			flags |= modFlag
			held = append(held, heldModifier{code: modCode, flags: flags})
		}
	}
	for _, mod := range held {
		c.postKeyLocked(mod.code, true, mod.flags)
	}
	c.postKeyLocked(code, true, flags)
	c.postKeyLocked(code, false, flags)
	for i := len(held) - 1; i >= 0; i-- {
		c.postKeyLocked(held[i].code, false, held[i].flags)
	}
	return nil
}

func (c *cgInjector) TypeText(text string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.ensureAccessLocked(); err != nil {
		return err
	}
	for _, r := range text {
		units := utf16.Encode([]rune{r})
		if len(units) == 0 {
			continue
		}
		for _, down := range []bool{true, false} {
			event := c.keyEvent(nil, 0, down)
			if event == nil {
				continue
			}
			c.setFlags(event, 0)
			c.setUnicode(event, uintptr(len(units)), &units[0])
			c.postLocked(event)
		}
	}
	return nil
}
