//go:build windows

package system

import (
	"fmt"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"github.com/ebitengine/purego"
	"golang.org/x/sys/windows"
)

// Windows displays through user32: EnumDisplayDevicesW, EnumDisplaySettingsW
// and ChangeDisplaySettingsExW, ported from electron/display.js.

const (
	displayDeviceAttachedToDesktop = 0x00000001
	displayDevicePrimaryDevice     = 0x00000004
	enumCurrentSettings            = 0xFFFFFFFF
	dmPosition                     = 0x00000020
	dmPelsWidth                    = 0x00080000
	dmPelsHeight                   = 0x00100000
	dmDisplayFrequency             = 0x00400000
	cdsUpdateRegistry              = 0x00000001
	cdsNoReset                     = 0x10000000
)

type devModeW struct {
	deviceName         [32]uint16
	specVersion        uint16
	driverVersion      uint16
	size               uint16
	driverExtra        uint16
	fields             uint32
	positionX          int32
	positionY          int32
	displayOrientation uint32
	displayFixedOutput uint32
	color              int16
	duplex             int16
	yResolution        int16
	tTOption           int16
	collate            int16
	formName           [32]uint16
	logPixels          uint16
	bitsPerPel         uint32
	pelsWidth          uint32
	pelsHeight         uint32
	displayFlags       uint32
	displayFrequency   uint32
	icmMethod          uint32
	icmIntent          uint32
	mediaType          uint32
	ditherType         uint32
	reserved1          uint32
	reserved2          uint32
	panningWidth       uint32
	panningHeight      uint32
}

type displayDeviceW struct {
	cb           uint32
	deviceName   [32]uint16
	deviceString [128]uint16
	stateFlags   uint32
	deviceID     [128]uint16
	deviceKey    [128]uint16
}

var (
	user32                  = windows.NewLazySystemDLL("user32.dll")
	displayFnsOnce          sync.Once
	enumDisplayDevices      func(*uint16, uint32, *displayDeviceW, uint32) int32
	enumDisplaySettings     func(*uint16, uint32, *devModeW) int32
	changeDisplaySettingsEx func(*uint16, *devModeW, uintptr, uint32, uintptr) int32
)

func ensureDisplayFns() bool {
	displayFnsOnce.Do(func() {
		if err := user32.Load(); err != nil {
			return
		}
		handle := user32.Handle()
		purego.RegisterLibFunc(&enumDisplayDevices, handle, "EnumDisplayDevicesW")
		purego.RegisterLibFunc(&enumDisplaySettings, handle, "EnumDisplaySettingsW")
		purego.RegisterLibFunc(&changeDisplaySettingsEx, handle, "ChangeDisplaySettingsExW")
	})
	return enumDisplayDevices != nil && enumDisplaySettings != nil && changeDisplaySettingsEx != nil
}

func wideString(chars []uint16) string {
	end := 0
	for end < len(chars) && chars[end] != 0 {
		end++
	}
	return syscall.UTF16ToString(chars[:end])
}

func currentDisplayMode(deviceName string) (devModeW, bool) {
	mode := devModeW{size: uint16(unsafe.Sizeof(devModeW{}))}
	name := utf16Ptr(deviceName)
	if name == nil {
		return mode, false
	}
	if enumDisplaySettings(name, enumCurrentSettings, &mode) == 0 {
		return mode, false
	}
	return mode, true
}

func displayMonitorName(adapterName, fallback string) string {
	monitor := displayDeviceW{cb: uint32(unsafe.Sizeof(displayDeviceW{}))}
	if enumDisplayDevices(utf16Ptr(adapterName), 0, &monitor, 0) != 0 {
		if name := strings.TrimSpace(wideString(monitor.deviceString[:])); name != "" {
			return name
		}
	}
	return fallback
}

func DisplayStatus() []map[string]any {
	if !ensureDisplayFns() {
		return []map[string]any{}
	}
	monitors := []map[string]any{}
	for index := uint32(0); index < 16; index++ {
		device := displayDeviceW{cb: uint32(unsafe.Sizeof(displayDeviceW{}))}
		if enumDisplayDevices(nil, index, &device, 0) == 0 {
			break
		}
		if device.stateFlags&displayDeviceAttachedToDesktop == 0 {
			continue
		}
		name := wideString(device.deviceName[:])
		mode, ok := currentDisplayMode(name)
		if !ok || mode.pelsWidth == 0 || mode.pelsHeight == 0 {
			continue
		}
		monitor := displayMonitorName(name, wideString(device.deviceString[:]))
		if strings.TrimSpace(monitor) == "" {
			monitor = name
		}
		monitors = append(monitors, map[string]any{
			"deviceName": name,
			"name":       monitor,
			"primary":    device.stateFlags&displayDevicePrimaryDevice != 0,
			"width":      int(mode.pelsWidth),
			"height":     int(mode.pelsHeight),
			"refresh":    int(mode.displayFrequency),
			"bits":       int(mode.bitsPerPel),
			"x":          int(mode.positionX),
			"y":          int(mode.positionY),
		})
	}
	return monitors
}

func DisplayModes(deviceName string) []map[string]any {
	if !ensureDisplayFns() || strings.TrimSpace(deviceName) == "" {
		return []map[string]any{}
	}
	name := utf16Ptr(deviceName)
	if name == nil {
		return []map[string]any{}
	}
	seen := map[string]bool{}
	modes := []map[string]any{}
	for index := uint32(0); index < 1000; index++ {
		mode := devModeW{size: uint16(unsafe.Sizeof(devModeW{}))}
		if enumDisplaySettings(name, index, &mode) == 0 {
			break
		}
		if mode.pelsWidth == 0 || mode.pelsHeight == 0 {
			continue
		}
		refresh := int(mode.displayFrequency)
		key := fmt.Sprintf("%dx%d@%d", mode.pelsWidth, mode.pelsHeight, refresh)
		if seen[key] {
			continue
		}
		seen[key] = true
		modes = append(modes, map[string]any{
			"width": int(mode.pelsWidth), "height": int(mode.pelsHeight),
			"refresh": refresh, "bits": int(mode.bitsPerPel),
		})
	}
	sort.SliceStable(modes, func(i, j int) bool {
		ai := modes[i]["width"].(int) * modes[i]["height"].(int)
		aj := modes[j]["width"].(int) * modes[j]["height"].(int)
		if ai != aj {
			return ai > aj
		}
		return modes[i]["refresh"].(int) > modes[j]["refresh"].(int)
	})
	return modes
}

func SetDisplayMode(deviceName string, width, height, refresh int) map[string]any {
	if !ensureDisplayFns() {
		return errorMap("Display settings are not available.")
	}
	if strings.TrimSpace(deviceName) == "" || width <= 0 || height <= 0 {
		return errorMap("Choose a resolution first.")
	}
	supported := false
	for _, mode := range DisplayModes(deviceName) {
		if mode["width"] == width && mode["height"] == height && (refresh == 0 || mode["refresh"] == refresh) {
			supported = true
			break
		}
	}
	if !supported {
		return errorMap("That resolution is not supported by this display.")
	}
	name := utf16Ptr(deviceName)
	mode, ok := currentDisplayMode(deviceName)
	if !ok {
		return errorMap("Windows could not read the current display mode.")
	}
	mode.pelsWidth = uint32(width)
	mode.pelsHeight = uint32(height)
	if refresh > 0 {
		mode.displayFrequency = uint32(refresh)
	}
	mode.fields = dmPelsWidth | dmPelsHeight | dmDisplayFrequency
	result := changeDisplaySettingsEx(name, &mode, 0, cdsUpdateRegistry, 0)
	if result != 0 {
		return errorMap(fmt.Sprintf("Windows rejected that mode (%d).", result))
	}
	return map[string]any{"ok": true, "monitors": DisplayStatus()}
}

func SetPrimaryDisplay(deviceName string) map[string]any {
	if !ensureDisplayFns() {
		return errorMap("Display settings are not available.")
	}
	list := DisplayStatus()
	target := map[string]any(nil)
	for _, monitor := range list {
		if monitor["deviceName"] == deviceName {
			target = monitor
			break
		}
	}
	if target == nil {
		return errorMap("That display is no longer connected.")
	}
	offsetX := -target["x"].(int)
	offsetY := -target["y"].(int)
	for _, monitor := range list {
		mode, ok := currentDisplayMode(monitor["deviceName"].(string))
		if !ok {
			continue
		}
		mode.positionX += int32(offsetX)
		mode.positionY += int32(offsetY)
		mode.fields = dmPosition
		changeDisplaySettingsEx(utf16Ptr(monitor["deviceName"].(string)), &mode, 0, cdsUpdateRegistry|cdsNoReset, 0)
	}
	result := changeDisplaySettingsEx(nil, nil, 0, 0, 0)
	if result != 0 {
		return errorMap(fmt.Sprintf("Windows rejected the new primary display (%d).", result))
	}
	return map[string]any{"ok": true, "monitors": DisplayStatus()}
}

const (
	brightnessReadScript = "(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness"
	brightnessSetScript  = "$v=[int]$env:NETSTAR_BRIGHTNESS; (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1).WmiSetBrightness(1,$v)"
)

func DisplayBrightness() map[string]any {
	res := runCmd(8*time.Second, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", brightnessReadScript)
	if !res.ok {
		return map[string]any{
			"supported": false, "percent": nil, "source": "",
			"error": "This display does not expose a brightness control.",
		}
	}
	value := strings.TrimSpace(res.stdout)
	if value == "" {
		return map[string]any{
			"supported": false, "percent": nil, "source": "",
			"error": "This display does not expose a brightness control.",
		}
	}
	percent := 0
	for _, ch := range value {
		if ch < '0' || ch > '9' {
			percent = -1
			break
		}
		percent = percent*10 + int(ch-'0')
	}
	if percent < 0 || percent > 100 {
		return map[string]any{
			"supported": false, "percent": nil, "source": "",
			"error": "This display does not expose a brightness control.",
		}
	}
	return map[string]any{"supported": true, "percent": percent, "source": "wmi"}
}

func SetDisplayBrightness(value float64) map[string]any {
	percent := int(clampPercent(value) + 0.5)
	res := runOutput(8*time.Second, "", []string{fmt.Sprintf("NETSTAR_BRIGHTNESS=%d", percent)},
		"powershell.exe", "-NoProfile", "-NonInteractive", "-Command", brightnessSetScript)
	if !res.ok {
		return errorMap("Windows could not change this panel’s brightness.")
	}
	current := DisplayBrightness()
	if supported, _ := current["supported"].(bool); !supported {
		return errorMap("Windows could not change this panel’s brightness.")
	}
	return map[string]any{"ok": true, "brightness": current}
}
