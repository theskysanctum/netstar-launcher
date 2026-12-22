//go:build !windows

package platform

import "errors"

// FocusWindow brings a window to the front where the OS window APIs are
// available. Only Windows implements the window hand-off today.
func FocusWindow(handle string) bool { return false }

// CloseWindow asks a window to close where the OS window APIs are available.
func CloseWindow(handle string) error {
	return errors.New("window control is only available on Windows")
}
