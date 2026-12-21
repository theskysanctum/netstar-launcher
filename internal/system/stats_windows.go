//go:build windows

package system

import (
	"encoding/json"
	"strings"
	"sync"
	"time"
	"unsafe"

	"golang.org/x/sys/windows/registry"
)

// Windows About statistics: the system memory and uptime come from kernel32,
// the graphics card and video memory from one cached PowerShell query.

type memoryStatusEx struct {
	length               uint32
	memoryLoad           uint32
	totalPhys            uint64
	availPhys            uint64
	totalPageFile        uint64
	availPageFile        uint64
	totalVirtual         uint64
	availVirtual         uint64
	availExtendedVirtual uint64
}

var (
	gpuStatsMu   sync.Mutex
	gpuStatsVal  map[string]any
	gpuStatsAt   time.Time
	gpuStatsFail bool
)

const windowsGPUScript = `$gpu = Get-CimInstance Win32_VideoController | Where-Object { $_.Name -and $_.Name -notmatch 'Remote|Basic' } | Select-Object -First 1
$all = 0
try {
  $samples = (Get-Counter '\GPU Process Memory(*)\*' -ErrorAction Stop).CounterSamples
  foreach ($sample in $samples) {
    if ($sample.Path -notmatch 'local usage$') { continue }
    if ($sample.CookedValue -le 0) { continue }
    $all = $all + $sample.CookedValue
  }
} catch {}
[pscustomobject]@{ gpu = if ($gpu) { [string]$gpu.Name } else { '' }; driver = if ($gpu) { [string]$gpu.DriverVersion } else { '' }; vramAll = [int64]$all } | ConvertTo-Json -Compress`

func windowsGPUStats() map[string]any {
	gpuStatsMu.Lock()
	if !gpuStatsAt.IsZero() {
		age := time.Since(gpuStatsAt)
		if (!gpuStatsFail && age < 3*time.Second) || (gpuStatsFail && age < 60*time.Second) {
			value := gpuStatsVal
			gpuStatsMu.Unlock()
			return value
		}
	}
	gpuStatsMu.Unlock()
	res := runCmd(8*time.Second, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", windowsGPUScript)
	var value map[string]any
	failed := !res.ok
	if res.ok {
		if start := strings.Index(res.stdout, "{"); start >= 0 {
			var found struct {
				GPU     string `json:"gpu"`
				Driver  string `json:"driver"`
				VRAMAll int64  `json:"vramAll"`
			}
			if err := json.Unmarshal([]byte(res.stdout[start:]), &found); err == nil {
				all := found.VRAMAll
				if all < 0 {
					all = 0
				}
				if strings.TrimSpace(found.GPU) != "" || all > 0 {
					value = map[string]any{
						"name": found.GPU, "driver": found.Driver,
						"own": 0, "all": all,
					}
				}
			}
		}
	}
	gpuStatsMu.Lock()
	gpuStatsVal = value
	gpuStatsAt = time.Now()
	gpuStatsFail = failed || value == nil
	gpuStatsMu.Unlock()
	return value
}

// windowsVersion reads the real kernel version from the registry, because
// GetVersionEx lies without a manifest.
func windowsVersion() string {
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows NT\CurrentVersion`, registry.QUERY_VALUE)
	if err != nil {
		return ""
	}
	defer key.Close()
	major, _, _ := key.GetIntegerValue("CurrentMajorVersionNumber")
	minor, _, _ := key.GetIntegerValue("CurrentMinorVersionNumber")
	build, _, _ := key.GetStringValue("CurrentBuildNumber")
	if build == "" {
		return ""
	}
	if major == 0 {
		major = 10
	}
	return uintToString(major) + "." + uintToString(minor) + "." + build
}

func uintToString(value uint64) string {
	if value == 0 {
		return "0"
	}
	var digits [20]byte
	i := len(digits)
	for value > 0 {
		i--
		digits[i] = byte('0' + value%10)
		value /= 10
	}
	return string(digits[i:])
}

func AboutStats() map[string]any {
	ensurePowerFns()
	memory := map[string]any{"used": uint64(0), "total": uint64(0), "free": uint64(0), "processes": 0}
	if globalMemoryStatusEx != nil {
		var status memoryStatusEx
		status.length = uint32(unsafe.Sizeof(memoryStatusEx{}))
		if globalMemoryStatusEx(&status) != 0 {
			memory["total"] = status.totalPhys
			memory["free"] = status.availPhys
			memory["used"] = status.totalPhys - status.availPhys
		}
	}
	uptime := 0
	if getTickCount64 != nil {
		uptime = int(getTickCount64() / 1000)
	}
	var gpu any
	if stats := windowsGPUStats(); stats != nil {
		gpu = stats
	}
	return map[string]any{
		"memory":  memory,
		"gpu":     gpu,
		"windows": "Windows " + windowsVersion(),
		"uptime":  uptime,
	}
}
