//go:build linux

package system

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Linux displays through xrandr. Display selection for the launcher itself
// uses the Wails screen list, so only monitor modes and the primary display
// depend on xrandr.

func linuxXrandr() ([]map[string]any, map[string][]map[string]any, bool) {
	res := runCmd(5*time.Second, "xrandr", "--query")
	if !res.ok {
		return []map[string]any{}, map[string][]map[string]any{}, false
	}
	monitors, modes := parseXrandr(res.stdout)
	return monitors, modes, true
}

func DisplayStatus() []map[string]any {
	monitors, _, _ := linuxXrandr()
	return monitors
}

func DisplayModes(deviceName string) []map[string]any {
	_, modes, ok := linuxXrandr()
	if !ok {
		return []map[string]any{}
	}
	if list, found := modes[deviceName]; found {
		return list
	}
	return []map[string]any{}
}

func SetDisplayMode(deviceName string, width, height, refresh int) map[string]any {
	if strings.TrimSpace(deviceName) == "" || width <= 0 || height <= 0 {
		return errorMap("Choose a resolution first.")
	}
	modes := DisplayModes(deviceName)
	supported := false
	for _, mode := range modes {
		if mode["width"] == width && mode["height"] == height && (refresh == 0 || mode["refresh"] == refresh) {
			supported = true
			if refresh == 0 {
				refresh = mode["refresh"].(int)
			}
			break
		}
	}
	if !supported {
		return errorMap("That resolution is not supported by this display.")
	}
	res := runCmd(8*time.Second, "xrandr", "--output", deviceName, "--mode", fmt.Sprintf("%dx%d", width, height), "--rate", strconv.Itoa(refresh))
	if !res.ok {
		return errorMap(errText(res, "The display rejected that mode."))
	}
	return map[string]any{"ok": true, "monitors": DisplayStatus()}
}

func SetPrimaryDisplay(deviceName string) map[string]any {
	if strings.TrimSpace(deviceName) == "" {
		return errorMap("Choose a display first.")
	}
	res := runCmd(8*time.Second, "xrandr", "--output", deviceName, "--primary")
	if !res.ok {
		return errorMap(errText(res, "The display server rejected the primary display change."))
	}
	return map[string]any{"ok": true, "monitors": DisplayStatus()}
}

func DisplayBrightness() map[string]any {
	if hasTool("brightnessctl") {
		res := runCmd(4*time.Second, "brightnessctl", "-m")
		if res.ok {
			fields := strings.Split(strings.TrimSpace(res.stdout), ",")
			if len(fields) >= 4 {
				percent, err := strconv.Atoi(strings.TrimSuffix(strings.TrimSpace(fields[3]), "%"))
				if err == nil && percent >= 0 && percent <= 100 {
					return map[string]any{"supported": true, "percent": percent, "source": "brightnessctl"}
				}
			}
		}
	}
	dir := firstBacklightDir()
	if dir == "" {
		return map[string]any{
			"supported": false, "percent": nil, "source": "",
			"error": "This display does not expose a brightness control.",
		}
	}
	current, err1 := readIntFile(filepath.Join(dir, "brightness"))
	maximum, err2 := readIntFile(filepath.Join(dir, "max_brightness"))
	if err1 != nil || err2 != nil || maximum <= 0 {
		return map[string]any{
			"supported": false, "percent": nil, "source": "",
			"error": "This display does not expose a brightness control.",
		}
	}
	percent := int(float64(current)*100/float64(maximum) + 0.5)
	percent = int(clampPercent(float64(percent)))
	return map[string]any{"supported": true, "percent": percent, "source": "backlight"}
}

func SetDisplayBrightness(value float64) map[string]any {
	percent := int(clampPercent(value) + 0.5)
	if hasTool("brightnessctl") {
		res := runCmd(5*time.Second, "brightnessctl", "set", fmt.Sprintf("%d%%", percent))
		if !res.ok {
			return errorMap(errText(res, "The display brightness could not be changed."))
		}
		current := DisplayBrightness()
		if supported, _ := current["supported"].(bool); !supported {
			return errorMap("The display brightness could not be read back.")
		}
		return map[string]any{"ok": true, "brightness": current}
	}
	dir := firstBacklightDir()
	if dir == "" {
		return errorMap("This display does not expose a brightness control.")
	}
	maximum, err := readIntFile(filepath.Join(dir, "max_brightness"))
	if err != nil || maximum <= 0 {
		return errorMap("This display does not expose a brightness control.")
	}
	target := int(float64(maximum)*clampPercent(float64(percent))/100 + 0.5)
	if target < 1 {
		target = 1
	}
	if target > maximum {
		target = maximum
	}
	path := filepath.Join(dir, "brightness")
	if err := os.WriteFile(path, []byte(strconv.Itoa(target)), 0o644); err != nil {
		return errorMap("The backlight brightness could not be changed. This account may not have permission to write " + path + ".")
	}
	current := DisplayBrightness()
	return map[string]any{"ok": true, "brightness": current}
}

func readIntFile(path string) (int, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return 0, err
	}
	return strconv.Atoi(strings.TrimSpace(string(data)))
}
