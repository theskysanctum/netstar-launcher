//go:build linux

package platform

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

func linuxSpace(path string) (uint64, uint64) {
	var stats syscall.Statfs_t
	if err := syscall.Statfs(path, &stats); err != nil {
		return 0, 0
	}
	size := uint64(stats.Bsize)
	return uint64(stats.Blocks) * size, uint64(stats.Bavail) * size
}

// ListDrives returns the root filesystem and folders mounted under /media,
// /run/media and /mnt.
func ListDrives() []deps.Drive {
	found := []deps.Drive{}
	seen := map[string]bool{}
	add := func(name, path string) {
		if seen[path] {
			return
		}
		seen[path] = true
		total, free := linuxSpace(path)
		found = append(found, deps.Drive{Name: name, Path: path, Total: total, Free: free})
	}
	add("/", "/")
	user := os.Getenv("USER")
	dirs := []string{"/mnt"}
	if user != "" {
		dirs = append([]string{filepath.Join("/media", user), filepath.Join("/run/media", user)}, dirs...)
	}
	for _, dir := range dirs {
		items, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, item := range items {
			if strings.HasPrefix(item.Name(), ".") {
				continue
			}
			path := filepath.Join(dir, item.Name())
			info, statErr := os.Stat(path)
			if statErr == nil && info.IsDir() {
				add(item.Name(), path)
			}
		}
	}
	sort.SliceStable(found, func(i, j int) bool {
		return strings.ToLower(found[i].Name) < strings.ToLower(found[j].Name)
	})
	return found
}
