package pad

import (
	"errors"
	"fmt"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
	"structs"
)

// sdlGUID is SDL's 16-byte device GUID. SDL_GUIDToString prints it as 32 hex
// characters, which is what an emulator profile naming a controller by GUID
// expects.
type sdlGUID struct {
	_    structs.HostLayout
	Data [16]byte
}

// xusbReport is ViGEm's XUSB_REPORT (12 bytes, no padding).
type xusbReport struct {
	_             structs.HostLayout
	WButtons      uint16
	BLeftTrigger  uint8
	BRightTrigger uint8
	SThumbLX      int16
	SThumbLY      int16
	SThumbRX      int16
	SThumbRY      int16
}

func reportToXUSB(report Report) xusbReport {
	return xusbReport{
		WButtons:      report.WButtons,
		BLeftTrigger:  report.BLeftTrigger,
		BRightTrigger: report.BRightTrigger,
		SThumbLX:      report.SThumbLX,
		SThumbLY:      report.SThumbLY,
		SThumbRX:      report.SThumbRX,
		SThumbRY:      report.SThumbRY,
	}
}

// hidDeviceInfo mirrors hidapi's struct HID_DEVICE_INFO on 64-bit platforms.
type hidDeviceInfo struct {
	_                  structs.HostLayout
	Path               *byte
	VendorID           uint16
	ProductID          uint16
	SerialNumber       *uint16
	ReleaseNumber      uint16
	ManufacturerString *uint16
	ProductString      *uint16
	UsagePage          uint16
	Usage              uint16
	InterfaceNumber    int32
	Next               *hidDeviceInfo
}

type hidAPI struct {
	handle          uintptr
	init            func() int32
	enumerate       func(uint16, uint16) unsafe.Pointer
	freeEnumeration func(unsafe.Pointer)
	openPath        func(string) unsafe.Pointer
	getFeature      func(unsafe.Pointer, unsafe.Pointer, uintptr) int32
	write           func(unsafe.Pointer, unsafe.Pointer, uintptr) int32
	close           func(unsafe.Pointer)
	err             func(unsafe.Pointer) *byte
}

// nativeAPI holds the dynamically loaded SDL3, ViGEm and hidapi entry points.
type nativeAPI struct {
	vendorDir string

	sdlInit                      func(uint32) uint8
	sdlQuit                      func()
	sdlAddMappings               func(string) int32
	sdlGetGamepads               func(*int32) unsafe.Pointer
	sdlOpenGamepad               func(int32) unsafe.Pointer
	sdlCloseGamepad              func(unsafe.Pointer)
	sdlGetGamepadName            func(unsafe.Pointer) *byte
	sdlGetGamepadSerial          func(unsafe.Pointer) *byte
	sdlGetGamepadVendor          func(unsafe.Pointer) uint16
	sdlGetGamepadProduct         func(unsafe.Pointer) uint16
	sdlGetGamepadType            func(unsafe.Pointer) int32
	sdlGetGamepadAxis            func(unsafe.Pointer, int32) int16
	sdlGetGamepadButton          func(unsafe.Pointer, int32) uint8
	sdlGetGamepadConnectionState func(unsafe.Pointer) int32
	sdlGetGamepadPowerInfo       func(unsafe.Pointer, *int32, *int32) int32
	sdlGetGamepadJoystick        func(unsafe.Pointer) unsafe.Pointer
	sdlGetJoystickGUID           func(unsafe.Pointer) sdlGUID
	sdlGUIDToString              func(sdlGUID, *byte, int32)
	sdlGetNumGamepadTouchpads    func(unsafe.Pointer) int32
	sdlGetGamepadTouchpadFinger  func(unsafe.Pointer, int32, int32, *uint8, *float32, *float32, *float32) uint8
	sdlSetGamepadLED             func(unsafe.Pointer, uint8, uint8, uint8) uint8
	sdlSetHint                   func(string, string) uint8
	sdlUpdateJoysticks           func()
	sdlFree                      func(unsafe.Pointer)

	vigemAlloc            func() unsafe.Pointer
	vigemConnect          func(unsafe.Pointer) uint32
	vigemDisconnect       func(unsafe.Pointer)
	vigemFree             func(unsafe.Pointer)
	vigemTargetX360Alloc  func() unsafe.Pointer
	vigemTargetAdd        func(unsafe.Pointer, unsafe.Pointer) uint32
	vigemTargetRemove     func(unsafe.Pointer, unsafe.Pointer) uint32
	vigemTargetFree       func(unsafe.Pointer)
	vigemTargetX360Update func(unsafe.Pointer, unsafe.Pointer, xusbReport) uint32

	hidOnce sync.Once
	hid     *hidAPI
	hidErr  error
}

func registerRequired(fn any, handle uintptr, name string) error {
	sym, err := lookupSymbol(handle, name)
	if err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	purego.RegisterFunc(fn, sym)
	return nil
}

func registerOptional(fn any, handle uintptr, name string) bool {
	sym, err := lookupSymbol(handle, name)
	if err != nil || sym == 0 {
		return false
	}
	purego.RegisterFunc(fn, sym)
	return true
}

func newNativeAPI(vendorDir string) (*nativeAPI, error) {
	handle, err := openSDLLibrary(vendorDir)
	if err != nil {
		return nil, err
	}
	a := &nativeAPI{vendorDir: vendorDir}
	required := []struct {
		fn   any
		name string
	}{
		{&a.sdlInit, "SDL_Init"},
		{&a.sdlQuit, "SDL_Quit"},
		{&a.sdlAddMappings, "SDL_AddGamepadMappingsFromFile"},
		{&a.sdlGetGamepads, "SDL_GetGamepads"},
		{&a.sdlOpenGamepad, "SDL_OpenGamepad"},
		{&a.sdlCloseGamepad, "SDL_CloseGamepad"},
		{&a.sdlGetGamepadName, "SDL_GetGamepadName"},
		{&a.sdlGetGamepadSerial, "SDL_GetGamepadSerial"},
		{&a.sdlGetGamepadVendor, "SDL_GetGamepadVendor"},
		{&a.sdlGetGamepadProduct, "SDL_GetGamepadProduct"},
		{&a.sdlGetGamepadType, "SDL_GetGamepadType"},
		{&a.sdlGetGamepadAxis, "SDL_GetGamepadAxis"},
		{&a.sdlGetGamepadButton, "SDL_GetGamepadButton"},
		{&a.sdlGetGamepadConnectionState, "SDL_GetGamepadConnectionState"},
		{&a.sdlGetGamepadPowerInfo, "SDL_GetGamepadPowerInfo"},
		{&a.sdlGetGamepadJoystick, "SDL_GetGamepadJoystick"},
		{&a.sdlGetNumGamepadTouchpads, "SDL_GetNumGamepadTouchpads"},
		{&a.sdlGetGamepadTouchpadFinger, "SDL_GetGamepadTouchpadFinger"},
		{&a.sdlSetGamepadLED, "SDL_SetGamepadLED"},
		{&a.sdlSetHint, "SDL_SetHint"},
		{&a.sdlUpdateJoysticks, "SDL_UpdateJoysticks"},
		{&a.sdlFree, "SDL_free"},
	}
	for _, entry := range required {
		if err := registerRequired(entry.fn, handle, entry.name); err != nil {
			return nil, err
		}
	}
	registerOptional(&a.sdlGetJoystickGUID, handle, "SDL_GetJoystickGUID")
	registerOptional(&a.sdlGUIDToString, handle, "SDL_GUIDToString")
	if a.sdlGUIDToString == nil {
		a.sdlGetJoystickGUID = nil
	}
	if err := loadVigem(a, vendorDir); err != nil {
		return nil, err
	}
	return a, nil
}

func cString(ptr *byte) string {
	if ptr == nil {
		return ""
	}
	const max = 4096
	buf := make([]byte, 0, 32)
	for i := 0; i < max; i++ {
		b := *(*byte)(unsafe.Add(unsafe.Pointer(ptr), i))
		if b == 0 {
			break
		}
		buf = append(buf, b)
	}
	return string(buf)
}

func (a *nativeAPI) gamepadIDs() []int32 {
	var count int32
	list := a.sdlGetGamepads(&count)
	if list == nil || count <= 0 {
		if list != nil {
			a.sdlFree(list)
		}
		return nil
	}
	defer a.sdlFree(list)
	ids := make([]int32, int(count))
	copy(ids, unsafe.Slice((*int32)(list), int(count)))
	return ids
}

func (a *nativeAPI) guidOf(handle unsafe.Pointer) string {
	if a.sdlGetJoystickGUID == nil || a.sdlGUIDToString == nil {
		return ""
	}
	joystick := a.sdlGetGamepadJoystick(handle)
	if joystick == nil {
		return ""
	}
	guid := a.sdlGetJoystickGUID(joystick)
	var buffer [64]byte
	a.sdlGUIDToString(guid, &buffer[0], int32(len(buffer)))
	return cString(&buffer[0])
}

func (a *nativeAPI) hidAPI() (*hidAPI, error) {
	a.hidOnce.Do(func() {
		a.hid, a.hidErr = openHIDLibrary(a.vendorDir)
		if a.hidErr == nil {
			a.hid.init()
		}
	})
	if a.hidErr != nil {
		return nil, a.hidErr
	}
	return a.hid, nil
}

func (a *nativeAPI) hidError(device unsafe.Pointer) string {
	hid, err := a.hidAPI()
	if err != nil || hid.err == nil {
		return ""
	}
	return cString(hid.err(device))
}

var errNoVirtualPad = errors.New("the virtual pad is not available on this platform")
