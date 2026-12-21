//go:build darwin

package platform

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
	"structs"
)

type cgRect struct {
	_ structs.HostLayout
	X float64
	Y float64
	W float64
	H float64
}

type cgWindowInfo struct {
	Number uint64
	PID    int
	Layer  int
	Bounds cgRect
	Title  string
}

type darwinCG struct {
	once   sync.Once
	loaded bool

	listInfo      func(uint32, uint32) unsafe.Pointer
	displayBounds func(uint32) cgRect
	mainDisplay   func() uint32

	cfArrayCount func(unsafe.Pointer) int64
	cfArrayValue func(unsafe.Pointer, int64) unsafe.Pointer
	cfDictValue  func(unsafe.Pointer, unsafe.Pointer) unsafe.Pointer
	cfStringMake func(unsafe.Pointer, string, uint32) unsafe.Pointer
	cfStringCStr func(unsafe.Pointer, *byte, int64, uint32) uint8
	cfNumberGet  func(unsafe.Pointer, int32, unsafe.Pointer) uint8
	cfRelease    func(unsafe.Pointer)

	frameKey     unsafe.Pointer
	numberKey    unsafe.Pointer
	pidKey       unsafe.Pointer
	layerKey     unsafe.Pointer
	nameKey      unsafe.Pointer
	titleKey     unsafe.Pointer
	utf8Encoding uint32
}

var darwinProbe darwinCG

func loadDarwinCG() *darwinCG {
	darwinProbe.once.Do(func() {
		cg, err := purego.Dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}
		cf, err := purego.Dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}
		purego.RegisterLibFunc(&darwinProbe.listInfo, cg, "CGWindowListCopyWindowInfo")
		purego.RegisterLibFunc(&darwinProbe.displayBounds, cg, "CGDisplayBounds")
		purego.RegisterLibFunc(&darwinProbe.mainDisplay, cg, "CGMainDisplayID")
		purego.RegisterLibFunc(&darwinProbe.cfArrayCount, cf, "CFArrayGetCount")
		purego.RegisterLibFunc(&darwinProbe.cfArrayValue, cf, "CFArrayGetValueAtIndex")
		purego.RegisterLibFunc(&darwinProbe.cfDictValue, cf, "CFDictionaryGetValue")
		purego.RegisterLibFunc(&darwinProbe.cfStringMake, cf, "CFStringCreateWithCString")
		purego.RegisterLibFunc(&darwinProbe.cfStringCStr, cf, "CFStringGetCString")
		purego.RegisterLibFunc(&darwinProbe.cfNumberGet, cf, "CFNumberGetValue")
		purego.RegisterLibFunc(&darwinProbe.cfRelease, cf, "CFRelease")
		darwinProbe.utf8Encoding = 0x08000100 // kCFStringEncodingUTF8
		makeKey := func(name string) unsafe.Pointer {
			return darwinProbe.cfStringMake(nil, name, darwinProbe.utf8Encoding)
		}
		darwinProbe.frameKey = makeKey("kCGWindowBounds")
		darwinProbe.numberKey = makeKey("kCGWindowNumber")
		darwinProbe.pidKey = makeKey("kCGWindowOwnerPID")
		darwinProbe.layerKey = makeKey("kCGWindowLayer")
		darwinProbe.nameKey = makeKey("kCGWindowOwnerName")
		darwinProbe.titleKey = makeKey("kCGWindowName")
		darwinProbe.loaded = darwinProbe.frameKey != nil && darwinProbe.pidKey != nil
	})
	return &darwinProbe
}

func (cg *darwinCG) numberValue(dict unsafe.Pointer, key unsafe.Pointer) (int64, bool) {
	if key == nil {
		return 0, false
	}
	value := cg.cfDictValue(dict, key)
	if value == nil {
		return 0, false
	}
	var out int64
	if cg.cfNumberGet(value, 4, unsafe.Pointer(&out)) == 0 { // kCFNumberSInt64Type
		return 0, false
	}
	return out, true
}

func (cg *darwinCG) stringValue(dict unsafe.Pointer, key unsafe.Pointer) string {
	if key == nil {
		return ""
	}
	value := cg.cfDictValue(dict, key)
	if value == nil {
		return ""
	}
	buf := make([]byte, 512)
	if cg.cfStringCStr(value, &buf[0], int64(len(buf)), cg.utf8Encoding) == 0 {
		return ""
	}
	end := 0
	for end < len(buf) && buf[end] != 0 {
		end++
	}
	return string(buf[:end])
}

func (cg *darwinCG) rectValue(dict unsafe.Pointer, key unsafe.Pointer) cgRect {
	if key == nil {
		return cgRect{}
	}
	value := cg.cfDictValue(dict, key)
	if value == nil {
		return cgRect{}
	}
	// kCGWindowBounds is a CFDictionary with X, Y, Width, Height numbers.
	// CFDictionaryGetValue with short string keys needs CFString keys; the
	// constant keys are fixed, so create them once per call is avoidable by
	// asking CoreGraphics for the bounds through the window list dictionary:
	// on current macOS the value itself is a CFDictionary whose keys are the
	// short names. Build those keys through small cached strings below.
	rect := cgRect{}
	for _, item := range []struct {
		name string
		dest *float64
	}{
		{"X", &rect.X}, {"Y", &rect.Y}, {"Width", &rect.W}, {"Height", &rect.H},
	} {
		keyString := cg.cfStringMake(nil, item.name, cg.utf8Encoding)
		if keyString == nil {
			continue
		}
		entry := cg.cfDictValue(value, keyString)
		cg.cfRelease(keyString)
		if entry == nil {
			continue
		}
		var number float64
		if cg.cfNumberGet(entry, 13, unsafe.Pointer(&number)) != 0 { // kCFNumberDoubleType
			*item.dest = number
		}
	}
	return rect
}

// windowInfo returns on-screen normal application windows, front to back.
func (cg *darwinCG) windowInfo() []cgWindowInfo {
	if cg == nil || !cg.loaded {
		return nil
	}
	// kCGWindowListOptionOnScreenOnly (1<<0) | kCGWindowListExcludeDesktopElements (1<<4)
	array := cg.listInfo(1|16, 0)
	if array == nil {
		return nil
	}
	defer cg.cfRelease(array)
	count := cg.cfArrayCount(array)
	out := make([]cgWindowInfo, 0, count)
	for i := int64(0); i < count; i++ {
		dict := cg.cfArrayValue(array, i)
		if dict == nil {
			continue
		}
		layer, _ := cg.numberValue(dict, cg.layerKey)
		if layer != 0 {
			continue
		}
		pid, ok := cg.numberValue(dict, cg.pidKey)
		if !ok || pid <= 0 {
			continue
		}
		number, _ := cg.numberValue(dict, cg.numberKey)
		title := cg.stringValue(dict, cg.titleKey)
		if title == "" {
			title = cg.stringValue(dict, cg.nameKey)
		}
		out = append(out, cgWindowInfo{
			Number: uint64(number),
			PID:    int(pid),
			Layer:  int(layer),
			Bounds: cg.rectValue(dict, cg.frameKey),
			Title:  title,
		})
	}
	return out
}

func darwinProcesses() map[int]string {
	out := map[int]string{}
	cmd := exec.Command("ps", "-axww", "-o", "pid=,comm=")
	raw, err := cmd.Output()
	if err != nil {
		return out
	}
	for _, line := range strings.Split(string(raw), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		space := strings.IndexAny(line, " \t")
		if space < 0 {
			continue
		}
		pid, err := strconv.Atoi(line[:space])
		if err != nil || pid <= 0 {
			continue
		}
		comm := strings.TrimSpace(line[space+1:])
		if comm != "" {
			out[pid] = comm
		}
	}
	return out
}

func darwinSyntheticWindows(procs map[int]string) []Window {
	out := make([]Window, 0, len(procs))
	for pid, exe := range procs {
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
	cg := loadDarwinCG()
	procs := darwinProcesses()
	windows := cg.windowInfo()
	if len(windows) == 0 {
		list := darwinSyntheticWindows(procs)
		if len(list) == 0 {
			return Snapshot{OK: false}
		}
		return Snapshot{Windows: list, Foreground: "", OK: true}
	}
	out := make([]Window, 0, len(windows))
	foreground := ""
	for _, info := range windows {
		exe := procs[info.PID]
		process := filepath.Base(exe)
		handle := strconv.FormatUint(info.Number, 10)
		if foreground == "" {
			foreground = handle
		}
		out = append(out, Window{
			Handle:  handle,
			PID:     info.PID,
			Exe:     exe,
			Process: process,
			Title:   info.Title,
		})
	}
	if len(out) == 0 {
		return Snapshot{OK: false}
	}
	return Snapshot{Windows: out, Foreground: foreground, OK: true}
}

func foregroundExe() string {
	info := loadDarwinCG().windowInfo()
	if len(info) == 0 {
		return ""
	}
	return darwinProcesses()[info[0].PID]
}

func fullscreenAppInFront() bool {
	cg := loadDarwinCG()
	info := cg.windowInfo()
	if len(info) == 0 {
		return false
	}
	front := info[0]
	if front.PID == os.Getpid() {
		return false
	}
	if cg.mainDisplay == nil || cg.displayBounds == nil {
		return false
	}
	display := cg.displayBounds(cg.mainDisplay())
	const slack = 2
	bounds := front.Bounds
	return bounds.X <= display.X+slack &&
		bounds.Y <= display.Y+slack &&
		bounds.X+bounds.W >= display.X+display.W-slack &&
		bounds.Y+bounds.H >= display.Y+display.H-slack
}
