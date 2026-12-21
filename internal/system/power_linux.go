//go:build linux

package system

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Linux power: /sys/class/power_supply for the battery,
// power-profiles-daemon for the power profile, and systemd/logind for the
// power actions.

func readTrim(path string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

func linuxBattery() map[string]any {
	battery := map[string]any{
		"present": false, "percent": nil, "charging": false,
		"ac": true, "unknown": false, "minutes": nil,
	}
	acOnline := false
	hasAC := false
	matches, _ := filepath.Glob("/sys/class/power_supply/*")
	for _, dir := range matches {
		kind := readTrim(filepath.Join(dir, "type"))
		switch kind {
		case "Mains", "USB", "USB_C", "Wireless":
			hasAC = true
			if online := readTrim(filepath.Join(dir, "online")); online == "1" {
				acOnline = true
			}
		case "Battery":
			capacity, err := strconv.Atoi(readTrim(filepath.Join(dir, "capacity")))
			if err != nil {
				if energy, eErr := strconv.ParseFloat(readTrim(filepath.Join(dir, "energy_now")), 64); eErr == nil {
					if full, fErr := strconv.ParseFloat(readTrim(filepath.Join(dir, "energy_full")), 64); fErr == nil && full > 0 {
						capacity = int(energy*100/full + 0.5)
						err = nil
					}
				}
			}
			if err != nil {
				continue
			}
			status := readTrim(filepath.Join(dir, "status"))
			battery["present"] = true
			battery["percent"] = capacity
			battery["charging"] = status == "Charging"
			minutes := linuxBatteryMinutes(dir)
			if minutes > 0 {
				battery["minutes"] = minutes
			}
		}
	}
	if hasAC {
		battery["ac"] = acOnline
	} else if !battery["present"].(bool) {
		battery["ac"] = true
	}
	if battery["present"].(bool) && !hasAC {
		battery["ac"] = battery["charging"].(bool)
	}
	return battery
}

func linuxBatteryMinutes(dir string) int {
	now, err1 := strconv.ParseFloat(readTrim(filepath.Join(dir, "energy_now")), 64)
	rate, err2 := strconv.ParseFloat(readTrim(filepath.Join(dir, "power_now")), 64)
	if err1 != nil || err2 != nil || rate <= 0 {
		now, err1 = strconv.ParseFloat(readTrim(filepath.Join(dir, "charge_now")), 64)
		rate, err2 = strconv.ParseFloat(readTrim(filepath.Join(dir, "current_now")), 64)
	}
	if err1 != nil || err2 != nil || rate <= 0 {
		return 0
	}
	return int(now/rate*60 + 0.5)
}

func linuxPowerProfiles() ([]map[string]any, string) {
	found := []map[string]any{}
	active := strings.TrimSpace(runCmd(4*time.Second, "powerprofilesctl", "get").stdout)
	for _, name := range []string{"power-saver", "balanced", "performance"} {
		found = append(found, map[string]any{"id": name, "name": powerProfileName(name)})
	}
	return found, active
}

func powerProfileName(id string) string {
	switch id {
	case "power-saver":
		return "Power saver"
	case "balanced":
		return "Balanced"
	case "performance":
		return "Performance"
	default:
		return id
	}
}

func PowerStatus() map[string]any {
	result := map[string]any{
		"ok": true, "battery": linuxBattery(),
		"plans": []map[string]any{}, "active": "", "error": "",
	}
	if hasTool("powerprofilesctl") {
		plans, active := linuxPowerProfiles()
		result["plans"] = plans
		result["active"] = active
	}
	return result
}

func SetPowerPlan(id string) map[string]any {
	clean := strings.TrimSpace(id)
	if clean != "power-saver" && clean != "balanced" && clean != "performance" {
		return errorMap("Choose a power plan first.")
	}
	res := runCmd(8*time.Second, "powerprofilesctl", "set", clean)
	if !res.ok {
		return errorMap(errText(res, "The power profile could not be changed."))
	}
	return map[string]any{"ok": true, "status": PowerStatus()}
}

func Battery() map[string]any {
	return linuxBattery()
}

func Action(id string) map[string]any {
	switch id {
	case "lock":
		if !hasTool("loginctl") {
			return errorMap("Locking the session needs loginctl.")
		}
		if res := runCmd(6*time.Second, "loginctl", "lock-session"); !res.ok {
			return errorMap(errText(res, "The session could not be locked."))
		}
		return map[string]any{"ok": true}
	case "sleep":
		if res := runCmd(8*time.Second, "systemctl", "suspend"); !res.ok {
			return errorMap(errText(res, "The PC could not sleep."))
		}
		return map[string]any{"ok": true}
	case "signout":
		session := strings.TrimSpace(os.Getenv("XDG_SESSION_ID"))
		if session != "" && hasTool("loginctl") {
			if res := runCmd(8*time.Second, "loginctl", "terminate-session", session); !res.ok {
				return errorMap(errText(res, "The session could not sign out."))
			}
			return map[string]any{"ok": true}
		}
		if hasTool("gnome-session-quit") {
			if res := runCmd(8*time.Second, "gnome-session-quit", "--logout", "--no-prompt"); !res.ok {
				return errorMap(errText(res, "The session could not sign out."))
			}
			return map[string]any{"ok": true}
		}
		if user := strings.TrimSpace(os.Getenv("USER")); user != "" && hasTool("loginctl") {
			if res := runCmd(8*time.Second, "loginctl", "terminate-user", user); !res.ok {
				return errorMap(errText(res, "The session could not sign out."))
			}
			return map[string]any{"ok": true}
		}
		return errorMap("Signing out needs systemd (loginctl) or gnome-session-quit.")
	case "restart":
		if res := runCmd(8*time.Second, "systemctl", "reboot"); !res.ok {
			return errorMap(errText(res, "The PC could not restart."))
		}
		return map[string]any{"ok": true}
	case "shutdown":
		if res := runCmd(8*time.Second, "systemctl", "poweroff"); !res.ok {
			return errorMap(errText(res, "The PC could not shut down."))
		}
		return map[string]any{"ok": true}
	default:
		return errorMap("Unknown action: " + id)
	}
}
