//go:build linux

package system

import (
	"strings"
	"time"
)

// Linux Wi-Fi through NetworkManager's nmcli.

func linuxWifiRadio() (on bool, supported bool) {
	res := runCmd(4*time.Second, "nmcli", "radio", "wifi")
	if !res.ok {
		return false, false
	}
	text := strings.ToLower(strings.TrimSpace(res.stdout))
	return strings.Contains(text, "enabled") || text == "yes", true
}

func WifiStatus() map[string]any {
	status := map[string]any{
		"available": false, "radioSupported": true, "radioOn": false,
		"connected": false, "ssid": "", "signal": nil, "band": "",
		"state": "unavailable", "interfaceName": "", "error": "",
	}
	radioOn, radioSupported := linuxWifiRadio()
	status["radioOn"] = radioOn
	status["radioSupported"] = radioSupported
	devices := runCmd(5*time.Second, "nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device")
	if !devices.ok {
		status["error"] = errText(devices, "NetworkManager could not be read.")
		return status
	}
	iface, state, _, ok := parseNmcliDevice(devices.stdout)
	if !ok {
		return status
	}
	status["available"] = true
	status["interfaceName"] = iface
	status["state"] = state
	connected := strings.HasPrefix(strings.ToLower(state), "connected")
	status["connected"] = connected
	if connected {
		list := runCmd(5*time.Second, "nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list", "--rescan", "no")
		for _, network := range parseNmcliWifiList(list.stdout) {
			if active, _ := network["connected"].(bool); active {
				status["ssid"] = network["ssid"]
				status["signal"] = network["signal"]
				break
			}
		}
	}
	return status
}

func ScanWifi() map[string]any {
	status := WifiStatus()
	if available, _ := status["available"].(bool); !available {
		return map[string]any{"ok": false, "wifi": status, "networks": []map[string]any{}, "error": "No wireless adapter was found on this PC."}
	}
	if on, _ := status["radioOn"].(bool); !on {
		return map[string]any{"ok": false, "wifi": status, "networks": []map[string]any{}, "error": "The Wi-Fi radio is off."}
	}
	list := runCmd(20*time.Second, "nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list", "--rescan", "yes")
	networks := parseNmcliWifiList(list.stdout)
	profiles := runCmd(5*time.Second, "nmcli", "-t", "-f", "NAME,TYPE", "connection", "show")
	saved := parseNmcliProfiles(profiles.stdout)
	currentSSID, _ := status["ssid"].(string)
	connected, _ := status["connected"].(bool)
	networks = mergeSavedNetworks(networks, saved, currentSSID, connected)
	if !list.ok {
		return map[string]any{
			"ok": false, "wifi": status, "networks": networks,
			"error": errText(list, "NetworkManager could not scan for networks."),
		}
	}
	return map[string]any{"ok": true, "wifi": status, "networks": networks}
}

func ConnectWifi(input map[string]any) map[string]any {
	ssid, _ := input["ssid"].(string)
	password, _ := input["password"].(string)
	profile, _ := input["profile"].(string)
	ssid = strings.TrimSpace(ssid)
	if ssid == "" {
		return errorMap("Choose a network first.")
	}
	secured, _ := input["secured"].(bool)
	saved, _ := input["saved"].(bool)
	if secured && !saved && password == "" {
		return map[string]any{"ok": false, "needsPassword": true, "error": "This network needs a password."}
	}
	if profile == "" {
		profile = ssid
	}
	var res cmdResult
	if saved && password == "" {
		res = runCmd(20*time.Second, "nmcli", "connection", "up", "id", profile)
	} else {
		args := []string{"device", "wifi", "connect", ssid}
		if password != "" {
			args = append(args, "password", password)
		}
		res = runCmd(25*time.Second, "nmcli", args...)
	}
	if !res.ok {
		return map[string]any{
			"ok": false, "error": errText(res, "NetworkManager could not connect to that network."),
			"status": WifiStatus(),
		}
	}
	time.Sleep(800 * time.Millisecond)
	return map[string]any{"ok": true, "status": WifiStatus()}
}

func DisconnectWifi() map[string]any {
	status := WifiStatus()
	iface, _ := status["interfaceName"].(string)
	if iface == "" {
		return map[string]any{"ok": false, "error": "No wireless adapter is connected.", "status": status}
	}
	res := runCmd(10*time.Second, "nmcli", "device", "disconnect", iface)
	if !res.ok {
		return map[string]any{"ok": false, "error": errText(res, "NetworkManager could not disconnect Wi-Fi."), "status": WifiStatus()}
	}
	time.Sleep(500 * time.Millisecond)
	return map[string]any{"ok": true, "status": WifiStatus()}
}

func ForgetWifi(profile string) map[string]any {
	profile = strings.TrimSpace(profile)
	if profile == "" {
		return errorMap("Choose a saved network first.")
	}
	res := runCmd(8*time.Second, "nmcli", "connection", "delete", "id", profile)
	if !res.ok {
		return map[string]any{"ok": false, "error": errText(res, "NetworkManager could not forget that network."), "status": WifiStatus()}
	}
	return map[string]any{"ok": true, "status": WifiStatus()}
}

func SetWifiRadio(on bool) map[string]any {
	target := "off"
	if on {
		target = "on"
	}
	res := runCmd(8*time.Second, "nmcli", "radio", "wifi", target)
	if !res.ok {
		return map[string]any{"ok": false, "error": errText(res, "NetworkManager rejected the radio change."), "status": WifiStatus()}
	}
	time.Sleep(600 * time.Millisecond)
	return map[string]any{"ok": true, "status": WifiStatus()}
}
