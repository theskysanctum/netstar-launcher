//go:build darwin

package system

import "time"

// macOS power: pmset for the battery and the system scripts for sleep, lock
// and session actions. macOS has no user-selectable power plans here.

func Battery() map[string]any {
	return darwinPMSetBattery()
}

func PowerStatus() map[string]any {
	return map[string]any{
		"ok": true, "battery": Battery(),
		"plans": []map[string]any{}, "active": "", "error": "",
	}
}

func SetPowerPlan(id string) map[string]any {
	return errorMap("macOS manages power plans automatically in System Settings › Battery.")
}

func darwinSystemEvents(script string) map[string]any {
	if !hasTool("osascript") {
		return errorMap("Power actions need osascript, which was not found.")
	}
	res := runCmd(10*time.Second, "osascript", "-e", script)
	if !res.ok {
		return errorMap(errText(res, "macOS did not run that power action."))
	}
	return map[string]any{"ok": true}
}

func Action(id string) map[string]any {
	switch id {
	case "lock":
		return darwinSystemEvents(`tell application "System Events" to key code 12 using {control down, command down}`)
	case "sleep":
		if !hasTool("pmset") {
			return errorMap("Sleeping needs pmset, which was not found.")
		}
		res := runCmd(8*time.Second, "pmset", "sleepnow")
		if !res.ok {
			return errorMap(errText(res, "The Mac could not sleep."))
		}
		return map[string]any{"ok": true}
	case "signout":
		return darwinSystemEvents(`tell application "System Events" to log out`)
	case "restart":
		return darwinSystemEvents(`tell application "System Events" to restart`)
	case "shutdown":
		return darwinSystemEvents(`tell application "System Events" to shut down`)
	default:
		return errorMap("Unknown action: " + id)
	}
}
