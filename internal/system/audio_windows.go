//go:build windows

package system

import (
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
)

// Windows Core Audio through COM, ported from electron/audio.js. Only the
// default endpoint volume and device list are needed by the page.

var (
	clsidMMDeviceEnumerator = comGUID{0xbcde0395, 0xe52f, 0x467c, [8]byte{0x8e, 0x3d, 0xc4, 0x57, 0x92, 0x91, 0x69, 0x2e}}
	iidIMMDeviceEnumerator  = comGUID{0xa95664d2, 0x9614, 0x4f35, [8]byte{0xa7, 0x46, 0xde, 0x8d, 0xb6, 0x36, 0x17, 0xe6}}
	iidIAudioEndpointVolume = comGUID{0x5cdf2c82, 0x841e, 0x4546, [8]byte{0x97, 0x22, 0x0c, 0xf7, 0x40, 0x78, 0x22, 0x9a}}
	clsidPolicyConfigClient = comGUID{0x870af99c, 0x171d, 0x4f9e, [8]byte{0xaf, 0x0d, 0xe6, 0x3d, 0xf4, 0x0c, 0x2b, 0xc9}}
	iidIPolicyConfig        = comGUID{0xf8679f50, 0x850a, 0x41cf, [8]byte{0x9c, 0x72, 0x43, 0x0f, 0x29, 0x02, 0x90, 0xc8}}
	pkeyFriendlyName        = struct {
		fmtid comGUID
		pid   uint32
	}{comGUID{0xa45c254e, 0xdf1c, 0x4efd, [8]byte{0x80, 0x20, 0x67, 0xd1, 0x46, 0xa8, 0x50, 0xe0}}, 14}
)

type audioPropVariant struct {
	vt    uint16
	w1    uint16
	w2    uint16
	w3    uint16
	data  unsafe.Pointer
	data2 unsafe.Pointer
}

var (
	audioFnsOnce sync.Once
	audioGetVol  func(uintptr, *float32) uint32
	audioSetVol  func(uintptr, float32, uintptr) uint32
)

func registerAudioFns(volumeObj unsafe.Pointer) {
	audioFnsOnce.Do(func() {
		purego.RegisterFunc(&audioGetVol, comVtableEntry(volumeObj, 9))
		purego.RegisterFunc(&audioSetVol, comVtableEntry(volumeObj, 7))
	})
}

func mmEnumerator() (unsafe.Pointer, error) {
	obj, hr := coCreate(clsidMMDeviceEnumerator, iidIMMDeviceEnumerator)
	if obj == nil {
		return nil, &comError{code: uint32(hr)}
	}
	return obj, nil
}

func audioDeviceID(device unsafe.Pointer) string {
	var out unsafe.Pointer
	if comFailed(comCall(device, 5, uintptr(unsafe.Pointer(&out)))) || out == nil {
		return ""
	}
	id := utf16At(out)
	comFree(out)
	return id
}

func audioFriendlyName(device unsafe.Pointer) string {
	var store unsafe.Pointer
	if comFailed(comCall(device, 4, 0, uintptr(unsafe.Pointer(&store)))) || store == nil {
		return "Unknown device"
	}
	defer comRelease(store)
	value := audioPropVariant{}
	key := pkeyFriendlyName
	name := ""
	if !comFailed(comCall(store, 5, uintptr(unsafe.Pointer(&key)), uintptr(unsafe.Pointer(&value)))) {
		if value.vt == 31 && value.data != nil { // VT_LPWSTR
			name = utf16At(value.data)
		}
		procPropVariantClear.Call(uintptr(unsafe.Pointer(&value)))
	}
	if name == "" {
		name = "Unknown device"
	}
	return name
}

func audioDefaultDevice(en unsafe.Pointer, flow int32) unsafe.Pointer {
	var device unsafe.Pointer
	if comFailed(comCall(en, 4, uintptr(flow), 0, uintptr(unsafe.Pointer(&device)))) {
		return nil
	}
	return device
}

func audioEndpointVolume(flow int32) (unsafe.Pointer, error) {
	en, err := mmEnumerator()
	if err != nil {
		return nil, err
	}
	defer comRelease(en)
	device := audioDefaultDevice(en, flow)
	if device == nil {
		return nil, &comError{code: 0x80070490} // no default endpoint
	}
	defer comRelease(device)
	var volume unsafe.Pointer
	if comFailed(comCall(device, 3, uintptr(unsafe.Pointer(&iidIAudioEndpointVolume)), 0x17, 0, uintptr(unsafe.Pointer(&volume)))) || volume == nil {
		return nil, &comError{code: 0x80004005}
	}
	return volume, nil
}

func audioSideStatus(flow int32) map[string]any {
	side := map[string]any{
		"devices": []map[string]any{}, "level": 0.0, "mute": false,
	}
	en, err := mmEnumerator()
	if err != nil {
		return side
	}
	defaultID := ""
	if def := audioDefaultDevice(en, flow); def != nil {
		defaultID = audioDeviceID(def)
		comRelease(def)
	}
	var collection unsafe.Pointer
	if comFailed(comCall(en, 3, uintptr(flow), 1, uintptr(unsafe.Pointer(&collection)))) || collection == nil {
		comRelease(en)
		return side
	}
	var count uint32
	comCall(collection, 3, uintptr(unsafe.Pointer(&count)))
	devices := make([]map[string]any, 0, count)
	for i := uint32(0); i < count; i++ {
		var device unsafe.Pointer
		if comFailed(comCall(collection, 4, uintptr(i), uintptr(unsafe.Pointer(&device)))) || device == nil {
			continue
		}
		id := audioDeviceID(device)
		name := audioFriendlyName(device)
		comRelease(device)
		if id == "" {
			continue
		}
		devices = append(devices, map[string]any{
			"id": id, "name": name, "default": defaultID != "" && id == defaultID,
		})
	}
	comRelease(collection)
	comRelease(en)
	side["devices"] = devices
	if volume, err := audioEndpointVolume(flow); err == nil && volume != nil {
		registerAudioFns(volume)
		var level float32
		if audioGetVol != nil && audioGetVol(uintptr(volume), &level) == 0 {
			side["level"] = float64(level)
		}
		var mute int32
		if !comFailed(comCall(volume, 15, uintptr(unsafe.Pointer(&mute)))) {
			side["mute"] = mute != 0
		}
		comRelease(volume)
	}
	return side
}

func AudioStatus() map[string]any {
	var status map[string]any
	err := withCOM(func() error {
		status = map[string]any{
			"ok":     true,
			"output": audioSideStatus(0),
			"input":  audioSideStatus(1),
		}
		return nil
	})
	if err != nil {
		return map[string]any{
			"ok": false, "error": "Core Audio could not be read (" + err.Error() + ").",
			"output": map[string]any{"devices": []map[string]any{}, "level": 0.0, "mute": false},
			"input":  map[string]any{"devices": []map[string]any{}, "level": 0.0, "mute": false},
		}
	}
	return status
}

func AudioLevel(flow int) map[string]any {
	result := map[string]any{"ok": false, "level": 0.0, "mute": false}
	err := withCOM(func() error {
		volume, err := audioEndpointVolume(int32(flow))
		if err != nil {
			return err
		}
		defer comRelease(volume)
		registerAudioFns(volume)
		var level float32
		if audioGetVol != nil && audioGetVol(uintptr(volume), &level) == 0 {
			result["level"] = float64(level)
			result["ok"] = true
		}
		var mute int32
		if !comFailed(comCall(volume, 15, uintptr(unsafe.Pointer(&mute)))) {
			result["mute"] = mute != 0
		}
		return nil
	})
	if err != nil {
		result["error"] = "Core Audio is not available."
	}
	return result
}

func audioVolumeResult(flow int) map[string]any {
	if flow != 0 && flow != 1 {
		return errorMap("That audio direction is not known.")
	}
	status := AudioStatus()
	if ok, _ := status["ok"].(bool); !ok {
		return map[string]any{"ok": false, "error": status["error"]}
	}
	return map[string]any{"ok": true, "status": status}
}

func SetAudioDefault(flow int, id string) map[string]any {
	if flow != 0 && flow != 1 {
		return errorMap("That audio direction is not known.")
	}
	err := withCOM(func() error {
		policy, hr := coCreate(clsidPolicyConfigClient, iidIPolicyConfig)
		if policy == nil {
			return &comError{code: uint32(hr)}
		}
		defer comRelease(policy)
		wide := utf16Ptr(id)
		if wide == nil {
			return &comError{code: 0x80070057}
		}
		for role := uintptr(0); role <= 2; role++ {
			if comFailed(comCall(policy, 13, uintptr(unsafe.Pointer(wide)), role)) {
				return &comError{code: 0x80004005}
			}
		}
		return nil
	})
	if err != nil {
		return errorMap("Windows did not switch to that device (" + err.Error() + ").")
	}
	return audioVolumeResult(flow)
}

func SetAudioVolume(flow int, value float64) map[string]any {
	if flow != 0 && flow != 1 {
		return errorMap("That audio direction is not known.")
	}
	level := float32(clampPercent(value*100) / 100)
	err := withCOM(func() error {
		volume, err := audioEndpointVolume(int32(flow))
		if err != nil {
			return err
		}
		defer comRelease(volume)
		registerAudioFns(volume)
		if audioSetVol == nil || audioSetVol(uintptr(volume), level, 0) != 0 {
			return &comError{code: 0x80004005}
		}
		return nil
	})
	if err != nil {
		return errorMap("Windows did not change that volume (" + err.Error() + ").")
	}
	return audioVolumeResult(flow)
}

func SetAudioMute(flow int, mute bool) map[string]any {
	if flow != 0 && flow != 1 {
		return errorMap("That audio direction is not known.")
	}
	err := withCOM(func() error {
		volume, err := audioEndpointVolume(int32(flow))
		if err != nil {
			return err
		}
		defer comRelease(volume)
		target := uintptr(0)
		if mute {
			target = 1
		}
		if comFailed(comCall(volume, 14, target, 0)) {
			return &comError{code: 0x80004005}
		}
		return nil
	})
	if err != nil {
		return errorMap("Windows did not change the mute state (" + err.Error() + ").")
	}
	return audioVolumeResult(flow)
}
