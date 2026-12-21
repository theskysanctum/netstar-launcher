// Package darwin is the thin macOS adapter. It reports what the macOS
// implementation provides; OS calls live here and are not made anywhere else.
package darwin

// Capabilities reports the macOS feature set. A virtual pad needs a
// DriverKit extension and stays false until one ships. Input injection uses
// CoreGraphics events and needs the user's Accessibility permission.
func Capabilities() map[string]bool {
	return map[string]bool{
		"tray":              true,
		"global-hotkey":     true,
		"single-instance":   true,
		"fullscreen":        true,
		"clipboard":         true,
		"file-dialog":       true,
		"foreground-window": true,
		"input-injection":   true,
		"virtual-pad":       false,
	}
}

// Reasons explains each unavailable macOS feature in plain words.
func Reasons() map[string]string {
	return map[string]string{
		"virtual-pad": "macOS has no virtual pad: a DriverKit extension would be needed, so it is not shipped.",
	}
}
