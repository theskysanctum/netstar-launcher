//go:build linux

package system

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Linux About statistics: /proc/meminfo, /proc/uptime, the process count and
// the first DRM graphics adapter that has a name.

func AboutStats() map[string]any {
	memory := map[string]any{"used": uint64(0), "total": uint64(0), "free": uint64(0), "processes": 0}
	if data, err := os.ReadFile("/proc/meminfo"); err == nil {
		total, available, free := parseMeminfo(string(data))
		used := uint64(0)
		if total > available {
			used = total - available
		}
		memory["total"] = total
		memory["free"] = free
		memory["used"] = used
	}
	processes := 0
	if entries, err := os.ReadDir("/proc"); err == nil {
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			if _, err := strconv.Atoi(entry.Name()); err == nil {
				processes++
			}
		}
	}
	memory["processes"] = processes

	uptime := 0
	if data, err := os.ReadFile("/proc/uptime"); err == nil {
		fields := strings.Fields(string(data))
		if len(fields) > 0 {
			if seconds, err := strconv.ParseFloat(fields[0], 64); err == nil {
				uptime = int(seconds)
			}
		}
	}
	var gpu any
	if cards, _ := filepath.Glob("/sys/class/drm/card[0-9]*/device/uevent"); len(cards) > 0 {
		name := linuxGPUName(cards[0])
		if name != "" {
			gpu = map[string]any{"name": name, "driver": "", "own": 0, "all": 0}
		}
	}
	systemName := "Linux"
	if release := strings.TrimSpace(readTrim("/proc/sys/kernel/osrelease")); release != "" {
		systemName = "Linux " + release
	}
	return map[string]any{
		"memory":  memory,
		"gpu":     gpu,
		"windows": systemName,
		"uptime":  uptime,
	}
}

func linuxGPUName(ueventPath string) string {
	driver := ""
	if data, err := os.ReadFile(ueventPath); err == nil {
		for _, line := range strings.Split(string(data), "\n") {
			if key, value, ok := strings.Cut(line, "="); ok && key == "DRIVER" {
				driver = strings.TrimSpace(value)
			}
		}
	}
	if hasTool("lspci") {
		res := runCmd(3*time.Second, "lspci")
		for _, line := range strings.Split(res.stdout, "\n") {
			lower := strings.ToLower(line)
			if strings.Contains(lower, "vga compatible controller") || strings.Contains(lower, "3d controller") || strings.Contains(lower, "display controller") {
				parts := strings.SplitN(line, ": ", 2)
				if len(parts) == 2 {
					name := strings.TrimSpace(parts[1])
					if driver != "" {
						name += " · driver " + driver
					}
					return name
				}
			}
		}
	}
	if driver != "" {
		return driver
	}
	return ""
}
