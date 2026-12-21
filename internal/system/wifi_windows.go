//go:build windows

package system

import (
	"encoding/xml"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Windows Wi-Fi: the WLAN API for the interface GUID, radio state and scan
// trigger; netsh for profiles, network list and connect/disconnect.

type wlanGUID struct {
	Data [16]byte
}

type wlanInterfaceInfo struct {
	guid        [16]byte
	description [256]uint16
	state       uint32
}

type wlanRadioState struct {
	index    uint32
	software int32
	hardware int32
}

var (
	wlanapi                = windows.NewLazySystemDLL("wlanapi.dll")
	procWlanOpenHandle     = wlanapi.NewProc("WlanOpenHandle")
	procWlanCloseHandle    = wlanapi.NewProc("WlanCloseHandle")
	procWlanEnumInterfaces = wlanapi.NewProc("WlanEnumInterfaces")
	procWlanQueryInterface = wlanapi.NewProc("WlanQueryInterface")
	procWlanSetInterface   = wlanapi.NewProc("WlanSetInterface")
	procWlanFreeMemory     = wlanapi.NewProc("WlanFreeMemory")
	procWlanScan           = wlanapi.NewProc("WlanScan")
)

func wlanOpen() (uintptr, bool) {
	var handle uintptr
	var negotiated uint32
	r, _, _ := procWlanOpenHandle.Call(2, 0, uintptr(unsafe.Pointer(&negotiated)), uintptr(unsafe.Pointer(&handle)))
	if uint32(r) != 0 || handle == 0 {
		return 0, false
	}
	return handle, true
}

// wlanInterfaces returns the interface GUIDs and states.
func wlanInterfaces(handle uintptr) []wlanInterfaceInfo {
	var list unsafe.Pointer
	r, _, _ := procWlanEnumInterfaces.Call(handle, 0, uintptr(unsafe.Pointer(&list)))
	if uint32(r) != 0 || list == nil {
		return nil
	}
	defer procWlanFreeMemory.Call(uintptr(list))
	count := *(*uint32)(list)
	var out []wlanInterfaceInfo
	const base = 8
	const stride = 532
	for i := uint32(0); i < count && i < 16; i++ {
		info := (*wlanInterfaceInfo)(unsafe.Add(list, base+uintptr(i)*stride))
		out = append(out, *info)
	}
	return out
}

func wlanInterfaceGUID(info wlanInterfaceInfo) wlanGUID {
	var g wlanGUID
	copy(g.Data[:], info.guid[:])
	return g
}

func wlanRadio(handle uintptr, guid wlanGUID) (on bool, supported bool) {
	var size uint32
	var data unsafe.Pointer
	r, _, _ := procWlanQueryInterface.Call(handle, uintptr(unsafe.Pointer(&guid)), 4, 0, uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&data)), 0)
	if uint32(r) != 0 || data == nil || size < 4 {
		return false, false
	}
	defer procWlanFreeMemory.Call(uintptr(data))
	count := *(*uint32)(data)
	if size >= 4+12*uint32SafeCount(count) && count > 0 {
		allOn := true
		const base = 4
		for i := uint32(0); i < count; i++ {
			item := (*wlanRadioState)(unsafe.Add(data, base+uintptr(i)*12))
			if item.software != 1 || item.hardware != 1 {
				allOn = false
			}
		}
		return allOn, true
	}
	// Older layouts may omit the count. Treat any readable physical entry.
	if size >= 12 {
		item := (*wlanRadioState)(data)
		return item.software == 1 && item.hardware == 1, true
	}
	return false, false
}

func uint32SafeCount(v uint32) uint32 {
	if v > 16 {
		return 16
	}
	return v
}

func wlanSetRadio(handle uintptr, guid wlanGUID, on bool) error {
	var data unsafe.Pointer
	var size uint32
	r, _, _ := procWlanQueryInterface.Call(handle, uintptr(unsafe.Pointer(&guid)), 4, 0, uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&data)), 0)
	if uint32(r) != 0 || data == nil || size < 4 {
		return fmt.Errorf("the Wi-Fi radio could not be queried")
	}
	defer procWlanFreeMemory.Call(uintptr(data))
	count := *(*uint32)(data)
	if count == 0 || count > 16 || size < 4+12*count {
		count = 1
	}
	state := int32(0)
	if on {
		state = 1
	}
	// Every physical radio entry gets the new software state; the hardware
	// state stays as the driver reported it.
	buf := make([]byte, 4+12*int(count))
	*(*uint32)(unsafe.Pointer(&buf[0])) = count
	for i := uint32(0); i < count; i++ {
		src := (*wlanRadioState)(unsafe.Add(data, 4+uintptr(i)*12))
		dst := (*wlanRadioState)(unsafe.Pointer(&buf[4+uintptr(i)*12]))
		dst.index = src.index
		dst.software = state
		dst.hardware = src.hardware
	}
	r, _, _ = procWlanSetInterface.Call(handle, uintptr(unsafe.Pointer(&guid)), 4, 12, uintptr(unsafe.Pointer(&buf[0])), 0)
	if uint32(r) != 0 {
		return fmt.Errorf("Windows rejected the radio change (0x%08x)", uint32(r))
	}
	return nil
}

func netshWifiStatus() map[string]any {
	res := runCmd(5*time.Second, "netsh", "wlan", "show", "interfaces")
	status := parseNetshInterface(res.stdout)
	if !res.ok && !status["available"].(bool) {
		status["error"] = errText(res, "The wireless adapter could not be read.")
	}
	if !status["available"].(bool) {
		status["radioSupported"] = false
	}
	return status
}

func WifiStatus() map[string]any {
	status := netshWifiStatus()
	handle, ok := wlanOpen()
	if !ok {
		return status
	}
	defer procWlanCloseHandle.Call(handle)
	interfaces := wlanInterfaces(handle)
	if len(interfaces) > 0 {
		guid := wlanInterfaceGUID(interfaces[0])
		if on, supported := wlanRadio(handle, guid); supported {
			status["radioSupported"] = true
			status["radioOn"] = on
			if state, _ := status["state"].(string); state == "unavailable" {
				status["state"] = "disconnected"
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
	if handle, ok := wlanOpen(); ok {
		if interfaces := wlanInterfaces(handle); len(interfaces) > 0 {
			guid := wlanInterfaceGUID(interfaces[0])
			procWlanScan.Call(handle, uintptr(unsafe.Pointer(&guid)), 0, 0, 0)
		}
		procWlanCloseHandle.Call(handle)
	}
	time.Sleep(1500 * time.Millisecond)
	netRes := runCmd(8*time.Second, "netsh", "wlan", "show", "networks", "mode=bssid")
	networks := parseNetshNetworks(netRes.stdout)
	profilesRes := runCmd(5*time.Second, "netsh", "wlan", "show", "profiles")
	saved := parseNetshProfiles(profilesRes.stdout)
	currentSSID, _ := status["ssid"].(string)
	connected, _ := status["connected"].(bool)
	networks = mergeSavedNetworks(networks, saved, currentSSID, connected)
	result := map[string]any{"ok": true, "wifi": status, "networks": networks}
	if !netRes.ok {
		result["ok"] = false
		result["error"] = errText(netRes, "Windows could not scan for networks.")
	}
	return result
}

func wifiProfileXML(ssid, password string) string {
	var esc strings.Builder
	xml.EscapeText(&esc, []byte(ssid))
	name := esc.String()
	auth := "open"
	encryption := "none"
	keyMaterial := ""
	if password != "" {
		auth = "WPA2PSK"
		encryption = "AES"
		var p strings.Builder
		xml.EscapeText(&p, []byte(password))
		keyMaterial = "<keyMaterial>" + p.String() + "</keyMaterial>"
	}
	hex := fmt.Sprintf("%x", []byte(ssid))
	return fmt.Sprintf(`<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>%s</name>
  <SSIDConfig><SSID><hex>%s</hex><name>%s</name></SSID></SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM><security><authEncryption>
    <authentication>%s</authentication><encryption>%s</encryption><useOneX>false</useOneX>
  </authEncryption><sharedKey><keyType>passPhrase</keyType><protected>false</protected>%s</sharedKey></security></MSM>
</WLANProfile>`, name, hex, name, auth, encryption, keyMaterial)
}

func ConnectWifi(input map[string]any) map[string]any {
	ssid, _ := input["ssid"].(string)
	password, _ := input["password"].(string)
	ssid = strings.TrimSpace(ssid)
	if ssid == "" {
		return errorMap("Choose a network first.")
	}
	secured, _ := input["secured"].(bool)
	saved, _ := input["saved"].(bool)
	if secured && !saved && password == "" {
		return map[string]any{"ok": false, "needsPassword": true, "error": "This network needs a password."}
	}
	profile := ssid
	if saved {
		if value, ok := input["profile"].(string); ok && strings.TrimSpace(value) != "" {
			profile = strings.TrimSpace(value)
		}
	}
	if !saved || password != "" {
		xmlText := wifiProfileXML(ssid, password)
		path := filepath.Join(os.TempDir(), fmt.Sprintf("netstar-wifi-%d.xml", time.Now().UnixNano()))
		if err := os.WriteFile(path, []byte(xmlText), 0o600); err != nil {
			return errorMap("The Wi-Fi profile could not be prepared.")
		}
		defer os.Remove(path)
		add := runCmd(8*time.Second, "netsh", "wlan", "add", "profile", "filename="+path, "user=all")
		if !add.ok {
			return errorMap(errText(add, "Windows did not accept the Wi-Fi profile."))
		}
	}
	connect := runCmd(12*time.Second, "netsh", "wlan", "connect", "name="+profile)
	if !connect.ok {
		return map[string]any{"ok": false, "error": errText(connect, "Windows could not connect to that network."), "status": WifiStatus()}
	}
	time.Sleep(1800 * time.Millisecond)
	return map[string]any{"ok": true, "status": WifiStatus()}
}

func DisconnectWifi() map[string]any {
	name := ""
	if status := WifiStatus(); status["available"].(bool) {
		name, _ = status["interfaceName"].(string)
	}
	args := []string{"wlan", "disconnect"}
	if name != "" {
		args = append(args, "interface="+name)
	}
	res := runCmd(8*time.Second, "netsh", args...)
	if !res.ok {
		return map[string]any{"ok": false, "error": errText(res, "Windows could not disconnect Wi-Fi."), "status": WifiStatus()}
	}
	time.Sleep(500 * time.Millisecond)
	return map[string]any{"ok": true, "status": WifiStatus()}
}

func ForgetWifi(profile string) map[string]any {
	profile = strings.TrimSpace(profile)
	if profile == "" {
		return errorMap("Choose a saved network first.")
	}
	res := runCmd(8*time.Second, "netsh", "wlan", "delete", "profile", "name="+profile)
	if !res.ok {
		return map[string]any{"ok": false, "error": errText(res, "Windows could not forget that network."), "status": WifiStatus()}
	}
	return map[string]any{"ok": true, "status": WifiStatus()}
}

func SetWifiRadio(on bool) map[string]any {
	handle, ok := wlanOpen()
	if !ok {
		return errorMap("Windows WLAN service is not running, so the Wi-Fi radio could not be changed.")
	}
	defer procWlanCloseHandle.Call(handle)
	interfaces := wlanInterfaces(handle)
	if len(interfaces) == 0 {
		return map[string]any{"ok": false, "error": "No wireless adapter was found on this PC.", "status": netshWifiStatus()}
	}
	guid := wlanInterfaceGUID(interfaces[0])
	if err := wlanSetRadio(handle, guid, on); err != nil {
		return map[string]any{"ok": false, "error": "Windows rejected the radio change: " + err.Error(), "status": WifiStatus()}
	}
	time.Sleep(700 * time.Millisecond)
	return map[string]any{"ok": true, "status": WifiStatus()}
}
