//go:build windows

package platform

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

const (
	windowGWLExStyle   = -20
	windowWSExToolWin  = 0x00000080
	windowWSExNoActive = 0x08000000
	windowDwmCloaked   = 14
	windowProcessQuery = 0x1000
	windowSMWidth      = 0
	windowSMHeight     = 1
)

var (
	procEnumWindows              = user32DLL.NewProc("EnumWindows")
	procIsWindowVisible          = user32DLL.NewProc("IsWindowVisible")
	procGetWindowTextLengthW     = user32DLL.NewProc("GetWindowTextLengthW")
	procGetWindowTextW           = user32DLL.NewProc("GetWindowTextW")
	procGetWindowLongPtrW        = user32DLL.NewProc("GetWindowLongPtrW")
	procGetWindowThreadProcessID = user32DLL.NewProc("GetWindowThreadProcessId")
	procGetForegroundWindow      = user32DLL.NewProc("GetForegroundWindow")
	procGetWindowRect            = user32DLL.NewProc("GetWindowRect")
	procIsZoomed                 = user32DLL.NewProc("IsZoomed")
	procGetClassNameW            = user32DLL.NewProc("GetClassNameW")
	procGetSystemMetrics         = user32DLL.NewProc("GetSystemMetrics")

	kernel32DLL               = syscall.NewLazyDLL("kernel32.dll")
	procOpenProcess           = kernel32DLL.NewProc("OpenProcess")
	procCloseHandle           = kernel32DLL.NewProc("CloseHandle")
	procQueryFullProcessNameW = kernel32DLL.NewProc("QueryFullProcessImageNameW")
	procGetTopWindow          = user32DLL.NewProc("GetTopWindow")
	procGetWindow             = user32DLL.NewProc("GetWindow")

	dwmapiDLL              = syscall.NewLazyDLL("dwmapi.dll")
	procDwmGetWindowAttrib = dwmapiDLL.NewProc("DwmGetWindowAttribute")

	probeMu sync.Mutex
)

type windowsRect struct {
	Left, Top, Right, Bottom int32
}

var shellWindowClasses = map[string]bool{
	"Progman":                               true,
	"WorkerW":                               true,
	"Shell_TrayWnd":                         true,
	"Shell_SecondaryTrayWnd":                true,
	"Windows.UI.Core.CoreWindow":            true,
	"ApplicationManager_DesktopShellWindow": true,
	"MultitaskingViewFrame":                 true,
}

var hiddenWindowProcesses = map[string]bool{
	"TextInputHost":  true,
	"SystemSettings": true,
}

func windowVisible(hwnd uintptr) bool {
	visible, _, _ := procIsWindowVisible.Call(hwnd)
	return visible != 0
}

func windowCloaked(hwnd uintptr) bool {
	if procDwmGetWindowAttrib.Find() != nil {
		return false
	}
	var cloaked int32
	result, _, _ := procDwmGetWindowAttrib.Call(hwnd, windowDwmCloaked, uintptr(unsafe.Pointer(&cloaked)), 4)
	return result == 0 && cloaked != 0
}

func windowStyle(hwnd uintptr) uintptr {
	index := int64(windowGWLExStyle)
	style, _, _ := procGetWindowLongPtrW.Call(hwnd, uintptr(index))
	return style
}

func windowTitle(hwnd uintptr) string {
	length, _, _ := procGetWindowTextLengthW.Call(hwnd)
	if length == 0 {
		return ""
	}
	buffer := make([]uint16, length+1)
	copied, _, _ := procGetWindowTextW.Call(hwnd, uintptr(unsafe.Pointer(&buffer[0])), uintptr(len(buffer)))
	if copied == 0 {
		return ""
	}
	return syscall.UTF16ToString(buffer[:copied])
}

func windowClassName(hwnd uintptr) string {
	buffer := make([]uint16, 256)
	length, _, _ := procGetClassNameW.Call(hwnd, uintptr(unsafe.Pointer(&buffer[0])), uintptr(len(buffer)))
	if length == 0 {
		return ""
	}
	return syscall.UTF16ToString(buffer[:length])
}

func windowPID(hwnd uintptr) uint32 {
	var pid uint32
	_, _, _ = procGetWindowThreadProcessID.Call(hwnd, uintptr(unsafe.Pointer(&pid)))
	return pid
}

func processExe(pid uint32) (string, string) {
	if pid == 0 {
		return "", ""
	}
	handle, _, _ := procOpenProcess.Call(windowProcessQuery, 0, uintptr(pid))
	if handle == 0 {
		return "", ""
	}
	defer procCloseHandle.Call(handle)
	buffer := make([]uint16, 32768)
	size := uint32(len(buffer))
	ok, _, _ := procQueryFullProcessNameW.Call(handle, 0, uintptr(unsafe.Pointer(&buffer[0])), uintptr(unsafe.Pointer(&size)))
	if ok == 0 || size == 0 {
		return "", ""
	}
	exe := syscall.UTF16ToString(buffer[:size])
	process := strings.TrimSuffix(filepath.Base(exe), filepath.Ext(exe))
	return exe, process
}

type enumState struct {
	windows []Window
}

// enumActive is the state the EnumWindows callback fills. EnumWindows is
// synchronous and probeMu serializes callers, so one slot is enough and the
// callback avoids turning an integer callback argument back into a pointer.
var enumActive *enumState

func windowsEnumProc(hwnd uintptr, _ uintptr) uintptr {
	state := enumActive
	if state == nil {
		return 1
	}
	if !windowVisible(hwnd) || windowCloaked(hwnd) {
		return 1
	}
	style := windowStyle(hwnd)
	if style&windowWSExToolWin != 0 {
		return 1
	}
	title := windowTitle(hwnd)
	if strings.TrimSpace(title) == "" {
		return 1
	}
	pid := windowPID(hwnd)
	exe, process := processExe(pid)
	if hiddenWindowProcesses[process] {
		return 1
	}
	if process == "ApplicationFrameHost" && title == "Settings" {
		return 1
	}
	if title == "Windows Input Experience" {
		return 1
	}
	state.windows = append(state.windows, Window{
		Handle:  strconv.FormatUint(uint64(hwnd), 10),
		PID:     int(pid),
		Exe:     exe,
		Process: process,
		Title:   title,
	})
	return 1
}

var enumWindowsCallback = syscall.NewCallback(windowsEnumProc)

func snapshotWindows() Snapshot {
	probeMu.Lock()
	defer probeMu.Unlock()

	state := &enumState{windows: make([]Window, 0, 32)}
	enumActive = state
	result, _, _ := procEnumWindows.Call(enumWindowsCallback, 0)
	enumActive = nil
	if result == 0 {
		return Snapshot{OK: false}
	}
	front, _, _ := procGetForegroundWindow.Call()
	foreground := ""
	if front != 0 {
		foreground = strconv.FormatUint(uint64(front), 10)
	}
	return Snapshot{Windows: state.windows, Foreground: foreground, OK: true}
}

func foregroundExe() string {
	front, _, _ := procGetForegroundWindow.Call()
	if front == 0 {
		return ""
	}
	exe, _ := processExe(windowPID(front))
	return exe
}

func windowCoversPrimary(hwnd uintptr) bool {
	zoomed, _, _ := procIsZoomed.Call(hwnd)
	if zoomed != 0 {
		return false
	}
	var rect windowsRect
	ok, _, _ := procGetWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&rect)))
	if ok == 0 {
		return false
	}
	width, _, _ := procGetSystemMetrics.Call(windowSMWidth)
	height, _, _ := procGetSystemMetrics.Call(windowSMHeight)
	const slack = 2
	return rect.Left <= slack && rect.Top <= slack &&
		int(rect.Right) >= int(width)-slack && int(rect.Bottom) >= int(height)-slack
}

func screenFillingWindow(self uint32) bool {
	hwnd, _, _ := procGetTopWindow.Call(0)
	for seen := 0; hwnd != 0 && seen < 400; seen++ {
		if windowPID(hwnd) != self && windowVisible(hwnd) && !windowCloaked(hwnd) &&
			windowStyle(hwnd)&windowWSExNoActive == 0 &&
			!shellWindowClasses[windowClassName(hwnd)] && windowCoversPrimary(hwnd) {
			return true
		}
		hwnd, _, _ = procGetWindow.Call(hwnd, 2)
	}
	return false
}

func fullscreenAppInFront() bool {
	self := uint32(os.Getpid())
	front, _, _ := procGetForegroundWindow.Call()
	// A hidden window, no window at all, or one of NetStar Launcher's own
	// windows: exclusive fullscreen frontends can leave Windows without a
	// foreground window, so the window filling the display is the answer.
	if front == 0 || !windowVisible(front) || windowPID(front) == self {
		return screenFillingWindow(self)
	}
	// The desktop and Windows' own surfaces cover the screen but do not ask
	// for room; an overlay that never takes focus is not an app either.
	if shellWindowClasses[windowClassName(front)] {
		return false
	}
	if windowStyle(front)&windowWSExNoActive != 0 {
		return false
	}
	return windowCoversPrimary(front)
}
