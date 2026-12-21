//go:build linux

package system

import (
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Capabilities checks which Linux tools and devices are present, so a pane is
// shown only when it can do something.
func Capabilities() (map[string]bool, map[string]string) {
	caps := map[string]bool{
		CapAutostart:         true,
		CapWifi:              false,
		CapWifiScan:          false,
		CapWifiDisconnect:    false,
		CapBluetooth:         false,
		CapAudio:             false,
		CapDisplays:          true,
		CapDisplayModes:      false,
		CapDisplayBrightness: false,
		CapDisplayPrimary:    false,
		CapPowerPlans:        false,
		CapBattery:           true,
		CapPowerActions:      false,
		CapSystemStats:       true,
	}
	reasons := map[string]string{}

	if hasTool("nmcli") && runCmd(4*time.Second, "nmcli", "-t", "general", "status").ok {
		caps[CapWifi] = true
		caps[CapWifiScan] = true
		caps[CapWifiDisconnect] = true
	} else if !hasTool("nmcli") {
		reasons[CapWifi] = "Wi-Fi control needs NetworkManager (nmcli is not installed)."
		reasons[CapWifiScan] = reasons[CapWifi]
		reasons[CapWifiDisconnect] = reasons[CapWifi]
	} else {
		reason := "Wi-Fi control needs a running NetworkManager service."
		reasons[CapWifi] = reason
		reasons[CapWifiScan] = reason
		reasons[CapWifiDisconnect] = reason
	}

	if !hasTool("bluetoothctl") {
		reasons[CapBluetooth] = "Bluetooth control needs BlueZ (bluetoothctl is not installed)."
	} else if _, _, present := parseBluetoothctlShow(runCmd(4*time.Second, "bluetoothctl", "show").stdout); present {
		caps[CapBluetooth] = true
	} else {
		reasons[CapBluetooth] = "No Bluetooth controller was found (or bluetoothd is not running)."
	}

	if hasTool("pactl") && runCmd(4*time.Second, "pactl", "info").ok {
		caps[CapAudio] = true
	} else if !hasTool("pactl") {
		reasons[CapAudio] = "Audio control needs PipeWire or PulseAudio (pactl is not installed)."
	} else {
		reasons[CapAudio] = "Audio control needs a running PipeWire-Pulse or PulseAudio server."
	}

	x11 := strings.TrimSpace(os.Getenv("DISPLAY")) != "" &&
		!strings.EqualFold(os.Getenv("XDG_SESSION_TYPE"), "wayland") &&
		strings.TrimSpace(os.Getenv("WAYLAND_DISPLAY")) == ""
	if x11 && hasTool("xrandr") {
		caps[CapDisplayModes] = true
		caps[CapDisplayPrimary] = true
	} else if !x11 {
		reason := "Monitor mode changes need an X11 session; this is a Wayland or headless session."
		reasons[CapDisplayModes] = reason
		reasons[CapDisplayPrimary] = reason
	} else {
		reason := "Monitor mode changes need xrandr (it is not installed)."
		reasons[CapDisplayModes] = reason
		reasons[CapDisplayPrimary] = reason
	}

	if hasBacklight() || hasTool("brightnessctl") {
		caps[CapDisplayBrightness] = true
	} else {
		reasons[CapDisplayBrightness] = "No display brightness control was found (install brightnessctl or use a laptop backlight)."
	}

	if hasTool("powerprofilesctl") && runCmd(4*time.Second, "powerprofilesctl", "get").ok {
		caps[CapPowerPlans] = true
	} else if !hasTool("powerprofilesctl") {
		reasons[CapPowerPlans] = "Power plans need power-profiles-daemon (powerprofilesctl is not installed)."
	} else {
		reasons[CapPowerPlans] = "Power plans need a running power-profiles-daemon service."
	}

	if hasTool("systemctl") || hasTool("loginctl") {
		caps[CapPowerActions] = true
	} else {
		reasons[CapPowerActions] = "Power actions need systemd (systemctl and loginctl are not installed)."
	}

	return caps, reasons
}

func hasBacklight() bool {
	matches, _ := filepath.Glob("/sys/class/backlight/*/brightness")
	return len(matches) > 0
}

func firstBacklightDir() string {
	matches, _ := filepath.Glob("/sys/class/backlight/*/brightness")
	if len(matches) == 0 {
		return ""
	}
	return filepath.Dir(matches[0])
}
