//go:build darwin

package system

import "time"

// Capabilities reports which macOS system controls this build provides.
// Bluetooth, monitor primary changes, brightness and power plans are not
// provided by macOS without extra tools or private APIs, so they stay hidden.
func Capabilities() (map[string]bool, map[string]string) {
	caps := map[string]bool{
		CapAutostart:         true,
		CapWifi:              false,
		CapWifiScan:          false,
		CapWifiDisconnect:    false,
		CapBluetooth:         false,
		CapAudio:             hasTool("osascript"),
		CapDisplays:          true,
		CapDisplayModes:      true,
		CapDisplayBrightness: false,
		CapDisplayPrimary:    false,
		CapPowerPlans:        false,
		CapBattery:           true,
		CapPowerActions:      hasTool("osascript") || hasTool("pmset"),
		CapSystemStats:       true,
	}
	reasons := map[string]string{
		CapBluetooth:         "Bluetooth pairing and radio control are not available in this macOS build.",
		CapDisplayBrightness: "Display brightness needs a macOS brightness tool, which this build does not ship; use the keyboard or Control Center.",
		CapDisplayPrimary:    "macOS does not let apps change the primary display; use System Settings › Displays.",
		CapPowerPlans:        "macOS manages power plans automatically in System Settings › Battery.",
	}
	if !caps[CapAudio] {
		reasons[CapAudio] = "Audio control needs osascript, which was not found."
	}
	if !caps[CapPowerActions] {
		reasons[CapPowerActions] = "Power actions need osascript or pmset, which were not found."
	}

	if device := darwinWifiDevice(); device != "" {
		caps[CapWifi] = true
	} else {
		reasons[CapWifi] = "No Wi-Fi hardware was found."
	}
	reasons[CapWifiScan] = "macOS does not give apps a Wi-Fi scan list; use the Wi-Fi menu in the menu bar to join a new network."
	reasons[CapWifiDisconnect] = "macOS does not let apps disconnect Wi-Fi without turning the radio off."
	if caps[CapWifi] && hasTool("networksetup") {
		// Wi-Fi is usable; scan and disconnect remain hidden with their reasons.
	} else if caps[CapWifi] {
		caps[CapWifi] = false
		reasons[CapWifi] = "Wi-Fi control needs networksetup, which was not found."
	}
	return caps, reasons
}

func darwinWifiDevice() string {
	if !hasTool("networksetup") {
		return ""
	}
	res := runCmd(4*time.Second, "networksetup", "-listallhardwareports")
	if !res.ok {
		return ""
	}
	return parseHardwarePorts(res.stdout)
}

// Darwin power helpers used by the battery status.
func darwinPMSetBattery() map[string]any {
	res := runCmd(4*time.Second, "pmset", "-g", "batt")
	if !res.ok {
		return map[string]any{
			"present": false, "percent": nil, "charging": false,
			"ac": true, "unknown": false, "minutes": nil,
		}
	}
	return parsePmsetBattery(res.stdout)
}
