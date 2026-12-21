//go:build windows

package system

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/ebitengine/purego"
	"golang.org/x/sys/windows"
)

// Windows Bluetooth: the classic bthprops device API for the paired and
// discovered device list, and the Media Radio Manager COM object for the
// radio switch, ported from electron/bluetooth.js.

const (
	btRadioOff           = 0
	btRadioOn            = 1
	btRadioSwOff         = 4
	btRadioHwOff         = 5
	btRadioHwOnUncontrol = 3
)

var (
	clsidBluetoothMediaManager = comGUID{0xafd198ac, 0x5f30, 0x4e89, [8]byte{0xa7, 0x89, 0x5d, 0xdf, 0x60, 0xa6, 0x93, 0x66}}
	iidIMediaRadioManager      = comGUID{0x6cfdcab5, 0xfc47, 0x42a5, [8]byte{0x92, 0x41, 0x07, 0x4b, 0x58, 0x83, 0x0e, 0x73}}
)

var (
	bthprops       = windows.NewLazySystemDLL("bthprops.cpl")
	btFindFirst    func(params *btSearchParams, info *btDeviceInfo) uintptr
	btFindNext     func(handle uintptr, info *btDeviceInfo) int32
	btFindClose    func(handle uintptr) int32
	btRemove       func(address *uint64) uint32
	btAuthenticate func(parent uintptr, radio uintptr, info *btDeviceInfo, passkey *uint16, length uint32) uint32
)

type btSearchParams struct {
	size           uint32
	returnAuth     int32
	returnRemember int32
	returnUnknown  int32
	returnConnect  int32
	issueInquiry   int32
	timeoutMult    uint8
	_              [7]byte
	radio          uintptr
}

type btSystemTime struct {
	year, month, dayOfWeek, day, hour, minute, second, milliseconds uint16
}

type btDeviceInfo struct {
	size          uint32
	_             uint32
	address       uint64
	classOfDevice uint32
	connected     int32
	remembered    int32
	authenticated int32
	lastSeen      btSystemTime
	lastUsed      btSystemTime
	name          [248]uint16
}

var btFnsLoaded bool

func ensureBluetoothFns() bool {
	if btFnsLoaded {
		return btFindFirst != nil
	}
	btFnsLoaded = true
	if err := bthprops.Load(); err != nil {
		return false
	}
	handle := bthprops.Handle()
	purego.RegisterLibFunc(&btFindFirst, handle, "BluetoothFindFirstDevice")
	purego.RegisterLibFunc(&btFindNext, handle, "BluetoothFindNextDevice")
	purego.RegisterLibFunc(&btFindClose, handle, "BluetoothFindDeviceClose")
	purego.RegisterLibFunc(&btRemove, handle, "BluetoothRemoveDevice")
	purego.RegisterLibFunc(&btAuthenticate, handle, "BluetoothAuthenticateDevice")
	return btFindFirst != nil
}

func btInfoName(info *btDeviceInfo) string {
	end := 0
	for end < len(info.name) && info.name[end] != 0 {
		end++
	}
	return syscall.UTF16ToString(info.name[:end])
}

func btAddressString(address uint64) string {
	// The address is stored in the low 48 bits, most significant byte first
	// in the name, so format the integer as twelve hex digits.
	return fmt.Sprintf("%012X", address&0xFFFFFFFFFFFF)
}

func btParseAddress(id string) (uint64, bool) {
	clean := strings.ReplaceAll(strings.TrimSpace(id), ":", "")
	clean = strings.ReplaceAll(clean, "-", "")
	if len(clean) != 12 {
		return 0, false
	}
	value, err := strconv.ParseUint(clean, 16, 64)
	if err != nil {
		return 0, false
	}
	return value, true
}

func btDevices(discover bool) []map[string]any {
	if !ensureBluetoothFns() {
		return []map[string]any{}
	}
	params := btSearchParams{
		size:           uint32(unsafe.Sizeof(btSearchParams{})),
		returnAuth:     1,
		returnRemember: 1,
		returnUnknown:  1,
		returnConnect:  1,
	}
	if discover {
		params.returnAuth = 0
		params.returnRemember = 0
		params.returnUnknown = 1
		params.returnConnect = 0
		params.issueInquiry = 1
		params.timeoutMult = 2
	}
	info := btDeviceInfo{size: uint32(unsafe.Sizeof(btDeviceInfo{}))}
	handle := btFindFirst(&params, &info)
	if handle == 0 {
		return []map[string]any{}
	}
	defer btFindClose(handle)
	devices := []map[string]any{}
	for {
		id := btAddressString(info.address)
		name := strings.TrimSpace(btInfoName(&info))
		if name == "" {
			name = id
		}
		if id != "000000000000" {
			devices = append(devices, map[string]any{
				"id": id, "name": name,
				"connected":  info.connected != 0,
				"remembered": info.remembered != 0,
			})
		}
		if btFindNext(handle, &info) == 0 {
			break
		}
	}
	sort.SliceStable(devices, func(i, j int) bool {
		return devices[i]["id"].(string) < devices[j]["id"].(string)
	})
	return devices
}

func btRadioState() (available, on bool, state int32, disabled bool, errText string) {
	var resultErr string
	runErr := withCOM(func() error {
		manager, hr := coCreate(clsidBluetoothMediaManager, iidIMediaRadioManager)
		if manager == nil {
			resultErr = fmt.Sprintf("Bluetooth radio manager is unavailable (0x%08x).", uint32(hr))
			return &comError{code: uint32(hr)}
		}
		defer comRelease(manager)
		var collection unsafe.Pointer
		if comFailed(comCall(manager, 3, uintptr(unsafe.Pointer(&collection)))) || collection == nil {
			resultErr = "Bluetooth radio could not be queried."
			return &comError{code: 0x80004005}
		}
		defer comRelease(collection)
		var count uint32
		comCall(collection, 3, uintptr(unsafe.Pointer(&count)))
		if count == 0 {
			resultErr = "No Bluetooth radio found."
			return &comError{code: 0x80070490}
		}
		for i := uint32(0); i < count; i++ {
			var instance unsafe.Pointer
			if comFailed(comCall(collection, 4, uintptr(i), uintptr(unsafe.Pointer(&instance)))) || instance == nil {
				continue
			}
			var st int32
			if !comFailed(comCall(instance, 6, uintptr(unsafe.Pointer(&st)))) {
				state = st
				available = true
			}
			comRelease(instance)
			break
		}
		return nil
	})
	if runErr != nil && resultErr == "" {
		resultErr = "Bluetooth is not available."
	}
	on = state == btRadioOn || state == btRadioHwOnUncontrol
	disabled = state == btRadioHwOff
	return available, on, state, disabled, resultErr
}

func BluetoothStatus() map[string]any {
	available, on, state, disabled, errText := btRadioState()
	if !available {
		return map[string]any{
			"available": false, "on": false, "state": state, "devices": []map[string]any{},
			"error": errText,
		}
	}
	devices := btDevices(false)
	return map[string]any{
		"available": true, "on": on, "state": state, "disabled": disabled,
		"devices": devices, "error": "",
	}
}

func DiscoverBluetooth() map[string]any {
	status := BluetoothStatus()
	if available, _ := status["available"].(bool); !available {
		return map[string]any{"ok": false, "status": status, "devices": []map[string]any{}, "error": "No Bluetooth radio found."}
	}
	if on, _ := status["on"].(bool); !on {
		return map[string]any{"ok": false, "status": status, "devices": status["devices"], "error": "Turn Bluetooth on to find devices."}
	}
	devices := btDevices(true)
	// Merge the discovered devices into the status device list.
	seen := map[string]bool{}
	merged := make([]map[string]any, 0, len(devices))
	for _, device := range devices {
		seen[device["id"].(string)] = true
		merged = append(merged, device)
	}
	if existing, ok := status["devices"].([]map[string]any); ok {
		for _, device := range existing {
			if !seen[device["id"].(string)] {
				merged = append(merged, device)
			}
		}
	}
	sort.SliceStable(merged, func(i, j int) bool {
		return merged[i]["id"].(string) < merged[j]["id"].(string)
	})
	return map[string]any{"ok": true, "status": status, "devices": merged}
}

func SetBluetoothRadio(on bool) map[string]any {
	target := int32(btRadioSwOff)
	if on {
		target = btRadioOn
	}
	var resultHr uint32
	err := withCOM(func() error {
		manager, hr := coCreate(clsidBluetoothMediaManager, iidIMediaRadioManager)
		if manager == nil {
			resultHr = uint32(hr)
			return &comError{code: uint32(hr)}
		}
		defer comRelease(manager)
		var collection unsafe.Pointer
		if comFailed(comCall(manager, 3, uintptr(unsafe.Pointer(&collection)))) || collection == nil {
			resultHr = 0x80004005
			return &comError{code: resultHr}
		}
		defer comRelease(collection)
		var count uint32
		comCall(collection, 3, uintptr(unsafe.Pointer(&count)))
		changed := false
		for i := uint32(0); i < count; i++ {
			var instance unsafe.Pointer
			if comFailed(comCall(collection, 4, uintptr(i), uintptr(unsafe.Pointer(&instance)))) || instance == nil {
				continue
			}
			r := comCall(instance, 7, uintptr(target), 5)
			comRelease(instance)
			if !comFailed(r) {
				changed = true
				break
			}
			resultHr = uint32(r)
		}
		if !changed {
			if resultHr == 0 {
				resultHr = 0x80004005
			}
			return &comError{code: resultHr}
		}
		return nil
	})
	if err != nil {
		status := BluetoothStatus()
		if disabled, _ := status["disabled"].(bool); disabled {
			return map[string]any{
				"ok":     false,
				"error":  "Bluetooth is switched off by a hardware switch or airplane mode, so Windows will not turn it on.",
				"status": status,
			}
		}
		code := resultHr
		if code == 0 {
			code = 0x80004005
		}
		return map[string]any{
			"ok":     false,
			"error":  fmt.Sprintf("Windows rejected the Bluetooth radio change (0x%08x).", code),
			"status": status,
		}
	}
	time.Sleep(500 * time.Millisecond)
	return map[string]any{"ok": true, "status": BluetoothStatus()}
}

func PairBluetooth(id string) map[string]any {
	address, ok := btParseAddress(id)
	if !ok {
		return errorMap("That is not a Bluetooth device address.")
	}
	if !ensureBluetoothFns() || btAuthenticate == nil {
		return errorMap("The Bluetooth pairing API is not available.")
	}
	info := btDeviceInfo{size: uint32(unsafe.Sizeof(btDeviceInfo{}))}
	info.address = address
	code := btAuthenticate(0, 0, &info, nil, 0)
	if code != 0 {
		return map[string]any{
			"ok":     false,
			"error":  fmt.Sprintf("Windows could not pair that device (error %d).", code),
			"status": BluetoothStatus(),
		}
	}
	return map[string]any{"ok": true, "status": BluetoothStatus()}
}

func UnpairBluetooth(id string) map[string]any {
	address, ok := btParseAddress(id)
	if !ok {
		return errorMap("That is not a Bluetooth device address.")
	}
	if !ensureBluetoothFns() || btRemove == nil {
		return errorMap("The Bluetooth device API is not available.")
	}
	value := uint64(address)
	code := btRemove(&value)
	if code != 0 {
		return map[string]any{
			"ok":     false,
			"error":  fmt.Sprintf("Windows could not remove that device (error %d).", code),
			"status": BluetoothStatus(),
		}
	}
	return map[string]any{"ok": true, "status": BluetoothStatus()}
}
