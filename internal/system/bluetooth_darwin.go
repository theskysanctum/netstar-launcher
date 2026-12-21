//go:build darwin

package system

// macOS Bluetooth is not available in this build: the radio and pairing APIs
// are private or need an extra command-line tool, so the capability is false
// and the Settings page hides the pane.

func bluetoothUnavailable() map[string]any {
	return map[string]any{
		"available": false, "on": false, "state": 0, "devices": []map[string]any{},
		"error": "Bluetooth control is not available in this macOS build.",
	}
}

func BluetoothStatus() map[string]any { return bluetoothUnavailable() }

func DiscoverBluetooth() map[string]any {
	return map[string]any{
		"ok": false, "status": bluetoothUnavailable(), "devices": []map[string]any{},
		"error": "Bluetooth control is not available in this macOS build.",
	}
}

func PairBluetooth(id string) map[string]any {
	return map[string]any{
		"ok": false, "error": "Bluetooth control is not available in this macOS build.",
		"status": bluetoothUnavailable(),
	}
}

func UnpairBluetooth(id string) map[string]any {
	return map[string]any{
		"ok": false, "error": "Bluetooth control is not available in this macOS build.",
		"status": bluetoothUnavailable(),
	}
}

func SetBluetoothRadio(on bool) map[string]any {
	return map[string]any{
		"ok": false, "error": "Bluetooth control is not available in this macOS build.",
		"status": bluetoothUnavailable(),
	}
}
