package shell

import "github.com/theskysanctum/netstar-launcher/internal/system"

// System control methods the page calls through the Wails bridge. Each one
// forwards to internal/system, whose OS backend uses native APIs or the
// tools the OS already ships. A feature that is not available returns
// {ok:false, error} and the page hides it through the capability report.

// Autostart reports whether NetStar Launcher starts with the session.
func (s *Shell) Autostart() map[string]any {
	return system.Autostart()
}

// SetAutostart turns the session startup entry on or off.
func (s *Shell) SetAutostart(enabled bool) map[string]any {
	return system.SetAutostart(enabled)
}

// Displays returns the screen choices for the launcher display selector.
func (s *Shell) Displays() []map[string]any {
	if s.ListDisplays != nil {
		choices := s.ListDisplays()
		if choices != nil {
			return choices
		}
	}
	monitors := system.DisplayStatus()
	choices := make([]map[string]any, 0, len(monitors))
	selected := ""
	if saved := s.settings.Load(); saved != nil {
		selected, _ = saved["displayId"].(string)
	}
	hasCurrent := false
	for _, monitor := range monitors {
		device, _ := monitor["deviceName"].(string)
		label, _ := monitor["name"].(string)
		primary, _ := monitor["primary"].(bool)
		current := selected != "" && device == selected
		if selected == "" && primary {
			current = true
		}
		if current {
			hasCurrent = true
		}
		choices = append(choices, map[string]any{
			"id": device, "label": label, "primary": primary, "current": current,
			"width": monitor["width"], "height": monitor["height"], "scale": 1,
		})
	}
	if !hasCurrent && len(choices) > 0 && selected != "" {
		choices[0]["current"] = true
	}
	return choices
}

// SystemStatus returns the bar's Wi-Fi and Bluetooth status together.
func (s *Shell) SystemStatus() map[string]any {
	return map[string]any{
		"wifi":      system.WifiStatus(),
		"bluetooth": system.BluetoothStatus(),
	}
}

func (s *Shell) WifiStatus() map[string]any     { return system.WifiStatus() }
func (s *Shell) ScanWifi() map[string]any       { return system.ScanWifi() }
func (s *Shell) DisconnectWifi() map[string]any { return system.DisconnectWifi() }
func (s *Shell) SetWifiRadio(on bool) map[string]any {
	return system.SetWifiRadio(on)
}
func (s *Shell) ConnectWifi(input map[string]any) map[string]any {
	if input == nil {
		input = map[string]any{}
	}
	return system.ConnectWifi(input)
}
func (s *Shell) ForgetWifi(profile string) map[string]any { return system.ForgetWifi(profile) }

func (s *Shell) BluetoothStatus() map[string]any        { return system.BluetoothStatus() }
func (s *Shell) DiscoverBluetooth() map[string]any      { return system.DiscoverBluetooth() }
func (s *Shell) PairBluetooth(id string) map[string]any { return system.PairBluetooth(id) }
func (s *Shell) UnpairBluetooth(id string) map[string]any {
	return system.UnpairBluetooth(id)
}
func (s *Shell) SetBluetoothRadio(on bool) map[string]any {
	return system.SetBluetoothRadio(on)
}

func (s *Shell) AudioStatus() map[string]any        { return system.AudioStatus() }
func (s *Shell) AudioLevel(flow int) map[string]any { return system.AudioLevel(flow) }
func (s *Shell) SetAudioDefault(flow int, id string) map[string]any {
	return system.SetAudioDefault(flow, id)
}
func (s *Shell) SetAudioVolume(flow int, value float64) map[string]any {
	return system.SetAudioVolume(flow, value)
}
func (s *Shell) SetAudioMute(flow int, mute bool) map[string]any {
	return system.SetAudioMute(flow, mute)
}

func (s *Shell) DisplayStatus() []map[string]any { return system.DisplayStatus() }
func (s *Shell) DisplayModes(deviceName string) []map[string]any {
	return system.DisplayModes(deviceName)
}
func (s *Shell) SetDisplayMode(input map[string]any) map[string]any {
	if input == nil {
		input = map[string]any{}
	}
	device, _ := input["deviceName"].(string)
	width := intFromAny(input["width"])
	height := intFromAny(input["height"])
	refresh := intFromAny(input["refresh"])
	return system.SetDisplayMode(device, width, height, refresh)
}
func (s *Shell) SetPrimaryDisplay(deviceName string) map[string]any {
	return system.SetPrimaryDisplay(deviceName)
}
func (s *Shell) DisplayBrightness() map[string]any {
	return system.DisplayBrightness()
}
func (s *Shell) SetDisplayBrightness(value float64) map[string]any {
	return system.SetDisplayBrightness(value)
}

func (s *Shell) PowerStatus() map[string]any { return system.PowerStatus() }
func (s *Shell) SetPowerPlan(id string) map[string]any {
	return system.SetPowerPlan(id)
}
func (s *Shell) Battery() map[string]any { return system.Battery() }
func (s *Shell) AboutStats() map[string]any {
	return system.AboutStats()
}

// Action runs a power or launcher action (lock, sleep, signout, restart,
// shutdown, exit). Hide and Quit keep their own bridge calls.
func (s *Shell) Action(id string) map[string]any {
	switch id {
	case "exit", "quit":
		if saved := s.settings.Load(); saved != nil {
			if kiosk, _ := saved["kiosk"].(bool); kiosk {
				return map[string]any{"ok": false, "error": "Kiosk mode keeps NetStar Launcher running."}
			}
		}
		s.Quit()
		return map[string]any{"ok": true}
	case "hide":
		s.Hide()
		return map[string]any{"ok": true}
	case "lock", "sleep", "signout", "restart", "shutdown":
		return system.Action(id)
	default:
		return map[string]any{"ok": false, "error": "Unknown action: " + id}
	}
}

func intFromAny(value any) int {
	switch v := value.(type) {
	case int:
		return v
	case int64:
		return int(v)
	case float64:
		return int(v)
	case float32:
		return int(v)
	default:
		return 0
	}
}
