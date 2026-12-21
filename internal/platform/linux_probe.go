//go:build linux

package platform

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
)

// The Linux adapter keeps the window list portable and cheap: every process
// with an executable in /proc becomes one synthetic window entry, identified
// by its PID. Under X11 the foreground window's PID is read through Xlib's
// _NET_ACTIVE_WINDOW property and mapped to that entry. Under Wayland the
// foreground cannot be read; the process list still lets the owner machine
// keep the pad away from open emulators and guarded games.
type linuxX11 struct {
	display        unsafe.Pointer
	loaded         bool
	activeAtom     uintptr
	pidAtom        uintptr
	stateAtom      uintptr
	fullscreenAtom uintptr

	xInternAtom    func(unsafe.Pointer, string, int32) uintptr
	xDefaultRoot   func(unsafe.Pointer) uintptr
	xGetWindowProp func(unsafe.Pointer, uintptr, uintptr, int64, int64, int32, uintptr, *uintptr, *int32, *uintptr, *uintptr, *unsafe.Pointer) int32
	xFree          func(unsafe.Pointer)
}

var (
	linuxProbeOnce sync.Once
	linuxProbe     *linuxX11
	linuxProbeMu   sync.Mutex
)

func loadLinuxX11() *linuxX11 {
	linuxProbeOnce.Do(func() {
		probe := &linuxX11{}
		if !x11Session() {
			linuxProbe = probe
			return
		}
		x11, err := purego.Dlopen("libX11.so.6", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			linuxProbe = probe
			return
		}
		var xOpenDisplay func(string) unsafe.Pointer
		purego.RegisterLibFunc(&xOpenDisplay, x11, "XOpenDisplay")
		purego.RegisterLibFunc(&probe.xInternAtom, x11, "XInternAtom")
		purego.RegisterLibFunc(&probe.xDefaultRoot, x11, "XDefaultRootWindow")
		purego.RegisterLibFunc(&probe.xGetWindowProp, x11, "XGetWindowProperty")
		purego.RegisterLibFunc(&probe.xFree, x11, "XFree")
		probe.display = xOpenDisplay("")
		if probe.display != nil {
			probe.activeAtom = probe.xInternAtom(probe.display, "_NET_ACTIVE_WINDOW", 0)
			probe.pidAtom = probe.xInternAtom(probe.display, "_NET_WM_PID", 0)
			probe.stateAtom = probe.xInternAtom(probe.display, "_NET_WM_STATE", 0)
			probe.fullscreenAtom = probe.xInternAtom(probe.display, "_NET_WM_STATE_FULLSCREEN", 0)
		}
		probe.loaded = probe.display != nil && probe.activeAtom != 0
		linuxProbe = probe
	})
	return linuxProbe
}

// getProperty reads up to maxItems 32-bit values from a window property. Xlib
// returns format-32 data as an array of long, so each item is read as a
// uintptr with the low 32 bits holding the XID or atom.
func (l *linuxX11) getProperty(window, atom uintptr, maxItems int64) []uintptr {
	if l == nil || !l.loaded || window == 0 || atom == 0 {
		return nil
	}
	var actualType uintptr
	var actualFormat int32
	var nitems, bytesAfter uintptr
	var prop unsafe.Pointer
	result := l.xGetWindowProp(l.display, window, atom, 0, maxItems, 0, 0, &actualType, &actualFormat, &nitems, &bytesAfter, &prop)
	if result != 0 || prop == nil {
		if prop != nil {
			l.xFree(prop)
		}
		return nil
	}
	defer l.xFree(prop)
	if actualFormat != 32 || nitems == 0 {
		return nil
	}
	out := make([]uintptr, 0, nitems)
	stride := unsafe.Sizeof(uintptr(0))
	for i := uintptr(0); i < nitems; i++ {
		out = append(out, *(*uintptr)(unsafe.Add(prop, i*stride)))
	}
	return out
}

func (l *linuxX11) activeWindow() uintptr {
	if l == nil || !l.loaded || l.display == nil || l.activeAtom == 0 {
		return 0
	}
	root := l.xDefaultRoot(l.display)
	values := l.getProperty(root, l.activeAtom, 1)
	if len(values) == 0 {
		return 0
	}
	return values[0]
}

func (l *linuxX11) windowPID(window uintptr) int {
	values := l.getProperty(window, l.pidAtom, 1)
	if len(values) == 0 {
		return 0
	}
	return int(values[0])
}

func (l *linuxX11) activeWindowPID() int {
	return l.windowPID(l.activeWindow())
}

func linuxProcesses() []Window {
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return nil
	}
	out := make([]Window, 0, 64)
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		pid, err := strconv.Atoi(entry.Name())
		if err != nil || pid <= 0 {
			continue
		}
		exe, err := os.Readlink(filepath.Join("/proc", entry.Name(), "exe"))
		if err != nil || exe == "" {
			continue
		}
		exe = strings.TrimSuffix(exe, " (deleted)")
		process := filepath.Base(exe)
		out = append(out, Window{
			Handle:  strconv.Itoa(pid),
			PID:     pid,
			Exe:     exe,
			Process: process,
			Title:   process,
		})
	}
	return out
}

func snapshotWindows() Snapshot {
	linuxProbeMu.Lock()
	defer linuxProbeMu.Unlock()
	windows := linuxProcesses()
	if len(windows) == 0 {
		return Snapshot{OK: false}
	}
	foreground := ""
	if l := loadLinuxX11(); l != nil && l.loaded {
		if pid := l.activeWindowPID(); pid > 0 {
			foreground = strconv.Itoa(pid)
		}
	}
	return Snapshot{Windows: windows, Foreground: foreground, OK: true}
}

func foregroundExe() string {
	if !x11Session() {
		return ""
	}
	l := loadLinuxX11()
	if l == nil || !l.loaded {
		return ""
	}
	pid := l.activeWindowPID()
	if pid <= 0 {
		return ""
	}
	exe, err := os.Readlink(filepath.Join("/proc", strconv.Itoa(pid), "exe"))
	if err != nil {
		return ""
	}
	return strings.TrimSuffix(exe, " (deleted)")
}

func fullscreenAppInFront() bool {
	if !x11Session() {
		return false
	}
	l := loadLinuxX11()
	if l == nil || !l.loaded {
		return false
	}
	window := l.activeWindow()
	if window == 0 {
		return false
	}
	pid := l.windowPID(window)
	if pid <= 0 || pid == os.Getpid() {
		return false
	}
	if l.stateAtom == 0 || l.fullscreenAtom == 0 {
		return false
	}
	values := l.getProperty(window, l.stateAtom, 32)
	for _, atom := range values {
		if atom == l.fullscreenAtom {
			return true
		}
	}
	return false
}
