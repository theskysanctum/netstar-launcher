//go:build darwin

package platform

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

func darwinSpace(path string) (uint64, uint64) {
	var stats syscall.Statfs_t
	if err := syscall.Statfs(path, &stats); err != nil {
		return 0, 0
	}
	size := uint64(stats.Bsize)
	return uint64(stats.Blocks) * size, uint64(stats.Bavail) * size
}

// ListDrives returns the root filesystem and the volumes mounted in /Volumes.
func ListDrives() []deps.Drive {
	found := []deps.Drive{}
	total, free := darwinSpace("/")
	found = append(found, deps.Drive{Name: "/", Path: "/", Total: total, Free: free})
	items, err := os.ReadDir("/Volumes")
	if err == nil {
		for _, item := range items {
			if strings.HasPrefix(item.Name(), ".") {
				continue
			}
			path := filepath.Join("/Volumes", item.Name())
			info, statErr := os.Stat(path)
			if statErr != nil || !info.IsDir() {
				continue
			}
			volTotal, volFree := darwinSpace(path)
			found = append(found, deps.Drive{Name: item.Name(), Path: path, Total: volTotal, Free: volFree})
		}
	}
	sort.SliceStable(found, func(i, j int) bool {
		return strings.ToLower(found[i].Name) < strings.ToLower(found[j].Name)
	})
	return found
}
