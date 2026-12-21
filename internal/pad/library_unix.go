//go:build linux || darwin

package pad

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"

	"github.com/ebitengine/purego"
)

func virtualPadSupported() bool { return false }

func loadVigem(a *nativeAPI, vendorDir string) error { return nil }

func lookupSymbol(handle uintptr, name string) (uintptr, error) {
	return purego.Dlsym(handle, name)
}

func openCandidates(label string, candidates []string) (uintptr, error) {
	var lastErr error
	for _, candidate := range candidates {
		if candidate == "" {
			continue
		}
		handle, err := purego.Dlopen(candidate, purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err == nil {
			return handle, nil
		}
		lastErr = err
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("%s was not found", label)
	}
	return 0, fmt.Errorf("%s: %w", label, lastErr)
}

func openSDLLibrary(vendorDir string) (uintptr, error) {
	if runtime.GOOS == "darwin" {
		return openCandidates("SDL3 library", []string{
			joinIf(vendorDir, "libSDL3.0.dylib"),
			joinIf(vendorDir, "libSDL3.dylib"),
			"/opt/homebrew/lib/libSDL3.dylib",
			"/usr/local/lib/libSDL3.dylib",
			"libSDL3.dylib",
		})
	}
	return openCandidates("SDL3 library", []string{
		joinIf(vendorDir, "libSDL3.so.0"),
		joinIf(vendorDir, "libSDL3.so"),
		"libSDL3.so.0",
		"libSDL3.so",
	})
}

func openHIDLibrary(vendorDir string) (*hidAPI, error) {
	var candidates []string
	if runtime.GOOS == "darwin" {
		candidates = []string{
			joinIf(vendorDir, "libhidapi.dylib"),
			"/opt/homebrew/lib/libhidapi.dylib",
			"/usr/local/lib/libhidapi.dylib",
			"libhidapi.dylib",
		}
	} else {
		candidates = []string{
			joinIf(vendorDir, "libhidapi-hidraw.so.0"),
			joinIf(vendorDir, "libhidapi-hidraw.so"),
			"libhidapi-hidraw.so.0",
			"libhidapi-hidraw.so",
			"libhidapi.so.0",
			"libhidapi.so",
		}
	}
	handle, err := openCandidates("hidapi library", candidates)
	if err != nil {
		return nil, err
	}
	hid := &hidAPI{handle: handle}
	required := []struct {
		fn   any
		name string
	}{
		{&hid.init, "hid_init"},
		{&hid.enumerate, "hid_enumerate"},
		{&hid.freeEnumeration, "hid_free_enumeration"},
		{&hid.openPath, "hid_open_path"},
		{&hid.getFeature, "hid_get_feature_report"},
		{&hid.write, "hid_write"},
		{&hid.close, "hid_close"},
		{&hid.err, "hid_error"},
	}
	for _, entry := range required {
		if err := registerRequired(entry.fn, handle, entry.name); err != nil {
			return nil, err
		}
	}
	return hid, nil
}

func joinIf(dir, name string) string {
	if dir == "" {
		return ""
	}
	if info, err := os.Stat(filepath.Join(dir, name)); err == nil && !info.IsDir() {
		return filepath.Join(dir, name)
	}
	return ""
}
