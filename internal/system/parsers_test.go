package system

import "testing"

func TestParseNetshInterface(t *testing.T) {
	out := `There is 1 interface on the system:

    Name                   : Wi-Fi
    Description            : Intel(R) Wi-Fi 6 AX201
    State                  : connected
    SSID                   : HomeNet
    BSSID                  : aa:bb:cc:dd:ee:ff
    Network type           : Infrastructure
    Radio type             : 802.11ac
    Authentication         : WPA2-Personal
    Signal                 : 82%
    Band                   : 5 GHz
    Radio status           : Hardware On
                             Software On
`
	status := parseNetshInterface(out)
	if !status["available"].(bool) || !status["connected"].(bool) {
		t.Fatalf("expected available connected status, got %v", status)
	}
	if status["ssid"] != "HomeNet" || status["signal"] != 82 || status["band"] != "5 ghz" {
		t.Fatalf("unexpected fields: %v", status)
	}
	if !status["radioOn"].(bool) || status["interfaceName"] != "Wi-Fi" {
		t.Fatalf("unexpected radio/interface: %v", status)
	}
}

func TestParseNetshProfilesAndNetworks(t *testing.T) {
	profiles := parseNetshProfiles(`Profiles on interface Wi-Fi:

Group policy profiles (read only)
---------------------------------
    <None>

User profiles
-------------
    All User Profile     : HomeNet
    Current User Profile : Cafe
`)
	if len(profiles) != 2 || profiles[0] != "HomeNet" || profiles[1] != "Cafe" {
		t.Fatalf("unexpected profiles: %v", profiles)
	}

	networks := parseNetshNetworks(`SSID 1 : HomeNet
    Network type            : Infrastructure
    Authentication          : WPA2-Personal
    Encryption              : CCMP
    BSSID 1                 : aa:bb:cc:dd:ee:ff
         Signal             : 70%
SSID 2 : OpenCafe
    Authentication          : Open
    BSSID 1                 : 11:22:33:44:55:66
         Signal             : 90%
`)
	if len(networks) != 2 {
		t.Fatalf("expected 2 networks, got %v", networks)
	}
	if networks[0]["ssid"] != "OpenCafe" || networks[0]["secured"].(bool) {
		t.Fatalf("first network should be open and strongest: %v", networks[0])
	}
	if networks[1]["ssid"] != "HomeNet" || !networks[1]["secured"].(bool) || networks[1]["signal"] != 70 {
		t.Fatalf("unexpected second network: %v", networks[1])
	}
	merged := mergeSavedNetworks(networks, []string{"HomeNet", "OldNet"}, "OpenCafe", true)
	foundOld := false
	for _, item := range merged {
		if item["ssid"] == "OpenCafe" && item["connected"].(bool) != true {
			t.Fatalf("current network not marked connected: %v", item)
		}
		if item["ssid"] == "HomeNet" && item["saved"].(bool) != true {
			t.Fatalf("saved network not marked saved: %v", item)
		}
		if item["ssid"] == "OldNet" && item["saved"].(bool) && item["profile"] == "OldNet" {
			foundOld = true
		}
	}
	if !foundOld {
		t.Fatalf("saved network missing from merged list: %v", merged)
	}
}

func TestSplitNmcliFieldsAndWifiParsing(t *testing.T) {
	fields := splitNmcliFields(`wlan0:wifi:connected:My\:Net`)
	if len(fields) != 4 || fields[3] != "My:Net" {
		t.Fatalf("unexpected fields: %v", fields)
	}
	iface, state, _, ok := parseNmcliDevice("eth0:ethernet:connected:Wired\nwlan0:wifi:connected:My\\:Net\n")
	if !ok || iface != "wlan0" || state != "connected" {
		t.Fatalf("unexpected device: %q %q %v", iface, state, ok)
	}
	list := parseNmcliWifiList(" :HomeNet:80:WPA2\n*:Cafe:90:--\n :HomeNet:40:WPA2\n")
	if len(list) != 2 {
		t.Fatalf("expected deduped list: %v", list)
	}
	if list[0]["ssid"] != "Cafe" || !list[0]["connected"].(bool) || list[0]["secured"].(bool) {
		t.Fatalf("unexpected first network: %v", list[0])
	}
	if list[1]["ssid"] != "HomeNet" || list[1]["signal"] != 80 || !list[1]["secured"].(bool) {
		t.Fatalf("unexpected merged network: %v", list[1])
	}
	profiles := parseNmcliProfiles("HomeNet:802-11-wireless\nWired:802-3-ethernet\nWork:802-11-wireless-security\n")
	if len(profiles) != 2 || profiles[1] != "Work" {
		t.Fatalf("unexpected profiles: %v", profiles)
	}
}

func TestParsePactl(t *testing.T) {
	info := "Server Name: PulseAudio\nDefault Sink: alsa_output.pci-0000_00_1f.3.analog-stereo\nDefault Source: alsa_input.pci-0000_00_1f.3.analog-stereo\n"
	sink, source := parsePactlInfo(info)
	if sink != "alsa_output.pci-0000_00_1f.3.analog-stereo" || source != "alsa_input.pci-0000_00_1f.3.analog-stereo" {
		t.Fatalf("unexpected defaults: %q %q", sink, source)
	}
	sinks := `Sink #42
	State: RUNNING
	Name: alsa_output.pci.analog-stereo
	Description: Built-in Audio Analog Stereo
	Mute: no
	Volume: front-left: 39321 /  60% / -13.31 dB,   front-right: 39321 /  60% / -13.31 dB
	        balance 0.00
`
	parsed := parsePactlList(sinks, false)
	if len(parsed) != 1 || parsed[0].ID != "alsa_output.pci.analog-stereo" || parsed[0].Name != "Built-in Audio Analog Stereo" {
		t.Fatalf("unexpected sinks: %v", parsed)
	}
	if parsed[0].Level < 0.59 || parsed[0].Level > 0.61 || parsed[0].Mute {
		t.Fatalf("unexpected volume/mute: %v", parsed[0])
	}
	sources := `Source #1
	Name: alsa_output.pci.analog-stereo.monitor
	Description: Monitor of Built-in Audio
	Mute: no
	Volume: mono: 65536 / 100% / 0.00 dB
Source #2
	Name: alsa_input.pci.analog-stereo
	Description: Built-in Audio Analog Stereo
	Mute: yes
	Volume: front-left: 32768 /  50% / -6.02 dB
`
	parsedSources := parsePactlList(sources, true)
	if len(parsedSources) != 1 || parsedSources[0].ID != "alsa_input.pci.analog-stereo" || !parsedSources[0].Mute {
		t.Fatalf("monitor source should be filtered: %v", parsedSources)
	}
}

func TestParseBluetoothctl(t *testing.T) {
	controller, powered, present := parseBluetoothctlShow("Controller AA:BB:CC:DD:EE:FF (public)\n\tName: test\n\tPowered: yes\n\tDiscoverable: no\n")
	if !present || !powered || controller != "AA:BB:CC:DD:EE:FF" {
		t.Fatalf("unexpected show: %q %v %v", controller, powered, present)
	}
	if _, _, present := parseBluetoothctlShow("No default controller available\n"); present {
		t.Fatalf("expected no controller")
	}
	devices := parseBluetoothctlDevices("Device AA:BB:CC:DD:EE:FF Controller\nDevice 11:22:33:44:55:66 Headphones\nDevice not-a-mac Ignored\n")
	if len(devices) != 2 || devices[0]["name"] != "Controller" || devices[1]["id"] != "11:22:33:44:55:66" {
		t.Fatalf("unexpected devices: %v", devices)
	}
}

func TestParseXrandr(t *testing.T) {
	out := `Screen 0: minimum 8 x 8, current 1920 x 1080, maximum 32767 x 32767
HDMI-1 connected primary 1920x1080+0+0 (normal left inverted right x axis y axis) 527mm x 296mm
   1920x1080     60.00*+  59.94
   1280x720      60.00
DP-1 connected 2560x1440+1920+0 (normal left inverted right) 597mm x 336mm
   2560x1440     59.95*
   1920x1080     60.00
`
	monitors, modes := parseXrandr(out)
	if len(monitors) != 2 {
		t.Fatalf("expected 2 monitors: %v", monitors)
	}
	if !monitors[0]["primary"].(bool) || monitors[0]["width"] != 1920 || monitors[0]["refresh"] != 60 {
		t.Fatalf("unexpected primary monitor: %v", monitors[0])
	}
	if monitors[1]["primary"].(bool) || monitors[1]["refresh"] != 60 || monitors[1]["x"] != 1920 {
		t.Fatalf("unexpected second monitor: %v", monitors[1])
	}
	if len(modes["HDMI-1"]) != 2 || len(modes["DP-1"]) != 2 {
		t.Fatalf("unexpected modes: %v", modes)
	}
	if modes["HDMI-1"][0]["width"] != 1920 {
		t.Fatalf("modes should sort by size: %v", modes["HDMI-1"])
	}
}

func TestParseLinuxAndMacHelpers(t *testing.T) {
	total, available, free := parseMeminfo("MemTotal:       16000000 kB\nMemFree:         2000000 kB\nMemAvailable:    9000000 kB\n")
	if total != 16000000*1024 || available != 9000000*1024 || free != 2000000*1024 {
		t.Fatalf("unexpected meminfo: %d %d %d", total, available, free)
	}
	battery := parsePmsetBattery("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=123)\t72%; discharging; 2:15 remaining present: true\n")
	if !battery["present"].(bool) || battery["percent"] != 72 || battery["charging"].(bool) || battery["minutes"] != 135 {
		t.Fatalf("unexpected pmset battery: %v", battery)
	}
	ac := parsePmsetBattery("Now drawing from 'AC Power'\n -InternalBattery-0 (id=123)\t100%; charged; 0:00 remaining present: true\n")
	if !ac["ac"].(bool) || ac["percent"] != 100 {
		t.Fatalf("unexpected AC battery: %v", ac)
	}
	ports := "Hardware Port: Ethernet\nDevice: en0\nEthernet Address: aa\n\nHardware Port: Wi-Fi\nDevice: en1\nEthernet Address: bb\n"
	if device := parseHardwarePorts(ports); device != "en1" {
		t.Fatalf("unexpected wifi device: %q", device)
	}
	preferred := parsePreferredNetworks("Preferred networks on en1:\n\tHomeNet\n\tCafe\n")
	if len(preferred) != 2 || preferred[0] != "HomeNet" {
		t.Fatalf("unexpected preferred networks: %v", preferred)
	}
}
