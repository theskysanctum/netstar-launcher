//go:build darwin

package system

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// macOS audio through osascript's volume settings. macOS exposes one system
// output and one system input to scripts, so the device lists have one row.

type darwinVolumeSettings struct {
	output int
	input  int
	muted  bool
}

var (
	darwinAudioMu     sync.Mutex
	darwinInputBefore = 75
)

func darwinReadVolume() (darwinVolumeSettings, error) {
	res := runCmd(5*time.Second, "osascript", "-e", "get volume settings")
	settings := darwinVolumeSettings{output: 50, input: 75}
	if !res.ok {
		return settings, fmt.Errorf("%s", errText(res, "Audio could not be read."))
	}
	text := res.stdout
	number := func(key string) int {
		re := regexp.MustCompile(key + `\s*:\s*(\d+)`)
		match := re.FindStringSubmatch(text)
		if match == nil {
			return 0
		}
		value, _ := strconv.Atoi(match[1])
		return value
	}
	settings.output = number("output volume")
	settings.input = number("input volume")
	muted := regexp.MustCompile(`output muted\s*:\s*(\w+)`).FindStringSubmatch(text)
	settings.muted = len(muted) > 1 && strings.EqualFold(muted[1], "true")
	return settings, nil
}

func darwinBool(value bool) string {
	if value {
		return "true"
	}
	return "false"
}

func darwinAudioStatus() map[string]any {
	settings, err := darwinReadVolume()
	if err != nil {
		return map[string]any{
			"ok": false, "error": "Audio could not be read.",
			"output": map[string]any{"devices": []map[string]any{}, "level": 0.0, "mute": false},
			"input":  map[string]any{"devices": []map[string]any{}, "level": 0.0, "mute": false},
		}
	}
	return map[string]any{
		"ok": true,
		"output": map[string]any{
			"devices": []map[string]any{{"id": "system-output", "name": "System Output", "default": true}},
			"level":   float64(settings.output) / 100, "mute": settings.muted,
		},
		"input": map[string]any{
			"devices": []map[string]any{{"id": "system-input", "name": "System Input", "default": true}},
			"level":   float64(settings.input) / 100,
			"mute":    settings.input == 0 && darwinInputBefore > 0,
		},
	}
}

func AudioStatus() map[string]any { return darwinAudioStatus() }

func AudioLevel(flow int) map[string]any {
	result := map[string]any{"ok": false, "level": 0.0, "mute": false}
	settings, err := darwinReadVolume()
	if err != nil {
		return result
	}
	result["ok"] = true
	if flow == 1 {
		result["level"] = float64(settings.input) / 100
		result["mute"] = settings.input == 0 && darwinInputBefore > 0
	} else {
		result["level"] = float64(settings.output) / 100
		result["mute"] = settings.muted
	}
	return result
}

func darwinAudioResult(flow int) map[string]any {
	if flow != 0 && flow != 1 {
		return errorMap("That audio direction is not known.")
	}
	status := AudioStatus()
	if ok, _ := status["ok"].(bool); !ok {
		return map[string]any{"ok": false, "error": status["error"]}
	}
	return map[string]any{"ok": true, "status": status}
}

func SetAudioDefault(flow int, id string) map[string]any {
	if flow != 0 && flow != 1 {
		return errorMap("That audio direction is not known.")
	}
	expected := "system-output"
	if flow == 1 {
		expected = "system-input"
	}
	if id != expected {
		return errorMap("Switching individual audio devices is not available on macOS; use the Sound settings or the menu bar.")
	}
	return darwinAudioResult(flow)
}

func SetAudioVolume(flow int, value float64) map[string]any {
	if flow != 0 && flow != 1 {
		return errorMap("That audio direction is not known.")
	}
	percent := int(math.Round(clampPercent(value * 100)))
	script := fmt.Sprintf("set volume output volume %d", percent)
	if flow == 1 {
		script = fmt.Sprintf("set volume input volume %d", percent)
	}
	res := runCmd(5*time.Second, "osascript", "-e", script)
	if !res.ok {
		return errorMap(errText(res, "macOS did not change that volume."))
	}
	if flow == 1 && percent > 0 {
		darwinAudioMu.Lock()
		darwinInputBefore = percent
		darwinAudioMu.Unlock()
	}
	return darwinAudioResult(flow)
}

func SetAudioMute(flow int, mute bool) map[string]any {
	if flow != 0 && flow != 1 {
		return errorMap("That audio direction is not known.")
	}
	if flow == 0 {
		res := runCmd(5*time.Second, "osascript", "-e", "set volume output muted "+darwinBool(mute))
		if !res.ok {
			return errorMap(errText(res, "macOS did not change the mute state."))
		}
		return darwinAudioResult(flow)
	}
	// macOS has no input mute flag, so mute is input volume 0 and the level is
	// remembered here for unmute.
	settings, err := darwinReadVolume()
	if err != nil {
		return errorMap("Audio could not be read.")
	}
	if mute {
		darwinAudioMu.Lock()
		if settings.input > 0 {
			darwinInputBefore = settings.input
		}
		darwinAudioMu.Unlock()
		res := runCmd(5*time.Second, "osascript", "-e", "set volume input volume 0")
		if !res.ok {
			return errorMap(errText(res, "macOS did not change the mute state."))
		}
		return darwinAudioResult(flow)
	}
	darwinAudioMu.Lock()
	level := darwinInputBefore
	if level <= 0 {
		level = 75
	}
	darwinAudioMu.Unlock()
	res := runCmd(5*time.Second, "osascript", "-e", "set volume input volume "+strconv.Itoa(level))
	if !res.ok {
		return errorMap(errText(res, "macOS did not change the mute state."))
	}
	return darwinAudioResult(flow)
}
