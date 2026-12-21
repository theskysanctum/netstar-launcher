//go:build windows

package pad

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
)

func virtualPadSupported() bool { return true }

func prepareVendorPath(vendorDir string) {
	if vendorDir == "" {
		return
	}
	current := os.Getenv("PATH")
	for _, part := range filepath.SplitList(current) {
		if strings.EqualFold(strings.TrimRight(part, `\/`), strings.TrimRight(vendorDir, `\/`)) {
			return
		}
	}
	_ = os.Setenv("PATH", vendorDir+string(os.PathListSeparator)+current)
}

func openDLL(vendorDir, name string) (uintptr, error) {
	prepareVendorPath(vendorDir)
	candidates := []string{}
	if vendorDir != "" {
		candidates = append(candidates, filepath.Join(vendorDir, name))
	}
	candidates = append(candidates, name)
	var lastErr error
	for _, candidate := range candidates {
		path := candidate
		if strings.ContainsAny(candidate, `\/:`) {
			absolute, err := filepath.Abs(candidate)
			if err == nil {
				path = absolute
			}
		}
		handle, err := windows.LoadLibraryEx(path, 0, windows.LOAD_WITH_ALTERED_SEARCH_PATH)
		if err == nil {
			return uintptr(handle), nil
		}
		lastErr = err
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("%s not found", name)
	}
	return 0, lastErr
}

func openSDLLibrary(vendorDir string) (uintptr, error) {
	return openDLL(vendorDir, "SDL3.dll")
}

func openHIDLibrary(vendorDir string) (*hidAPI, error) {
	handle, err := openDLL(vendorDir, "hidapi.dll")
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

func loadVigem(a *nativeAPI, vendorDir string) error {
	handle, err := openDLL(vendorDir, "ViGEmClient.dll")
	if err != nil {
		return err
	}
	required := []struct {
		fn   any
		name string
	}{
		{&a.vigemAlloc, "vigem_alloc"},
		{&a.vigemConnect, "vigem_connect"},
		{&a.vigemDisconnect, "vigem_disconnect"},
		{&a.vigemFree, "vigem_free"},
		{&a.vigemTargetX360Alloc, "vigem_target_x360_alloc"},
		{&a.vigemTargetAdd, "vigem_target_add"},
		{&a.vigemTargetRemove, "vigem_target_remove"},
		{&a.vigemTargetFree, "vigem_target_free"},
		{&a.vigemTargetX360Update, "vigem_target_x360_update"},
	}
	for _, entry := range required {
		if err := registerRequired(entry.fn, handle, entry.name); err != nil {
			return err
		}
	}
	return nil
}

func lookupSymbol(handle uintptr, name string) (uintptr, error) {
	return windows.GetProcAddress(windows.Handle(handle), name)
}
