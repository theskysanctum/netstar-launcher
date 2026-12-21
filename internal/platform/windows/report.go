// Package windows is the thin Windows adapter. It reports what the Windows
// implementation provides; OS calls live here and are not made anywhere else.
package windows

// Capabilities reports the Windows feature set.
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
		"virtual-pad":       true,
	}
}

// Reasons explains the capabilities that need extra runtime pieces.
func Reasons() map[string]string {
	return map[string]string{}
}
