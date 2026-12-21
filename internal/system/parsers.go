package system

import (
	"net"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// Pure parsers for the command-line tools used by the Linux, macOS and
// Windows backends. They live here so every OS can test them.

// --- netsh (Windows Wi-Fi) -------------------------------------------------

// parseNetshInterface reads `netsh wlan show interfaces` and returns the
// status object the page expects. extra fields are handled by the caller.
func parseNetshInterface(text string) map[string]any {
	status := map[string]any{
		"available": false, "radioSupported": true, "radioOn": false,
		"connected": false, "ssid": "", "signal": nil, "band": "",
		"state": "unavailable", "interfaceName": "",
	}
	fields := map[string]string{}
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		fields[strings.ToLower(strings.TrimSpace(key))] = strings.TrimSpace(value)
	}
	name := fields["name"]
	if name == "" {
		return status
	}
	status["available"] = true
	status["interfaceName"] = name
	state := fields["state"]
	status["state"] = state
	status["connected"] = strings.EqualFold(state, "connected")
	if status["connected"].(bool) {
		status["ssid"] = fields["ssid"]
		if pct, ok := parsePercent(fields["signal"]); ok {
			status["signal"] = pct
		}
		status["band"] = strings.ToLower(strings.TrimSpace(fields["band"]))
	}
	if radio := fields["radio status"]; radio != "" {
		on := strings.Contains(strings.ToLower(radio), "on")
		status["radioOn"] = on
	}
	return status
}

func parsePercent(value string) (int, bool) {
	value = strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(value), "%"))
	n, err := strconv.Atoi(value)
	if err != nil {
		return 0, false
	}
	return n, true
}

// parseNetshProfiles reads `netsh wlan show profiles`.
func parseNetshProfiles(text string) []string {
	var profiles []string
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		label, name, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		label = strings.ToLower(strings.TrimSpace(label))
		if !strings.HasSuffix(label, "profile") || strings.Contains(label, "profiles") {
			continue
		}
		name = strings.TrimSpace(name)
		if name != "" {
			profiles = append(profiles, name)
		}
	}
	return uniqueStrings(profiles)
}

// parseNetshNetworks reads `netsh wlan show networks mode=bssid`.
func parseNetshNetworks(text string) []map[string]any {
	type network struct {
		ssid   string
		auth   string
		signal int
		hasSig bool
	}
	var order []string
	bySSID := map[string]*network{}
	var current *network
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if strings.HasPrefix(strings.ToLower(line), "ssid ") {
			_, value, ok := strings.Cut(line, ":")
			if !ok {
				continue
			}
			ssid := strings.TrimSpace(value)
			if ssid == "" {
				current = nil
				continue
			}
			if existing, ok := bySSID[ssid]; ok {
				current = existing
				continue
			}
			current = &network{ssid: ssid}
			bySSID[ssid] = current
			order = append(order, ssid)
			continue
		}
		if current == nil {
			continue
		}
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		switch strings.ToLower(strings.TrimSpace(key)) {
		case "authentication":
			current.auth = strings.TrimSpace(value)
		case "signal":
			if pct, ok := parsePercent(value); ok && (!current.hasSig || pct > current.signal) {
				current.signal = pct
				current.hasSig = true
			}
		}
	}
	var networks []map[string]any
	for _, ssid := range order {
		item := bySSID[ssid]
		auth := strings.ToLower(item.auth)
		secured := auth != "" && auth != "open"
		var signal any
		if item.hasSig {
			signal = item.signal
		}
		networks = append(networks, map[string]any{
			"ssid": item.ssid, "secured": secured, "signal": signal,
			"band": "", "saved": false, "connected": false, "profile": "",
		})
	}
	sort.SliceStable(networks, func(i, j int) bool {
		si, _ := networks[i]["signal"].(int)
		sj, _ := networks[j]["signal"].(int)
		return si > sj
	})
	return networks
}

// mergeSavedNetworks marks saved profiles and the current connection in a
// scanned network list, adding saved networks the scan did not see.
func mergeSavedNetworks(networks []map[string]any, saved []string, currentSSID string, connected bool) []map[string]any {
	savedSet := map[string]bool{}
	for _, name := range saved {
		savedSet[name] = true
	}
	seen := map[string]bool{}
	out := make([]map[string]any, 0, len(networks)+len(saved))
	for _, item := range networks {
		ssid, _ := item["ssid"].(string)
		if ssid == "" {
			continue
		}
		isSaved := savedSet[ssid]
		item["saved"] = isSaved
		if isSaved {
			item["profile"] = ssid
		}
		if connected && currentSSID != "" && ssid == currentSSID {
			item["connected"] = true
		}
		seen[ssid] = true
		out = append(out, item)
	}
	for _, name := range saved {
		if name == "" || seen[name] {
			continue
		}
		item := map[string]any{
			"ssid": name, "secured": true, "signal": nil, "band": "",
			"saved": true, "connected": connected && name == currentSSID, "profile": name,
		}
		out = append(out, item)
	}
	return out
}

// --- nmcli (Linux Wi-Fi) ---------------------------------------------------

// splitNmcliFields splits a terse nmcli line where ':' and '\' are escaped.
func splitNmcliFields(line string) []string {
	var fields []string
	var b strings.Builder
	escaped := false
	for _, r := range strings.TrimRight(line, "\r\n") {
		if escaped {
			b.WriteRune(r)
			escaped = false
			continue
		}
		if r == '\\' {
			escaped = true
			continue
		}
		if r == ':' {
			fields = append(fields, b.String())
			b.Reset()
			continue
		}
		b.WriteRune(r)
	}
	fields = append(fields, b.String())
	return fields
}

// parseNmcliDevice reads `nmcli -t -f DEVICE,TYPE,STATE,CONNECTION device`.
func parseNmcliDevice(text string) (name, state, connection string, ok bool) {
	for _, raw := range strings.Split(text, "\n") {
		if strings.TrimSpace(raw) == "" {
			continue
		}
		fields := splitNmcliFields(raw)
		if len(fields) < 4 {
			continue
		}
		if strings.TrimSpace(fields[1]) == "wifi" {
			return strings.TrimSpace(fields[0]), strings.TrimSpace(fields[2]), strings.TrimSpace(fields[3]), true
		}
	}
	return "", "", "", false
}

// parseNmcliWifiList reads `nmcli -t -f IN-USE,SSID,SIGNAL,SECURITY device wifi list`.
func parseNmcliWifiList(text string) []map[string]any {
	merged := map[string]map[string]any{}
	var order []string
	for _, raw := range strings.Split(text, "\n") {
		if strings.TrimSpace(raw) == "" {
			continue
		}
		fields := splitNmcliFields(raw)
		if len(fields) < 4 {
			continue
		}
		inUse := strings.TrimSpace(fields[0])
		ssid := fields[1]
		if ssid == "" {
			continue
		}
		signal, _ := strconv.Atoi(strings.TrimSpace(fields[2]))
		security := strings.TrimSpace(fields[3])
		secured := security != "" && security != "--" && !strings.EqualFold(security, "none")
		active := inUse == "*" || strings.EqualFold(inUse, "yes")
		existing, ok := merged[ssid]
		if !ok {
			existing = map[string]any{
				"ssid": ssid, "secured": secured, "signal": signal, "band": "",
				"saved": false, "connected": active, "profile": "",
			}
			merged[ssid] = existing
			order = append(order, ssid)
			continue
		}
		if prev, _ := existing["signal"].(int); signal > prev {
			existing["signal"] = signal
		}
		if active {
			existing["connected"] = true
		}
	}
	out := make([]map[string]any, 0, len(order))
	for _, ssid := range order {
		out = append(out, merged[ssid])
	}
	sort.SliceStable(out, func(i, j int) bool {
		si, _ := out[i]["signal"].(int)
		sj, _ := out[j]["signal"].(int)
		return si > sj
	})
	return out
}

// parseNmcliProfiles reads `nmcli -t -f NAME,TYPE connection show`.
func parseNmcliProfiles(text string) []string {
	var names []string
	for _, raw := range strings.Split(text, "\n") {
		if strings.TrimSpace(raw) == "" {
			continue
		}
		fields := splitNmcliFields(raw)
		if len(fields) < 2 {
			continue
		}
		kind := strings.TrimSpace(fields[1])
		if !strings.Contains(kind, "wireless") {
			continue
		}
		name := strings.TrimSpace(fields[0])
		if name != "" {
			names = append(names, name)
		}
	}
	return uniqueStrings(names)
}

// --- pactl (Linux audio) ---------------------------------------------------

type audioDevice struct {
	ID      string
	Name    string
	Default bool
	Level   float64
	Mute    bool
}

// parsePactlList reads `pactl list sinks` or `pactl list sources`.
func parsePactlList(text string, sources bool) []audioDevice {
	var devices []audioDevice
	var current *audioDevice
	flush := func() {
		if current != nil && current.ID != "" {
			devices = append(devices, *current)
		}
		current = nil
	}
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if line == "" {
			flush()
			continue
		}
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.TrimSpace(value)
		switch key {
		case "Name":
			if current == nil || current.ID != "" {
				flush()
				current = &audioDevice{}
			}
			current.ID = value
		case "Description":
			if current != nil {
				current.Name = value
			}
		case "Mute":
			if current != nil {
				current.Mute = strings.EqualFold(value, "yes") || strings.EqualFold(value, "true")
			}
		case "Volume":
			if current != nil && strings.Contains(key, "Volume") {
				if pct, ok := firstPactlPercent(value); ok {
					current.Level = clampPercent(float64(pct)) / 100
				}
			}
		}
		// A block that begins with Name may not start with a blank line.
		if key == "Name" && current != nil && current.ID == "" {
			continue
		}
	}
	flush()
	if sources {
		filtered := devices[:0]
		for _, device := range devices {
			if strings.HasSuffix(device.ID, ".monitor") || strings.HasPrefix(device.Name, "Monitor of ") {
				continue
			}
			filtered = append(filtered, device)
		}
		devices = filtered
	}
	return devices
}

func firstPactlPercent(value string) (int, bool) {
	// Format: "front-left: 65536 /  60% / -13.31 dB, ..."
	for _, part := range strings.Split(value, "/") {
		part = strings.TrimSpace(part)
		if strings.HasSuffix(part, "%") {
			if n, err := strconv.Atoi(strings.TrimSuffix(part, "%")); err == nil {
				return n, true
			}
		}
	}
	return 0, false
}

// parsePactlInfo reads `pactl info` for the default sink and source names.
func parsePactlInfo(text string) (defaultSink, defaultSource string) {
	for _, raw := range strings.Split(text, "\n") {
		key, value, ok := strings.Cut(raw, ":")
		if !ok {
			continue
		}
		switch strings.TrimSpace(key) {
		case "Default Sink":
			defaultSink = strings.TrimSpace(value)
		case "Default Source":
			defaultSource = strings.TrimSpace(value)
		}
	}
	return defaultSink, defaultSource
}

// --- bluetoothctl (Linux Bluetooth) ----------------------------------------

// parseBluetoothctlShow reads `bluetoothctl show`.
func parseBluetoothctlShow(text string) (controller string, powered bool, present bool) {
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if strings.HasPrefix(line, "Controller ") {
			fields := strings.Fields(line)
			if len(fields) >= 2 {
				controller = fields[1]
				present = true
			}
		}
		if strings.HasPrefix(line, "Powered:") {
			powered = strings.EqualFold(strings.TrimSpace(strings.TrimPrefix(line, "Powered:")), "yes")
		}
	}
	return controller, powered, present
}

// parseBluetoothctlDevices reads `bluetoothctl devices` output lines.
func parseBluetoothctlDevices(text string) []map[string]any {
	seen := map[string]int{}
	var out []map[string]any
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if !strings.HasPrefix(line, "Device ") {
			continue
		}
		rest := strings.TrimSpace(strings.TrimPrefix(line, "Device "))
		fields := strings.SplitN(rest, " ", 2)
		if len(fields) == 0 {
			continue
		}
		id := strings.ToUpper(strings.TrimSpace(fields[0]))
		if !macAddress(id) {
			continue
		}
		name := id
		if len(fields) == 2 && strings.TrimSpace(fields[1]) != "" {
			name = strings.TrimSpace(fields[1])
		}
		if index, ok := seen[id]; ok {
			if prev := out[index]["name"].(string); prev == id && name != id {
				out[index]["name"] = name
			}
			continue
		}
		seen[id] = len(out)
		out = append(out, map[string]any{
			"id": id, "name": name, "connected": false, "remembered": false,
		})
	}
	return out
}

func macAddress(value string) bool {
	_, err := net.ParseMAC(value)
	return err == nil
}

// --- xrandr (Linux displays) -----------------------------------------------

var xrandrOutputRe = regexp.MustCompile(`^(\S+)\s+connected\s+(primary\s+)?(\d+)x(\d+)\+(-?\d+)\+(-?\d+)`)
var xrandrModeRe = regexp.MustCompile(`^\s+(\d+)x(\d+)\s+(.+)$`)
var xrandrRefreshRe = regexp.MustCompile(`^(\d+(?:\.\d+)?)([*+]*)$`)

// parseXrandr reads `xrandr --query` into monitors and mode lists keyed by
// output name.
func parseXrandr(text string) ([]map[string]any, map[string][]map[string]any) {
	var monitors []map[string]any
	modesByOutput := map[string][]map[string]any{}
	var current map[string]any
	var currentModes []map[string]any
	flush := func() {
		if current != nil {
			if refresh, ok := current["_refresh"].(int); ok && refresh > 0 {
				current["refresh"] = refresh
			}
			delete(current, "_refresh")
			monitors = append(monitors, current)
			if len(currentModes) > 0 {
				device := current["deviceName"].(string)
				modesByOutput[device] = currentModes
			}
		}
		current = nil
		currentModes = nil
	}
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimRight(raw, "\r")
		if match := xrandrOutputRe.FindStringSubmatch(line); match != nil {
			flush()
			width, _ := strconv.Atoi(match[3])
			height, _ := strconv.Atoi(match[4])
			x, _ := strconv.Atoi(match[5])
			y, _ := strconv.Atoi(match[6])
			current = map[string]any{
				"deviceName": match[1], "name": match[1],
				"primary": strings.TrimSpace(match[2]) == "primary",
				"width":   width, "height": height, "refresh": 60, "bits": 32,
				"x": x, "y": y, "_refresh": 0,
			}
			continue
		}
		if current == nil {
			continue
		}
		match := xrandrModeRe.FindStringSubmatch(line)
		if match == nil {
			continue
		}
		width, _ := strconv.Atoi(match[1])
		height, _ := strconv.Atoi(match[2])
		for _, token := range strings.Fields(match[3]) {
			rm := xrandrRefreshRe.FindStringSubmatch(token)
			if rm == nil {
				continue
			}
			rateFloat, _ := strconv.ParseFloat(rm[1], 64)
			rate := int(rateFloat + 0.5)
			if rate <= 0 {
				rate = 60
			}
			modes := currentModes
			exists := false
			for _, mode := range modes {
				if mode["width"] == width && mode["height"] == height && mode["refresh"] == rate {
					exists = true
					break
				}
			}
			if !exists {
				currentModes = append(currentModes, map[string]any{
					"width": width, "height": height, "refresh": rate, "bits": 32,
				})
			}
			if strings.Contains(rm[2], "*") && rate > 0 {
				current["_refresh"] = rate
				current["refresh"] = rate
			}
		}
	}
	flush()
	for device := range modesByOutput {
		modes := modesByOutput[device]
		sort.SliceStable(modes, func(i, j int) bool {
			ai := modes[i]["width"].(int) * modes[i]["height"].(int)
			aj := modes[j]["width"].(int) * modes[j]["height"].(int)
			if ai != aj {
				return ai > aj
			}
			return modes[i]["refresh"].(int) > modes[j]["refresh"].(int)
		})
		modesByOutput[device] = modes
	}
	if monitors == nil {
		monitors = []map[string]any{}
	}
	return monitors, modesByOutput
}

// --- Linux /proc and /sys helpers ------------------------------------------

// parseMeminfo reads /proc/meminfo values in bytes.
func parseMeminfo(text string) (total, available, free uint64) {
	for _, raw := range strings.Split(text, "\n") {
		fields := strings.Fields(raw)
		if len(fields) < 2 {
			continue
		}
		value, err := strconv.ParseUint(fields[1], 10, 64)
		if err != nil {
			continue
		}
		switch strings.TrimSuffix(fields[0], ":") {
		case "MemTotal":
			total = value * 1024
		case "MemAvailable":
			available = value * 1024
		case "MemFree":
			free = value * 1024
		}
	}
	if available == 0 {
		available = free
	}
	return total, available, free
}

// --- macOS pmset -----------------------------------------------------------

var pmsetMinutesRe = regexp.MustCompile(`(\d+):(\d+)\s+remaining`)

// parsePmsetBattery reads `pmset -g batt`.
func parsePmsetBattery(text string) map[string]any {
	battery := map[string]any{
		"present": false, "percent": nil, "charging": false,
		"ac": strings.Contains(text, "AC Power"), "unknown": false, "minutes": nil,
	}
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if !strings.Contains(line, "%") {
			continue
		}
		percentMatch := regexp.MustCompile(`(\d+)%`).FindStringSubmatch(line)
		if percentMatch == nil {
			continue
		}
		pct, _ := strconv.Atoi(percentMatch[1])
		battery["present"] = true
		battery["percent"] = pct
		lower := strings.ToLower(line)
		charging := strings.Contains(lower, "charging") && !strings.Contains(lower, "discharging") && !strings.Contains(lower, "not charging")
		battery["charging"] = charging
		battery["ac"] = strings.Contains(lower, "ac attached") || strings.Contains(text, "AC Power") || charging
		if match := pmsetMinutesRe.FindStringSubmatch(line); match != nil {
			hours, _ := strconv.Atoi(match[1])
			minutes, _ := strconv.Atoi(match[2])
			battery["minutes"] = hours*60 + minutes
		}
		break
	}
	return battery
}

// --- macOS networksetup ----------------------------------------------------

// parseHardwarePorts reads `networksetup -listallhardwareports`.
func parseHardwarePorts(text string) (wifiDevice string) {
	port := ""
	device := ""
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			if line == "" {
				if isWiFiPort(port) {
					return device
				}
				port, device = "", ""
			}
			continue
		}
		switch strings.TrimSpace(key) {
		case "Hardware Port":
			if isWiFiPort(port) {
				return device
			}
			port = strings.TrimSpace(value)
			device = ""
		case "Device":
			device = strings.TrimSpace(value)
			if isWiFiPort(port) {
				return device
			}
		}
	}
	if isWiFiPort(port) {
		return device
	}
	return ""
}

func isWiFiPort(port string) bool {
	lower := strings.ToLower(strings.TrimSpace(port))
	return strings.Contains(lower, "wi-fi") || strings.Contains(lower, "airport") || lower == "wifi"
}

// parsePreferredNetworks reads `networksetup -listpreferredwirelessnetworks`.
func parsePreferredNetworks(text string) []string {
	var names []string
	for index, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		if index == 0 && strings.Contains(strings.ToLower(line), "preferred networks") {
			continue
		}
		names = append(names, line)
	}
	return uniqueStrings(names)
}

// --- shared helpers ---------------------------------------------------------

func uniqueStrings(values []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, value := range values {
		if value == "" || seen[value] {
			continue
		}
		seen[value] = true
		out = append(out, value)
	}
	return out
}
