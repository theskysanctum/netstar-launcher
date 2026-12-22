//go:build windows

package platform

import (
	"errors"
	"strconv"
	"strings"
)

const (
	windowShowRestore = 9
	windowShowNormal  = 1
	windowWMClose     = 0x0010
)

var (
	procShowWindow     = user32DLL.NewProc("ShowWindow")
	procSetForeground  = user32DLL.NewProc("SetForegroundWindow")
	procIsIconicWindow = user32DLL.NewProc("IsIconic")
	procPostMessage    = user32DLL.NewProc("PostMessageW")
)

func windowHandleOf(handle string) uintptr {
	value, err := strconv.ParseUint(strings.TrimSpace(handle), 10, 64)
	if err != nil || value == 0 {
		return 0
	}
	return uintptr(value)
}

// FocusWindow brings a window to the front, restoring it when it is minimised.
func FocusWindow(handle string) bool {
	hwnd := windowHandleOf(handle)
	if hwnd == 0 {
		return false
	}
	if iconic, _, _ := procIsIconicWindow.Call(hwnd); iconic != 0 {
		_, _, _ = procShowWindow.Call(hwnd, windowShowRestore)
	} else {
		_, _, _ = procShowWindow.Call(hwnd, windowShowNormal)
	}
	result, _, _ := procSetForeground.Call(hwnd)
	return result != 0
}

// CloseWindow asks a window to close. When it is the foreground window the
// request is Alt+F4, the same key the game or emulator already answers; a
// window that is not in front gets WM_CLOSE so the keystroke cannot land on
// some other application.
func CloseWindow(handle string) error {
	hwnd := windowHandleOf(handle)
	if hwnd == 0 {
		return errors.New("unknown window")
	}
	if front, _, _ := procGetForegroundWindow.Call(); front == hwnd {
		if err := NewInjector().KeyPress(0x73, 0x12); err == nil {
			return nil
		}
	}
	result, _, _ := procPostMessage.Call(hwnd, windowWMClose, 0, 0)
	if result == 0 {
		return errors.New("the window did not take the close request")
	}
	return nil
}
