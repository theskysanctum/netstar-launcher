//go:build windows

package system

import (
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/ebitengine/purego"
	"golang.org/x/sys/windows"
)

// Windows power: GetSystemPowerStatus for the battery, powercfg for power
// plans, and the usual system executables for the power actions.

type systemPowerStatus struct {
	acLineStatus        uint8
	batteryFlag         uint8
	batteryLifePercent  uint8
	systemStatusFlag    uint8
	batteryLifeTime     uint32
	batteryFullLifeTime uint32
}

var (
	kernel32             = windows.NewLazySystemDLL("kernel32.dll")
	powerFnsOnce         sync.Once
	getSystemPowerStatus func(*systemPowerStatus) int32
	getTickCount64       func() uint64
	globalMemoryStatusEx func(*memoryStatusEx) int32
	powerCacheMu         sync.Mutex
	powerCache           map[string]any
	powerCacheAt         time.Time
)

func ensurePowerFns() {
	powerFnsOnce.Do(func() {
		if err := kernel32.Load(); err != nil {
			return
		}
		handle := kernel32.Handle()
		purego.RegisterLibFunc(&getSystemPowerStatus, handle, "GetSystemPowerStatus")
		purego.RegisterLibFunc(&getTickCount64, handle, "GetTickCount64")
		purego.RegisterLibFunc(&globalMemoryStatusEx, handle, "GlobalMemoryStatusEx")
	})
}

func Battery() map[string]any {
	battery := map[string]any{
		"present": false, "percent": nil, "charging": false,
		"ac": true, "unknown": false, "minutes": nil,
	}
	ensurePowerFns()
	if getSystemPowerStatus == nil {
		return battery
	}
	var status systemPowerStatus
	if getSystemPowerStatus(&status) == 0 {
		return battery
	}
	noBattery := status.batteryFlag&128 != 0
	battery["present"] = !noBattery
	if status.batteryLifePercent != 255 {
		battery["percent"] = int(status.batteryLifePercent)
	}
	battery["charging"] = status.batteryFlag&8 != 0
	battery["ac"] = status.acLineStatus == 1
	battery["unknown"] = status.acLineStatus == 255
	if status.batteryLifeTime != 0xFFFFFFFF {
		battery["minutes"] = int((status.batteryLifeTime + 30) / 60)
	}
	return battery
}

var powerPlanRe = regexp.MustCompile(`(?i)Power Scheme GUID:\s*([0-9a-f-]{36})\s*(?:\(([^)]*)\))?`)

func parsePowerPlans(text string) []map[string]any {
	plans := []map[string]any{}
	for _, line := range strings.Split(text, "\n") {
		match := powerPlanRe.FindStringSubmatch(line)
		if match == nil {
			continue
		}
		name := strings.TrimSpace(match[2])
		if name == "" {
			name = "Power plan"
		}
		plans = append(plans, map[string]any{"id": match[1], "name": name})
	}
	return plans
}

func PowerStatus() map[string]any {
	powerCacheMu.Lock()
	if powerCache != nil && time.Since(powerCacheAt) < 5*time.Second {
		cached := powerCache
		powerCacheMu.Unlock()
		return cached
	}
	powerCacheMu.Unlock()
	list := runCmd(6*time.Second, "powercfg.exe", "/list")
	active := runCmd(6*time.Second, "powercfg.exe", "/getactivescheme")
	plans := []map[string]any{}
	if list.ok {
		plans = parsePowerPlans(list.stdout)
	}
	activeID := ""
	if match := powerPlanRe.FindStringSubmatch(active.stdout); match != nil {
		activeID = match[1]
	}
	result := map[string]any{
		"ok": list.ok, "battery": Battery(), "plans": plans, "active": activeID,
		"error": "",
	}
	if !list.ok {
		result["error"] = errText(list, "Windows could not read the power plans.")
	}
	powerCacheMu.Lock()
	powerCache = result
	powerCacheAt = time.Now()
	powerCacheMu.Unlock()
	return result
}

var guidRe = regexp.MustCompile(`^[0-9a-fA-F-]{36}$`)

func SetPowerPlan(id string) map[string]any {
	guid := strings.TrimSpace(id)
	if !guidRe.MatchString(guid) {
		return errorMap("Choose a power plan first.")
	}
	res := runCmd(8*time.Second, "powercfg.exe", "/setactive", guid)
	if !res.ok {
		return errorMap(errText(res, "Windows rejected that power plan."))
	}
	powerCacheMu.Lock()
	powerCache = nil
	powerCacheMu.Unlock()
	return map[string]any{"ok": true, "status": PowerStatus()}
}

func Action(id string) map[string]any {
	switch id {
	case "lock":
		runCmd(5*time.Second, "rundll32.exe", "user32.dll,LockWorkStation")
		return map[string]any{"ok": true}
	case "sleep":
		runCmd(5*time.Second, "rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0")
		return map[string]any{"ok": true}
	case "signout":
		if res := runCmd(8*time.Second, "shutdown.exe", "/l"); !res.ok {
			return errorMap(errText(res, "Windows could not sign out."))
		}
		return map[string]any{"ok": true}
	case "restart":
		if res := runCmd(8*time.Second, "shutdown.exe", "/r", "/t", "0"); !res.ok {
			return errorMap(errText(res, "Windows could not restart."))
		}
		return map[string]any{"ok": true}
	case "shutdown":
		if res := runCmd(8*time.Second, "shutdown.exe", "/s", "/t", "0"); !res.ok {
			return errorMap(errText(res, "Windows could not shut down."))
		}
		return map[string]any{"ok": true}
	default:
		return errorMap("Unknown action: " + id)
	}
}
