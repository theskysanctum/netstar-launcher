//go:build darwin

package system

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/ebitengine/purego"
)

// macOS displays through CoreGraphics display modes. Changing the primary
// display and brightness are not provided by CoreGraphics, so those
// capabilities are false.

var (
	darwinDisplayOnce   sync.Once
	darwinDisplayOK     bool
	cgGetActiveDisplays func(max uint32, displays *uint32, count *uint32) int32
	cgMainDisplayID     func() uint32
	cgPixelsWide        func(display uint32) uintptr
	cgPixelsHigh        func(display uint32) uintptr
	cgCopyDisplayMode   func(display uint32) uintptr
	cgModeWidth         func(mode uintptr) uintptr
	cgModeHeight        func(mode uintptr) uintptr
	cgModePixelWidth    func(mode uintptr) uintptr
	cgModePixelHeight   func(mode uintptr) uintptr
	cgModeRefresh       func(mode uintptr) float64
	cgModeRelease       func(mode uintptr)
	cgCopyAllModes      func(display uint32, options uintptr) uintptr
	cgSetDisplayMode    func(display uint32, mode uintptr, options uintptr) int32
	cfArrayGetCount     func(array uintptr) int64
	cfArrayGetValue     func(array uintptr, index int64) uintptr
	cfRelease           func(handle uintptr)
)

func ensureDisplayFns() bool {
	darwinDisplayOnce.Do(func() {
		cg, err := purego.Dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}
		cf, err := purego.Dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}
		bind := func(handle uintptr, name string, fn any) bool {
			sym, err := purego.Dlsym(handle, name)
			if err != nil || sym == 0 {
				return false
			}
			purego.RegisterFunc(fn, sym)
			return true
		}
		ok := true
		ok = ok && bind(cg, "CGGetActiveDisplayList", &cgGetActiveDisplays)
		ok = ok && bind(cg, "CGMainDisplayID", &cgMainDisplayID)
		ok = ok && bind(cg, "CGDisplayPixelsWide", &cgPixelsWide)
		ok = ok && bind(cg, "CGDisplayPixelsHigh", &cgPixelsHigh)
		ok = ok && bind(cg, "CGDisplayCopyDisplayMode", &cgCopyDisplayMode)
		ok = ok && bind(cg, "CGDisplayModeGetWidth", &cgModeWidth)
		ok = ok && bind(cg, "CGDisplayModeGetHeight", &cgModeHeight)
		ok = ok && bind(cg, "CGDisplayModeGetPixelWidth", &cgModePixelWidth)
		ok = ok && bind(cg, "CGDisplayModeGetPixelHeight", &cgModePixelHeight)
		ok = ok && bind(cg, "CGDisplayModeGetRefreshRate", &cgModeRefresh)
		ok = ok && bind(cg, "CGDisplayModeRelease", &cgModeRelease)
		ok = ok && bind(cg, "CGDisplayCopyAllDisplayModes", &cgCopyAllModes)
		ok = ok && bind(cg, "CGDisplaySetDisplayMode", &cgSetDisplayMode)
		ok = ok && bind(cf, "CFArrayGetCount", &cfArrayGetCount)
		ok = ok && bind(cf, "CFArrayGetValueAtIndex", &cfArrayGetValue)
		ok = ok && bind(cf, "CFRelease", &cfRelease)
		darwinDisplayOK = ok
	})
	return darwinDisplayOK
}

func darwinActiveDisplays() []uint32 {
	if !ensureDisplayFns() {
		return nil
	}
	var ids [32]uint32
	var count uint32
	if cgGetActiveDisplays(32, &ids[0], &count) != 0 || count == 0 {
		return nil
	}
	if count > 32 {
		count = 32
	}
	return ids[:count]
}

func darwinModeRefresh(mode uintptr) int {
	if mode == 0 || cgModeRefresh == nil {
		return 0
	}
	rate := cgModeRefresh(mode)
	if rate <= 0 {
		return 0
	}
	return int(rate + 0.5)
}

func DisplayStatus() []map[string]any {
	ids := darwinActiveDisplays()
	if len(ids) == 0 {
		return []map[string]any{}
	}
	mainID := uint32(0)
	if cgMainDisplayID != nil {
		mainID = cgMainDisplayID()
	}
	monitors := make([]map[string]any, 0, len(ids))
	for index, id := range ids {
		width := int(cgPixelsWide(id))
		height := int(cgPixelsHigh(id))
		refresh := 60
		if mask := cgCopyDisplayMode(id); mask != 0 {
			if w := int(cgModePixelWidth(mask)); w > 0 {
				width = w
			}
			if h := int(cgModePixelHeight(mask)); h > 0 {
				height = h
			}
			if rate := darwinModeRefresh(mask); rate > 0 {
				refresh = rate
			}
			if cgModeRelease != nil {
				cgModeRelease(mask)
			}
		}
		monitors = append(monitors, map[string]any{
			"deviceName": strconv.FormatUint(uint64(id), 10),
			"name":       fmt.Sprintf("Display %d", index+1),
			"primary":    id == mainID,
			"width":      width, "height": height, "refresh": refresh, "bits": 32,
			"x": 0, "y": 0,
		})
	}
	return monitors
}

func darwinDisplayID(deviceName string) (uint32, bool) {
	value, err := strconv.ParseUint(strings.TrimSpace(deviceName), 10, 32)
	if err != nil {
		return 0, false
	}
	return uint32(value), true
}

func darwinModeFor(display uint32, width, height, refresh int) (uintptr, bool) {
	if !ensureDisplayFns() {
		return 0, false
	}
	array := cgCopyAllModes(display, 0)
	if array == 0 {
		return 0, false
	}
	defer cfRelease(array)
	count := cfArrayGetCount(array)
	for i := int64(0); i < count; i++ {
		mode := cfArrayGetValue(array, i)
		if mode == 0 {
			continue
		}
		mw := int(cgModePixelWidth(mode))
		if mw == 0 {
			mw = int(cgModeWidth(mode))
		}
		mh := int(cgModePixelHeight(mode))
		if mh == 0 {
			mh = int(cgModeHeight(mode))
		}
		rate := darwinModeRefresh(mode)
		if mw == width && mh == height && (refresh == 0 || rate == refresh) {
			return mode, true
		}
	}
	return 0, false
}

func DisplayModes(deviceName string) []map[string]any {
	display, ok := darwinDisplayID(deviceName)
	if !ok || !ensureDisplayFns() {
		return []map[string]any{}
	}
	array := cgCopyAllModes(display, 0)
	if array == 0 {
		return []map[string]any{}
	}
	defer cfRelease(array)
	seen := map[string]bool{}
	modes := []map[string]any{}
	count := cfArrayGetCount(array)
	for i := int64(0); i < count; i++ {
		mode := cfArrayGetValue(array, i)
		if mode == 0 {
			continue
		}
		width := int(cgModePixelWidth(mode))
		if width == 0 {
			width = int(cgModeWidth(mode))
		}
		height := int(cgModePixelHeight(mode))
		if height == 0 {
			height = int(cgModeHeight(mode))
		}
		if width <= 0 || height <= 0 {
			continue
		}
		refresh := darwinModeRefresh(mode)
		key := fmt.Sprintf("%dx%d@%d", width, height, refresh)
		if seen[key] {
			continue
		}
		seen[key] = true
		modes = append(modes, map[string]any{
			"width": width, "height": height, "refresh": refresh, "bits": 32,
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
	display, ok := darwinDisplayID(deviceName)
	if !ok || width <= 0 || height <= 0 {
		return errorMap("Choose a resolution first.")
	}
	mode, found := darwinModeFor(display, width, height, refresh)
	if !found {
		return errorMap("That resolution is not supported by this display.")
	}
	if cgSetDisplayMode(display, mode, 0) != 0 {
		return errorMap("macOS rejected that display mode.")
	}
	return map[string]any{"ok": true, "monitors": DisplayStatus()}
}

func SetPrimaryDisplay(deviceName string) map[string]any {
	return errorMap("macOS does not let apps change the primary display; use System Settings › Displays.")
}

func DisplayBrightness() map[string]any {
	return map[string]any{
		"supported": false, "percent": nil, "source": "",
		"error": "Display brightness is not available in this macOS build; use the keyboard or Control Center.",
	}
}

func SetDisplayBrightness(value float64) map[string]any {
	return errorMap("Display brightness is not available in this macOS build; use the keyboard or Control Center.")
}
