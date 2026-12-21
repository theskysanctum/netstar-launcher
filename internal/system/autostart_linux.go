//go:build linux

package system

import (
	"os"
	"path/filepath"
	"strings"
)

// Linux startup is an XDG autostart desktop entry in ~/.config/autostart.

func autostartFile() (string, error) {
	config, err := os.UserConfigDir()
	if err != nil {
		home, homeErr := os.UserHomeDir()
		if homeErr != nil {
			return "", err
		}
		config = filepath.Join(home, ".config")
	}
	return filepath.Join(config, "autostart", "netstar-launcher.desktop"), nil
}

func Autostart() map[string]any {
	path, err := autostartFile()
	if err != nil {
		return map[string]any{"supported": true, "enabled": false, "error": "The startup folder could not be found."}
	}
	_, statErr := os.Stat(path)
	return map[string]any{"supported": true, "enabled": statErr == nil}
}

func SetAutostart(enabled bool) map[string]any {
	path, err := autostartFile()
	if err != nil {
		return errorMap("The startup folder could not be found.")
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
	content := "[Desktop Entry]\nType=Application\nName=NetStar Launcher\nComment=Start NetStar Launcher with the desktop\nExec=\"" + strings.ReplaceAll(exe, `"`, `\"`) + "\"\nX-GNOME-Autostart-enabled=true\n"
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return errorMap("The startup entry could not be saved: " + err.Error())
	}
	state := Autostart()
	return map[string]any{"ok": true, "supported": state["supported"], "enabled": state["enabled"]}
}
