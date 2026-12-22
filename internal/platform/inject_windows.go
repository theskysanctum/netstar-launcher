//go:build windows

package platform

import (
	"errors"
	"fmt"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unicode/utf16"
	"unsafe"
)

const (
	inputMouse    = 0
	inputKeyboard = 1

	mouseMove      = 0x0001
	mouseLeftDown  = 0x0002
	mouseLeftUp    = 0x0004
	mouseRightDown = 0x0008
	mouseRightUp   = 0x0010
	mouseWheel     = 0x0800
	mouseHWheel    = 0x1000

	keyEventExtended = 0x0001
	keyEventKeyUp    = 0x0002
	keyEventUnicode  = 0x0004
)

// Extended keys must carry KEYEVENTF_EXTENDEDKEY or they arrive as their
// numpad twins. The list matches electron/sendinput.js.
var extendedKeys = map[int]bool{
	0x21: true, 0x22: true, 0x23: true, 0x24: true, 0x25: true, 0x26: true, 0x27: true, 0x28: true,
	0x2d: true, 0x2e: true, 0x5b: true, 0x5c: true, 0x5d: true,
	0xad: true, 0xae: true, 0xaf: true,
	0xb0: true, 0xb1: true, 0xb2: true, 0xb3: true,
}

type windowsMouseInput struct {
	Dx        int32
	Dy        int32
	MouseData uint32
	Flags     uint32
	Time      uint32
	ExtraInfo uintptr
}

type windowsKeyboardInput struct {
	Vk        uint16
	Scan      uint16
	Flags     uint32
	Time      uint32
	ExtraInfo uintptr
}

// windowsInput lays out Windows' INPUT (40 bytes on 64-bit): a 4-byte type,
// 4 bytes of alignment, then the 32-byte union. The explicit padding keeps the
// union at offset 8, as the C struct has it.
type windowsInput struct {
	Type uint32
	_    uint32
	U    [32]byte
}

var (
	user32DLL     = syscall.NewLazyDLL("user32.dll")
	procSendInput = user32DLL.NewProc("SendInput")
)

type windowsInjector struct{}

func newInjector() Injector { return &windowsInjector{} }

func (w *windowsInjector) Available() (bool, string) {
	if procSendInput.Find() != nil {
		return false, "Windows could not load the input API (user32.dll SendInput)."
	}
	return true, ""
}

func (w *windowsInjector) RequestAccess() bool { return true }

func sendWindowsInputs(inputs []windowsInput) error {
	if len(inputs) == 0 {
		return nil
	}
	proc := procSendInput
	if err := proc.Find(); err != nil {
		return fmt.Errorf("could not load user32.dll SendInput: %w", err)
	}
	result, _, callErr := proc.Call(
		uintptr(len(inputs)),
		uintptr(unsafe.Pointer(&inputs[0])),
		uintptr(unsafe.Sizeof(windowsInput{})),
	)
	runtime.KeepAlive(inputs)
	if result != uintptr(len(inputs)) {
		if callErr != nil && callErr != syscall.Errno(0) {
			return fmt.Errorf("SendInput failed: %w", callErr)
		}
		return errors.New("SendInput was blocked or rejected the input")
	}
	return nil
}

func mouseInput(flags uint32, dx, dy int32, data uint32) windowsInput {
	input := windowsInput{Type: inputMouse}
	mi := (*windowsMouseInput)(unsafe.Pointer(&input.U[0]))
	mi.Dx = dx
	mi.Dy = dy
	mi.MouseData = data
	mi.Flags = flags
	return input
}

func keyInput(vk, scan uint16, flags uint32) windowsInput {
	input := windowsInput{Type: inputKeyboard}
	ki := (*windowsKeyboardInput)(unsafe.Pointer(&input.U[0]))
	ki.Vk = vk
	ki.Scan = scan
	ki.Flags = flags
	if extendedKeys[int(vk)] {
		ki.Flags |= keyEventExtended
	}
	return input
}

func (w *windowsInjector) MoveMouse(dx, dy int) error {
	if dx == 0 && dy == 0 {
		return nil
	}
	return sendWindowsInputs([]windowsInput{mouseInput(mouseMove, int32(dx), int32(dy), 0)})
}

func (w *windowsInjector) MouseButton(button string, down bool) error {
	flags := uint32(mouseLeftDown)
	if !down {
		flags = mouseLeftUp
	}
	if button == "right" {
		flags = mouseRightDown
		if !down {
			flags = mouseRightUp
		}
	}
	return sendWindowsInputs([]windowsInput{mouseInput(flags, 0, 0, 0)})
}

func (w *windowsInjector) Wheel(amount int, horizontal bool) error {
	if amount == 0 {
		return nil
	}
	flags := uint32(mouseWheel)
	if horizontal {
		flags = mouseHWheel
	}
	return sendWindowsInputs([]windowsInput{mouseInput(flags, 0, 0, uint32(int32(amount)))})
}

func (w *windowsInjector) TypeText(text string) error {
	var inputs []windowsInput
	for _, r := range text {
		units := utf16.Encode([]rune{r})
		if len(units) == 1 {
			inputs = append(inputs,
				keyInput(0, units[0], keyEventUnicode),
				keyInput(0, units[0], keyEventUnicode|keyEventKeyUp),
			)
			continue
		}
		// A character outside the BMP arrives as a UTF-16 surrogate pair.
		for _, unit := range units {
			inputs = append(inputs, keyInput(0, unit, keyEventUnicode))
		}
		for i := len(units) - 1; i >= 0; i-- {
			inputs = append(inputs, keyInput(0, units[i], keyEventUnicode|keyEventKeyUp))
		}
	}
	if len(inputs) == 0 {
		return nil
	}
	return sendWindowsInputs(inputs)
}

func (w *windowsInjector) KeyPress(vk int, modifiers ...int) error {
	if vk <= 0 || vk > 0xffff {
		return fmt.Errorf("unknown key code %d", vk)
	}
	inputs := make([]windowsInput, 0, len(modifiers)*2+2)
	for _, mod := range modifiers {
		if mod <= 0 || mod > 0xffff {
			continue
		}
		inputs = append(inputs, keyInput(uint16(mod), 0, 0))
	}
	inputs = append(inputs, keyInput(uint16(vk), 0, 0), keyInput(uint16(vk), 0, keyEventKeyUp))
	for i := len(modifiers) - 1; i >= 0; i-- {
		if modifiers[i] <= 0 || modifiers[i] > 0xffff {
			continue
		}
		inputs = append(inputs, keyInput(uint16(modifiers[i]), 0, keyEventKeyUp))
	}
	return sendWindowsInputs(inputs)
}

func resolveShortcut(target string) string {
	file := strings.TrimSpace(target)
	if !strings.EqualFold(filepath.Ext(file), ".lnk") {
		return ""
	}
	script := `(New-Object -ComObject WScript.Shell).CreateShortcut('` + strings.ReplaceAll(file, "'", "''") + `').TargetPath`
	output, err := runWithTimeout(5, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script)
	if err != nil {
		return ""
	}
	resolved := strings.TrimSpace(output)
	if !strings.EqualFold(filepath.Ext(resolved), ".exe") {
		return ""
	}
	return resolved
}
