//go:build windows

package system

import (
	"strings"
	"testing"
	"unsafe"
)

func TestWindowsStructLayouts(t *testing.T) {
	// These sizes are fixed by the Windows ABI. A wrong size makes every API
	// call fail or write past the struct.
	if got := unsafe.Sizeof(btDeviceInfo{}); got != 560 {
		t.Fatalf("BLUETOOTH_DEVICE_INFO size = %d, want 560", got)
	}
	if got := unsafe.Sizeof(btSearchParams{}); got != 40 {
		t.Fatalf("BLUETOOTH_DEVICE_SEARCH_PARAMS size = %d, want 40", got)
	}
	if got := unsafe.Sizeof(devModeW{}); got != 220 {
		t.Fatalf("DEVMODEW size = %d, want 220", got)
	}
	if got := unsafe.Sizeof(displayDeviceW{}); got != 840 {
		t.Fatalf("DISPLAY_DEVICEW size = %d, want 840", got)
	}
	if got := unsafe.Sizeof(systemPowerStatus{}); got != 12 {
		t.Fatalf("SYSTEM_POWER_STATUS size = %d, want 12", got)
	}
	if got := unsafe.Sizeof(memoryStatusEx{}); got != 64 {
		t.Fatalf("MEMORYSTATUSEX size = %d, want 64", got)
	}
}

func TestWindowsReadOnlySystemControls(t *testing.T) {
	// Read-only calls only: no radio, plan, pairing or startup entry is changed.
	if stats := AboutStats(); stats["memory"] == nil {
		t.Fatalf("AboutStats returned no memory: %v", stats)
	}
	power := PowerStatus()
	if _, ok := power["battery"]; !ok {
		t.Fatalf("PowerStatus returned no battery: %v", power)
	}
	if status := WifiStatus(); status == nil {
		t.Fatalf("WifiStatus returned nil")
	} else {
		t.Logf("wifi: available=%v radio=%v ssid=%v", status["available"], status["radioOn"], status["ssid"])
	}
	if status := BluetoothStatus(); status == nil {
		t.Fatalf("BluetoothStatus returned nil")
	} else {
		t.Logf("bluetooth: available=%v on=%v devices=%d err=%v", status["available"], status["on"], len(status["devices"].([]map[string]any)), status["error"])
	}
	if status := AudioStatus(); status == nil {
		t.Fatalf("AudioStatus returned nil")
	} else {
		t.Logf("audio: ok=%v err=%v", status["ok"], status["error"])
	}
	if state := Autostart(); state["supported"] != true {
		t.Fatalf("Autostart should be supported on Windows: %v", state)
	}
	if monitors := DisplayStatus(); len(monitors) == 0 {
		t.Log("no monitors reported (for example a headless session)")
	} else {
		t.Logf("displays: %v", monitors)
	}
}

func TestParsePowerPlans(t *testing.T) {
	out := "Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced)\nPower Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance)\n"
	plans := parsePowerPlans(out)
	if len(plans) != 2 || plans[0]["id"] != "381b4222-f694-41f0-9685-ff5bb260df2e" || plans[1]["name"] != "High performance" {
		t.Fatalf("unexpected plans: %v", plans)
	}
}

func TestWifiProfileXML(t *testing.T) {
	open := wifiProfileXML("Cafe & Bar", "")
	if !strings.Contains(open, "Cafe &amp; Bar") || !strings.Contains(open, "<authentication>open</authentication>") {
		t.Fatalf("open profile is wrong: %s", open)
	}
	secured := wifiProfileXML("HomeNet", "secret")
	if !strings.Contains(secured, "<authentication>WPA2PSK</authentication>") || !strings.Contains(secured, "<keyMaterial>secret</keyMaterial>") {
		t.Fatalf("secured profile is wrong: %s", secured)
	}
}
