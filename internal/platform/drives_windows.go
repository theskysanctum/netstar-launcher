//go:build windows

package platform

import (
	"os"
	"syscall"
	"unsafe"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

var (
	kernel32            = syscall.NewLazyDLL("kernel32.dll")
	getDiskFreeSpaceExW = kernel32.NewProc("GetDiskFreeSpaceExW")
)

// diskSpace returns the total and free bytes of one drive root. It returns 0, 0
// when the drive cannot say how full it is; the drive still opens.
func diskSpace(root string) (uint64, uint64) {
	dir, err := syscall.UTF16PtrFromString(root)
	if err != nil {
		return 0, 0
	}
	var freeAvailable, total, totalFree uint64
	ok, _, _ := getDiskFreeSpaceExW.Call(
		uintptr(unsafe.Pointer(dir)),
		uintptr(unsafe.Pointer(&freeAvailable)),
		uintptr(unsafe.Pointer(&total)),
		uintptr(unsafe.Pointer(&totalFree)),
	)
	if ok == 0 {
		return 0, 0
	}
	return total, freeAvailable
}

// ListDrives returns every drive letter that answers, with its free space.
func ListDrives() []deps.Drive {
	found := []deps.Drive{}
	for letter := 'A'; letter <= 'Z'; letter++ {
		name := string(letter) + ":"
		root := name + `\`
		info, err := os.Stat(root)
		if err != nil || !info.IsDir() {
			continue
		}
		total, free := diskSpace(root)
		found = append(found, deps.Drive{Name: name, Path: root, Total: total, Free: free})
	}
	return found
}
