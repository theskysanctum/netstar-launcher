//go:build windows

package system

// Capabilities reports the Windows system controls. They are all provided by
// the OS itself; a PC without the hardware (no Wi-Fi adapter, no battery)
// still opens the pane and says that the hardware was not found.
func Capabilities() (map[string]bool, map[string]string) {
	return map[string]bool{
		CapAutostart:         true,
		CapWifi:              true,
		CapWifiScan:          true,
		CapWifiDisconnect:    true,
		CapBluetooth:         true,
		CapAudio:             true,
		CapDisplays:          true,
		CapDisplayModes:      true,
		CapDisplayBrightness: true,
		CapDisplayPrimary:    true,
		CapPowerPlans:        true,
		CapBattery:           true,
		CapPowerActions:      true,
		CapSystemStats:       true,
	}, map[string]string{}
}
