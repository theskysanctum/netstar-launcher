//go:build linux

package system

import (
	"strings"
	"time"
)

// Linux Bluetooth through BlueZ's bluetoothctl.

func linuxBluetoothShow() (powered, present bool) {
	_, powered, present = parseBluetoothctlShow(runCmd(5*time.Second, "bluetoothctl", "show").stdout)
	return powered, present
}

func linuxBluetoothDevices() []map[string]any {
	all := parseBluetoothctlDevices(runCmd(6*time.Second, "bluetoothctl", "devices").stdout)
	paired := parseBluetoothctlDevices(runCmd(6*time.Second, "bluetoothctl", "devices", "Paired").stdout)
	connected := parseBluetoothctlDevices(runCmd(6*time.Second, "bluetoothctl", "devices", "Connected").stdout)
	pairedSet := map[string]bool{}
	for _, device := range paired {
		pairedSet[device["id"].(string)] = true
	}
	connectedSet := map[string]bool{}
	for _, device := range connected {
		connectedSet[device["id"].(string)] = true
	}
	out := make([]map[string]any, 0, len(all))
	for _, device := range all {
		id := device["id"].(string)
		device["remembered"] = pairedSet[id]
		device["connected"] = connectedSet[id]
		out = append(out, device)
	}
	for id := range pairedSet {
		found := false
		for _, device := range out {
			if device["id"].(string) == id {
				found = true
				break
			}
		}
		if !found {
			out = append(out, map[string]any{
				"id": id, "name": id, "connected": connectedSet[id], "remembered": true,
			})
		}
	}
	return out
}

func BluetoothStatus() map[string]any {
	on, present := linuxBluetoothShow()
	if !present {
		return map[string]any{
			"available": false, "on": false, "state": 0,
			"devices": []map[string]any{}, "error": "No Bluetooth controller was found.",
		}
	}
	return map[string]any{
		"available": true, "on": on, "state": 0,
		"devices": linuxBluetoothDevices(), "error": "",
	}
}

func DiscoverBluetooth() map[string]any {
	status := BluetoothStatus()
	if available, _ := status["available"].(bool); !available {
		return map[string]any{"ok": false, "status": status, "devices": []map[string]any{}, "error": "No Bluetooth controller was found."}
	}
	if on, _ := status["on"].(bool); !on {
		return map[string]any{"ok": false, "status": status, "devices": status["devices"], "error": "Turn Bluetooth on to find devices."}
	}
	res := runCmd(12*time.Second, "bluetoothctl", "--timeout", "5", "scan", "on")
	devices := linuxBluetoothDevices()
	result := map[string]any{"ok": true, "status": status, "devices": devices}
	if !res.ok && len(devices) == 0 {
		result["ok"] = false
		result["error"] = errText(res, "Bluetooth could not search for nearby devices.")
	}
	return result
}

func PairBluetooth(id string) map[string]any {
	clean := strings.ToUpper(strings.TrimSpace(id))
	if !macAddress(clean) {
		return errorMap("That is not a Bluetooth device address.")
	}
	script := "agent NoInputNoOutput\npair " + clean + "\ntrust " + clean + "\nquit\n"
	res := runCmdInput(25*time.Second, script, "bluetoothctl")
	output := strings.ToLower(res.stdout + "\n" + res.stderr)
	if !res.ok || !(strings.Contains(output, "pairing successful") || strings.Contains(output, "alreadyexists") || strings.Contains(output, "already paired")) {
		return map[string]any{
			"ok": false, "error": errText(res, "BlueZ could not pair that device."),
			"status": BluetoothStatus(),
		}
	}
	return map[string]any{"ok": true, "status": BluetoothStatus()}
}

func UnpairBluetooth(id string) map[string]any {
	clean := strings.ToUpper(strings.TrimSpace(id))
	if !macAddress(clean) {
		return errorMap("That is not a Bluetooth device address.")
	}
	res := runCmd(8*time.Second, "bluetoothctl", "remove", clean)
	if !res.ok {
		return map[string]any{"ok": false, "error": errText(res, "BlueZ could not remove that device."), "status": BluetoothStatus()}
	}
	return map[string]any{"ok": true, "status": BluetoothStatus()}
}

func SetBluetoothRadio(on bool) map[string]any {
	target := "off"
	if on {
		target = "on"
	}
	res := runCmd(8*time.Second, "bluetoothctl", "power", target)
	if !res.ok {
		return map[string]any{"ok": false, "error": errText(res, "BlueZ rejected the radio change."), "status": BluetoothStatus()}
	}
	time.Sleep(300 * time.Millisecond)
	return map[string]any{"ok": true, "status": BluetoothStatus()}
}
