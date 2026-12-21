//go:build darwin

package system

import (
	"regexp"
	"strconv"
	"strings"
	"time"
)

// macOS About statistics: hw.memsize, vm_stat, kern.boottime and a process
// count from ps. The graphics card row stays empty.

var bootTimeRe = regexp.MustCompile(`sec\s*=\s*(\d+)`)

func AboutStats() map[string]any {
	memory := map[string]any{"used": uint64(0), "total": uint64(0), "free": uint64(0), "processes": 0}
	total := uint64(0)
	if res := runCmd(4*time.Second, "sysctl", "-n", "hw.memsize"); res.ok {
		if value, err := strconv.ParseUint(strings.TrimSpace(res.stdout), 10, 64); err == nil {
			total = value
		}
	}
	pageSize := uint64(4096)
	if res := runCmd(4*time.Second, "sysctl", "-n", "hw.pagesize"); res.ok {
		if value, err := strconv.ParseUint(strings.TrimSpace(res.stdout), 10, 64); err == nil && value > 0 {
			pageSize = value
		}
	}
	freePages := uint64(0)
	if res := runCmd(4*time.Second, "vm_stat"); res.ok {
		for _, line := range strings.Split(res.stdout, "\n") {
			key, value, ok := strings.Cut(line, ":")
			if !ok {
				continue
			}
			key = strings.TrimSpace(key)
			value = strings.TrimSuffix(strings.TrimSpace(value), ".")
			n, err := strconv.ParseUint(strings.TrimSpace(value), 10, 64)
			if err != nil {
				continue
			}
			switch key {
			case "Pages free", "Pages inactive", "Pages speculative":
				freePages += n
			}
		}
	}
	free := freePages * pageSize
	if free > total {
		free = total
	}
	used := uint64(0)
	if total > free {
		used = total - free
	}
	memory["total"] = total
	memory["free"] = free
	memory["used"] = used
	if res := runCmd(4*time.Second, "ps", "-axo", "pid="); res.ok {
		count := 0
		for _, line := range strings.Split(res.stdout, "\n") {
			if strings.TrimSpace(line) != "" {
				count++
			}
		}
		memory["processes"] = count
	}

	uptime := 0
	if res := runCmd(4*time.Second, "sysctl", "-n", "kern.boottime"); res.ok {
		if match := bootTimeRe.FindStringSubmatch(res.stdout); match != nil {
			if boot, err := strconv.ParseInt(match[1], 10, 64); err == nil && boot > 0 {
				seconds := time.Now().Unix() - boot
				if seconds > 0 {
					uptime = int(seconds)
				}
			}
		}
	}
	return map[string]any{
		"memory":  memory,
		"gpu":     nil,
		"windows": "macOS",
		"uptime":  uptime,
	}
}
