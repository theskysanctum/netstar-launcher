// Package system ports the launcher's system controls: audio, Wi-Fi,
// Bluetooth, displays, power, startup and system statistics. Each OS backend
// uses only tools and APIs that the OS already provides; a missing tool or
// device makes the matching capability false so the page hides that control.
package system

import (
	"bytes"
	"context"
	"errors"
	"os/exec"
	"strings"
	"time"
)

// Capability names used by the Settings page. They are merged into the
// platform report by internal/platform.
const (
	CapAutostart         = "autostart"
	CapWifi              = "wifi"
	CapWifiScan          = "wifi-scan"
	CapWifiDisconnect    = "wifi-disconnect"
	CapBluetooth         = "bluetooth"
	CapAudio             = "audio"
	CapDisplays          = "displays"
	CapDisplayModes      = "display-modes"
	CapDisplayBrightness = "display-brightness"
	CapDisplayPrimary    = "display-primary"
	CapPowerPlans        = "power-plans"
	CapBattery           = "battery"
	CapPowerActions      = "power-actions"
	CapSystemStats       = "system-stats"
)

// CapabilityList is the set of system capabilities merged into the platform
// report. Order is stable for tests and docs.
var CapabilityList = []string{
	CapAutostart,
	CapWifi,
	CapWifiScan,
	CapWifiDisconnect,
	CapBluetooth,
	CapAudio,
	CapDisplays,
	CapDisplayModes,
	CapDisplayBrightness,
	CapDisplayPrimary,
	CapPowerPlans,
	CapBattery,
	CapPowerActions,
	CapSystemStats,
}

type cmdResult struct {
	ok     bool
	stdout string
	stderr string
	err    error
}

// Command hooks exist so tests can replace tool lookup and execution.
var (
	lookPath  = exec.LookPath
	runOutput = defaultRun
)

func defaultRun(timeout time.Duration, stdin string, env []string, name string, args ...string) cmdResult {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = sysProcAttr()
	if env != nil {
		cmd.Env = append(cmd.Environ(), env...)
	}
	if stdin != "" {
		cmd.Stdin = strings.NewReader(stdin)
	}
	var out, errBuf bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errBuf
	err := cmd.Run()
	result := cmdResult{ok: err == nil, stdout: out.String(), stderr: errBuf.String(), err: err}
	if err != nil && errors.Is(ctx.Err(), context.DeadlineExceeded) {
		result.stderr = strings.TrimSpace(result.stderr + " The command timed out.")
		result.err = ctx.Err()
	}
	return result
}

// runCmd runs a command with a timeout and hidden window (Windows).
func runCmd(timeout time.Duration, name string, args ...string) cmdResult {
	return runOutput(timeout, "", nil, name, args...)
}

// runCmdInput runs a command with text on its standard input.
func runCmdInput(timeout time.Duration, stdin, name string, args ...string) cmdResult {
	return runOutput(timeout, stdin, nil, name, args...)
}

// hasTool reports whether name is on PATH.
func hasTool(name string) bool {
	_, err := lookPath(name)
	return err == nil
}

func errText(res cmdResult, fallback string) string {
	text := strings.TrimSpace(res.stderr)
	if text == "" {
		text = strings.TrimSpace(res.stdout)
	}
	if text == "" && res.err != nil {
		text = res.err.Error()
	}
	// Only the first lines matter; a tool that prints its help text must not
	// fill the pane note.
	lines := strings.Split(text, "\n")
	if len(lines) > 3 {
		text = strings.Join(lines[:3], " ")
	}
	if len(text) > 300 {
		text = text[:300] + "…"
	}
	if text == "" {
		return fallback
	}
	return fallback + " " + text
}

func errorMap(message string) map[string]any {
	return map[string]any{"ok": false, "error": message}
}

func sliceOrEmpty[T any](items []T) []T {
	if items == nil {
		return []T{}
	}
	return items
}

func clampPercent(value float64) float64 {
	if value < 0 {
		return 0
	}
	if value > 100 {
		return 100
	}
	return value
}
