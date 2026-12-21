//go:build linux

package system

import (
	"fmt"
	"strings"
	"time"
)

// Linux audio through pactl (PipeWire-Pulse or PulseAudio). The device id is
// the PulseAudio name, which pactl accepts for every command.

func linuxAudioSide(flow int) map[string]any {
	side := map[string]any{"devices": []map[string]any{}, "level": 0.0, "mute": false}
	command := "sinks"
	if flow == 1 {
		command = "sources"
	}
	list := runCmd(5*time.Second, "pactl", "list", command)
	info := runCmd(5*time.Second, "pactl", "info")
	defaultSink, defaultSource := parsePactlInfo(info.stdout)
	defaultName := defaultSink
	if flow == 1 {
		defaultName = defaultSource
	}
	parsed := parsePactlList(list.stdout, flow == 1)
	devices := make([]map[string]any, 0, len(parsed))
	foundDefault := false
	for _, device := range parsed {
		name := device.Name
		if name == "" {
			name = device.ID
		}
		isDefault := device.ID == defaultName
		if isDefault {
			foundDefault = true
			side["level"] = device.Level
			side["mute"] = device.Mute
		}
		devices = append(devices, map[string]any{
			"id": device.ID, "name": name, "default": isDefault,
		})
	}
	if !foundDefault && len(devices) > 0 {
		devices[0]["default"] = true
		if len(parsed) > 0 {
			side["level"] = parsed[0].Level
			side["mute"] = parsed[0].Mute
		}
	}
	side["devices"] = devices
	return side
}

func AudioStatus() map[string]any {
	if !hasTool("pactl") {
		return map[string]any{
			"ok": false, "error": "pactl is not installed.",
			"output": map[string]any{"devices": []map[string]any{}, "level": 0.0, "mute": false},
			"input":  map[string]any{"devices": []map[string]any{}, "level": 0.0, "mute": false},
		}
	}
	info := runCmd(5*time.Second, "pactl", "info")
	if !info.ok {
		return map[string]any{
			"ok": false, "error": errText(info, "Audio could not be read."),
			"output": map[string]any{"devices": []map[string]any{}, "level": 0.0, "mute": false},
			"input":  map[string]any{"devices": []map[string]any{}, "level": 0.0, "mute": false},
		}
	}
	return map[string]any{"ok": true, "output": linuxAudioSide(0), "input": linuxAudioSide(1)}
}

func AudioLevel(flow int) map[string]any {
	result := map[string]any{"ok": false, "level": 0.0, "mute": false}
	command := "get-sink-volume"
	muteCommand := "get-sink-mute"
	if flow == 1 {
		command = "get-source-volume"
		muteCommand = "get-source-mute"
	}
	defaultID := "@DEFAULT_SINK@"
	infoCommand := "get-default-sink"
	if flow == 1 {
		defaultID = "@DEFAULT_SOURCE@"
		infoCommand = "get-default-source"
	}
	if out := runCmd(4*time.Second, "pactl", infoCommand); out.ok && strings.TrimSpace(out.stdout) != "" {
		defaultID = strings.TrimSpace(out.stdout)
	}
	if res := runCmd(4*time.Second, "pactl", command, defaultID); res.ok {
		if pct, ok := firstPactlPercent(res.stdout); ok {
			result["level"] = float64(pct) / 100
			result["ok"] = true
		}
	}
	if res := runCmd(4*time.Second, "pactl", muteCommand, defaultID); res.ok {
		result["mute"] = strings.Contains(strings.ToLower(res.stdout), "yes")
	}
	return result
}

func audioSourceArg(flow int) (string, bool) {
	switch flow {
	case 0:
		return "set-sink", true
	case 1:
		return "set-source", true
	default:
		return "", false
	}
}

func audioResult(flow int) map[string]any {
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
	if strings.TrimSpace(id) == "" {
		return errorMap("Choose an audio device first.")
	}
	command := "set-default-sink"
	if flow == 1 {
		command = "set-default-source"
	}
	res := runCmd(5*time.Second, "pactl", command, id)
	if !res.ok {
		return errorMap(errText(res, "The default audio device could not be changed."))
	}
	return audioResult(flow)
}

func SetAudioVolume(flow int, value float64) map[string]any {
	prefix, ok := audioSourceArg(flow)
	if !ok {
		return errorMap("That audio direction is not known.")
	}
	percent := int(clampPercent(value*100) + 0.5)
	res := runCmd(5*time.Second, "pactl", prefix+"-volume", "@DEFAULT_SINK@", fmt.Sprintf("%d%%", percent))
	if flow == 1 {
		res = runCmd(5*time.Second, "pactl", prefix+"-volume", "@DEFAULT_SOURCE@", fmt.Sprintf("%d%%", percent))
	}
	if !res.ok {
		return errorMap(errText(res, "The volume could not be changed."))
	}
	return audioResult(flow)
}

func SetAudioMute(flow int, mute bool) map[string]any {
	prefix, ok := audioSourceArg(flow)
	if !ok {
		return errorMap("That audio direction is not known.")
	}
	target := "@DEFAULT_SINK@"
	if flow == 1 {
		target = "@DEFAULT_SOURCE@"
	}
	value := "0"
	if mute {
		value = "1"
	}
	res := runCmd(5*time.Second, "pactl", prefix+"-mute", target, value)
	if !res.ok {
		return errorMap(errText(res, "The mute state could not be changed."))
	}
	return audioResult(flow)
}
