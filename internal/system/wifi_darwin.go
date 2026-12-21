//go:build darwin

package system

import (
	"strings"
	"time"
)

// macOS Wi-Fi through networksetup. There is no scan list or disconnect
// command available to a normal app, so those two controls are hidden.

func darwinWifiRadio(device string) (on bool, supported bool) {
	if device == "" {
		return false, false
	}
	res := runCmd(4*time.Second, "networksetup", "-getairportpower", device)
	if !res.ok {
		return false, false
	}
	return strings.Contains(strings.ToLower(res.stdout), "on"), true
}

func WifiStatus() map[string]any {
	status := map[string]any{
		"available": false, "radioSupported": true, "radioOn": false,
		"connected": false, "ssid": "", "signal": nil, "band": "",
		"state": "unavailable", "interfaceName": "", "error": "",
	}
	device := darwinWifiDevice()
	if device == "" {
		status["radioSupported"] = false
		status["error"] = "No wireless adapter was found on this PC."
		return status
	}
	status["available"] = true
	status["interfaceName"] = device
	radioOn, supported := darwinWifiRadio(device)
	status["radioSupported"] = supported
	status["radioOn"] = radioOn
	if !radioOn {
		status["state"] = "disconnected"
		return status
	}
	res := runCmd(4*time.Second, "networksetup", "-getairportnetwork", device)
	if !res.ok {
		status["state"] = "disconnected"
		return status
	}
	text := strings.TrimSpace(res.stdout)
	if strings.HasPrefix(text, "Current Wi-Fi Network:") {
		ssid := strings.TrimSpace(strings.TrimPrefix(text, "Current Wi-Fi Network:"))
		status["connected"] = true
		status["ssid"] = ssid
		status["state"] = "connected"
	} else {
		status["state"] = "disconnected"
	}
	return status
}

func darwinPreferredNetworks(device string) []string {
	res := runCmd(4*time.Second, "networksetup", "-listpreferredwirelessnetworks", device)
	if !res.ok {
		return []string{}
	}
	return parsePreferredNetworks(res.stdout)
}

func ScanWifi() map[string]any {
	status := WifiStatus()
	return map[string]any{
		"ok": false, "wifi": status, "networks": []map[string]any{},
		"error": "Scanning for nearby Wi-Fi networks is not available on macOS; use the Wi-Fi menu in the menu bar.",
	}
}

func ConnectWifi(input map[string]any) map[string]any {
	device := darwinWifiDevice()
	if device == "" {
		return errorMap("No wireless adapter was found on this PC.")
	}
	ssid, _ := input["ssid"].(string)
	password, _ := input["password"].(string)
	ssid = strings.TrimSpace(ssid)
	if ssid == "" {
		return errorMap("Choose a network first.")
	}
	secured, _ := input["secured"].(bool)
	saved, _ := input["saved"].(bool)
	if !saved {
		for _, name := range darwinPreferredNetworks(device) {
			if name == ssid {
				saved = true
				break
			}
		}
	}
	if secured && !saved && password == "" {
		return map[string]any{"ok": false, "needsPassword": true, "error": "This network needs a password."}
	}
	args := []string{"-setairportnetwork", device, ssid}
	if password != "" {
		args = append(args, password)
	}
	res := runCmd(20*time.Second, "networksetup", args...)
	if !res.ok {
		return map[string]any{
			"ok": false, "error": errText(res, "macOS could not connect to that network."),
			"status": WifiStatus(),
		}
	}
	time.Sleep(1200 * time.Millisecond)
	return map[string]any{"ok": true, "status": WifiStatus()}
}

func DisconnectWifi() map[string]any {
	return map[string]any{
		"ok": false, "status": WifiStatus(),
		"error": "macOS does not let apps disconnect Wi-Fi without turning the radio off.",
	}
}

func ForgetWifi(profile string) map[string]any {
	device := darwinWifiDevice()
	if device == "" {
		return errorMap("No wireless adapter was found on this PC.")
	}
	profile = strings.TrimSpace(profile)
	if profile == "" {
		return errorMap("Choose a saved network first.")
	}
	res := runCmd(8*time.Second, "networksetup", "-removepreferredwirelessnetwork", device, profile)
	if !res.ok {
		return map[string]any{"ok": false, "error": errText(res, "macOS could not forget that network."), "status": WifiStatus()}
	}
	return map[string]any{"ok": true, "status": WifiStatus()}
}

func SetWifiRadio(on bool) map[string]any {
	device := darwinWifiDevice()
	if device == "" {
		return map[string]any{"ok": false, "error": "No wireless adapter was found on this PC.", "status": WifiStatus()}
	}
	target := "off"
	if on {
		target = "on"
	}
	res := runCmd(8*time.Second, "networksetup", "-setairportpower", device, target)
	if !res.ok {
		return map[string]any{"ok": false, "error": errText(res, "macOS rejected the radio change."), "status": WifiStatus()}
	}
	time.Sleep(800 * time.Millisecond)
	return map[string]any{"ok": true, "status": WifiStatus()}
}
