package platform

import (
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/system"
)

func TestCurrentIncludesSystemCapabilitiesAndReasons(t *testing.T) {
	report := Current()
	for _, name := range system.CapabilityList {
		supported, ok := report.Capabilities[name]
		if !ok {
			t.Fatalf("capability %q missing from the report", name)
		}
		if !supported && report.Reasons[name] == "" {
			t.Fatalf("false capability %q has no reason", name)
		}
	}
	any := false
	for _, name := range system.CapabilityList {
		if report.Capabilities[name] {
			any = true
			break
		}
	}
	if report.Capabilities[string(SystemControls)] != any {
		t.Fatalf("system-controls = %v, want %v", report.Capabilities[string(SystemControls)], any)
	}
	if !any && report.Reasons[string(SystemControls)] == "" {
		t.Fatalf("system-controls is false with no reason")
	}
}

func TestCurrentShowsFilesAndMedia(t *testing.T) {
	report := Current()
	for _, name := range []Capability{Files, Media} {
		if supported, ok := report.Capabilities[string(name)]; !ok || !supported {
			t.Fatalf("capability %s = %v (present %v), want true", name, supported, ok)
		}
		if report.Reasons[string(name)] != "" {
			t.Fatalf("%s has a reason while enabled: %q", name, report.Reasons[string(name)])
		}
	}
}
