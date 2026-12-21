//go:build windows

package system

import (
	"fmt"
	"os"
	"strings"

	"golang.org/x/sys/windows/registry"
)

const (
	runKeyPath = `Software\Microsoft\Windows\CurrentVersion\Run`
	runValue   = "NetStar Launcher"
)

func executablePath() string {
	path, err := os.Executable()
	if err != nil {
		return ""
	}
	return path
}

func Autostart() map[string]any {
	key, err := registry.OpenKey(registry.CURRENT_USER, runKeyPath, registry.QUERY_VALUE)
	if err != nil {
		return map[string]any{"supported": true, "enabled": false}
	}
	defer key.Close()
	value, _, err := key.GetStringValue(runValue)
	if err != nil {
		return map[string]any{"supported": true, "enabled": false}
	}
	enabled := strings.TrimSpace(value) != ""
	return map[string]any{"supported": true, "enabled": enabled}
}

func SetAutostart(enabled bool) map[string]any {
	key, _, err := registry.CreateKey(registry.CURRENT_USER, runKeyPath, registry.SET_VALUE)
	if err != nil {
		return errorMap("Windows would not change the startup entry: " + err.Error())
	}
	defer key.Close()
	if enabled {
		exe := executablePath()
		if exe == "" {
			return errorMap("The launcher's program file could not be found.")
		}
		if err := key.SetStringValue(runValue, fmt.Sprintf(`"%s"`, exe)); err != nil {
			return errorMap("Windows would not change the startup entry: " + err.Error())
		}
	} else {
		if err := key.DeleteValue(runValue); err != nil && err != registry.ErrNotExist {
			return errorMap("Windows would not change the startup entry: " + err.Error())
		}
	}
	state := Autostart()
	return map[string]any{"ok": true, "supported": state["supported"], "enabled": state["enabled"]}
}
