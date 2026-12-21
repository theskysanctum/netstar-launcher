// Package linux is the thin Linux adapter. It reports what the Linux
// implementation provides; OS calls live here and are not made anywhere else.
package linux

import (
	"os"
	"strings"
)

func x11Session() bool {
	if strings.TrimSpace(os.Getenv("DISPLAY")) == "" {
		return false
	}
	if strings.EqualFold(os.Getenv("XDG_SESSION_TYPE"), "wayland") {
		return false
	}
	return strings.TrimSpace(os.Getenv("WAYLAND_DISPLAY")) == ""
}

// Capabilities reports the Linux feature set. X11 sessions get foreground
// window watching and XTest input injection; Wayland sessions do not, because
// a normal Wayland client cannot read another app's focus or inject input.
// The virtual pad has no Linux adapter yet.
func Capabilities() map[string]bool {
	x11 := x11Session()
	return map[string]bool{
		"tray":              true,
		"global-hotkey":     true,
		"single-instance":   true,
		"fullscreen":        true,
		"clipboard":         true,
		"file-dialog":       true,
		"foreground-window": x11,
		"input-injection":   x11,
		"virtual-pad":       false,
	}
}

// Reasons explains each unavailable Linux feature in plain words.
func Reasons() map[string]string {
	reasons := map[string]string{
		"virtual-pad": "Linux has no virtual pad adapter yet; games use the real controller directly.",
	}
	if !x11Session() {
		message := "Input injection and the foreground window watch need an X11 session; this is a Wayland session."
		if strings.TrimSpace(os.Getenv("DISPLAY")) == "" {
			message = "Input injection and the foreground window watch need an X11 display (DISPLAY is not set)."
		}
		reasons["foreground-window"] = message
		reasons["input-injection"] = message
	}
	return reasons
}
