//go:build windows

package system

import (
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

type comGUID struct {
	Data1 uint32
	Data2 uint16
	Data3 uint16
	Data4 [8]byte
}

var (
	ole32DLL             = windows.NewLazySystemDLL("ole32.dll")
	procCoInitialize     = ole32DLL.NewProc("CoInitializeEx")
	procCoUninitialize   = ole32DLL.NewProc("CoUninitialize")
	procCoCreate         = ole32DLL.NewProc("CoCreateInstance")
	procCoTaskMemFree    = ole32DLL.NewProc("CoTaskMemFree")
	procPropVariantClear = ole32DLL.NewProc("PropVariantClear")
)

// COM objects are kept as unsafe.Pointer values, not integers, so the virtual
// call pointer reads stay valid for the Go vet unsafeptr check.
func comCall(obj unsafe.Pointer, index int, args ...uintptr) uintptr {
	if obj == nil {
		return 0x80004003 // E_POINTER
	}
	vtbl := *(*unsafe.Pointer)(obj)
	fn := *(*uintptr)(unsafe.Add(vtbl, uintptr(index)*unsafe.Sizeof(uintptr(0))))
	callArgs := make([]uintptr, 0, len(args)+1)
	callArgs = append(callArgs, uintptr(obj))
	callArgs = append(callArgs, args...)
	r, _, _ := syscall.SyscallN(fn, callArgs...)
	return r
}

func comHR(r uintptr) int32 { return int32(uint32(r)) }

func comFailed(r uintptr) bool { return comHR(r) < 0 }

func comRelease(obj unsafe.Pointer) {
	if obj != nil {
		comCall(obj, 2)
	}
}

func comVtableEntry(obj unsafe.Pointer, index int) uintptr {
	if obj == nil {
		return 0
	}
	vtbl := *(*unsafe.Pointer)(obj)
	return *(*uintptr)(unsafe.Add(vtbl, uintptr(index)*unsafe.Sizeof(uintptr(0))))
}

// coCreate makes one COM object. Call inside withCOM.
func coCreate(clsid, iid comGUID) (unsafe.Pointer, uintptr) {
	var out unsafe.Pointer
	r, _, _ := procCoCreate.Call(
		uintptr(unsafe.Pointer(&clsid)), 0, 0x17,
		uintptr(unsafe.Pointer(&iid)), uintptr(unsafe.Pointer(&out)),
	)
	if comFailed(r) {
		return nil, r
	}
	return out, 0
}

// withCOM locks one OS thread around COM initialization, as COM objects
// belong to the apartment they were created in.
func withCOM(fn func() error) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	r, _, _ := procCoInitialize.Call(0, 0)
	hr := int32(uint32(r))
	initialized := hr >= 0
	if hr < 0 && uint32(hr) != 0x80010106 { // RPC_E_CHANGED_MODE is allowed
		return &comError{code: uint32(hr)}
	}
	defer func() {
		if initialized {
			procCoUninitialize.Call()
		}
	}()
	return fn()
}

type comError struct{ code uint32 }

func (e *comError) Error() string {
	return "COM error 0x" + hex32(e.code)
}

const hexDigits = "0123456789abcdef"

func hex32(v uint32) string {
	out := make([]byte, 8)
	for i := 7; i >= 0; i-- {
		out[i] = hexDigits[v&0xf]
		v >>= 4
	}
	return string(out)
}

func comFree(ptr unsafe.Pointer) {
	if ptr != nil {
		procCoTaskMemFree.Call(uintptr(ptr))
	}
}

func utf16Ptr(s string) *uint16 {
	p, err := syscall.UTF16PtrFromString(s)
	if err != nil {
		return nil
	}
	return p
}

func utf16At(ptr unsafe.Pointer) string {
	if ptr == nil {
		return ""
	}
	var chars []uint16
	for i := 0; i < 4096; i++ {
		ch := *(*uint16)(unsafe.Add(ptr, uintptr(i)*2))
		if ch == 0 {
			break
		}
		chars = append(chars, ch)
	}
	return syscall.UTF16ToString(chars)
}
