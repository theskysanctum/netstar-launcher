// Package platform reports what this computer and this build can do.
//
// The UI must ask before it shows a system control. A capability that the
// platform adapter cannot provide is false, and the UI hides the control or
// explains that it is not available.
package platform

import (
	"runtime"

	"github.com/theskysanctum/netstar-launcher/internal/platform/darwin"
	"github.com/theskysanctum/netstar-launcher/internal/platform/linux"
	"github.com/theskysanctum/netstar-launcher/internal/platform/windows"
	"github.com/theskysanctum/netstar-launcher/internal/system"
)

// Capability names one platform feature the shell can use.
type Capability string

const (
	Tray             Capability = "tray"
	GlobalHotkey     Capability = "global-hotkey"
	SingleInstance   Capability = "single-instance"
	Fullscreen       Capability = "fullscreen"
	Clipboard        Capability = "clipboard"
	FileDialog       Capability = "file-dialog"
	ForegroundWindow Capability = "foreground-window"
	InputInjection   Capability = "input-injection"
	VirtualPad       Capability = "virtual-pad"
	SystemControls   Capability = "system-controls"
	Files            Capability = "files"
	Media            Capability = "media"
)

// Report tells the UI what the current platform can do. Reasons explains
// each false capability in plain words so a panel can say why.
type Report struct {
	OS           string            `json:"os"`
	Arch         string            `json:"arch"`
	Capabilities map[string]bool   `json:"capabilities"`
	Reasons      map[string]string `json:"reasons,omitempty"`
}

// Current returns the report for the OS this binary was built for.
func Current() Report {
	report := Report{
		OS:           runtime.GOOS,
		Arch:         runtime.GOARCH,
		Capabilities: map[string]bool{},
		Reasons:      map[string]string{},
	}
	switch runtime.GOOS {
	case "windows":
		for name, ok := range windows.Capabilities() {
			report.Capabilities[name] = ok
		}
		for name, reason := range windows.Reasons() {
			report.Reasons[name] = reason
		}
	case "linux":
		for name, ok := range linux.Capabilities() {
			report.Capabilities[name] = ok
		}
		for name, reason := range linux.Reasons() {
			report.Reasons[name] = reason
		}
	case "darwin":
		for name, ok := range darwin.Capabilities() {
			report.Capabilities[name] = ok
		}
		for name, reason := range darwin.Reasons() {
			report.Reasons[name] = reason
		}
	}
	// System controls add one capability per feature. A feature that needs a
	// tool or device that is missing is false with a plain reason, so the page
	// hides it instead of showing a dead control.
	systemCaps, systemReasons := system.Capabilities()
	anySystem := false
	for _, name := range system.CapabilityList {
		supported := systemCaps[name]
		report.Capabilities[name] = supported
		if supported {
			anySystem = true
			delete(report.Reasons, name)
		} else if reason := systemReasons[name]; reason != "" {
			report.Reasons[name] = reason
		}
	}
	report.Capabilities[string(SystemControls)] = anySystem
	if anySystem {
		delete(report.Reasons, string(SystemControls))
	} else if report.Reasons[string(SystemControls)] == "" {
		report.Reasons[string(SystemControls)] = "No system controls are available on this PC."
	}
	// The Files window, the Media Center library and its player are available
	// everywhere the shell runs.
	report.Capabilities[string(Files)] = true
	delete(report.Reasons, string(Files))
	report.Capabilities[string(Media)] = true
	delete(report.Reasons, string(Media))
	if len(report.Reasons) == 0 {
		report.Reasons = nil
	}
	return report
}
