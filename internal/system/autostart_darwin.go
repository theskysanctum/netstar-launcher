//go:build darwin

package system

import (
	"encoding/xml"
	"os"
	"path/filepath"
	"strings"
)

// macOS startup is a LaunchAgent property list in ~/Library/LaunchAgents.

func launchAgentPath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Library", "LaunchAgents", "com.netstar.launcher.plist"), nil
}

func Autostart() map[string]any {
	path, err := launchAgentPath()
	if err != nil {
		return map[string]any{"supported": true, "enabled": false, "error": "The home folder could not be found."}
	}
	_, statErr := os.Stat(path)
	return map[string]any{"supported": true, "enabled": statErr == nil}
}

func SetAutostart(enabled bool) map[string]any {
	path, err := launchAgentPath()
	if err != nil {
		return errorMap("The home folder could not be found.")
	}
	if !enabled {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return errorMap("The startup entry could not be removed: " + err.Error())
		}
		state := Autostart()
		return map[string]any{"ok": true, "supported": state["supported"], "enabled": state["enabled"]}
	}
	exe, err := os.Executable()
	if err != nil || strings.TrimSpace(exe) == "" {
		return errorMap("The launcher's program file could not be found.")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return errorMap("The startup folder could not be created: " + err.Error())
	}
	var escaped strings.Builder
	xml.EscapeText(&escaped, []byte(exe))
	content := `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.netstar.launcher</string>
  <key>ProgramArguments</key>
  <array><string>` + escaped.String() + `</string></array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
`
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return errorMap("The startup entry could not be saved: " + err.Error())
	}
	state := Autostart()
	return map[string]any{"ok": true, "supported": state["supported"], "enabled": state["enabled"]}
}
