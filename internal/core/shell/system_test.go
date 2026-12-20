package shell

import "testing"

func TestDisplaysUsesScreenCallback(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)
	called := false
	s.ListDisplays = func() []map[string]any {
		called = true
		return []map[string]any{{"id": "7", "label": "Living room", "primary": true, "current": true, "width": 1920, "height": 1080, "scale": 1.0}}
	}
	choices := s.Displays()
	if !called || len(choices) != 1 || choices[0]["label"] != "Living room" {
		t.Fatalf("Displays did not use the screen callback: %v", choices)
	}
}

func TestSetPrefsMovesDisplayAndEmitsEvent(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)
	moved := ""
	events := []string{}
	s.ApplyDisplay = func(id string) { moved = id }
	s.EmitEvent = func(name string, data any) { events = append(events, name) }
	if _, err := s.SetPrefs(map[string]any{"displayId": "screen-2"}); err != nil {
		t.Fatalf("SetPrefs: %v", err)
	}
	if moved != "screen-2" {
		t.Fatalf("display callback got %q, want screen-2", moved)
	}
	if len(events) != 1 || events[0] != "shell:display-changed" {
		t.Fatalf("expected display-changed event, got %v", events)
	}
	// Saving the same display again does not move the window.
	moved = ""
	if _, err := s.SetPrefs(map[string]any{"displayId": "screen-2"}); err != nil {
		t.Fatalf("SetPrefs again: %v", err)
	}
	if moved != "" {
		t.Fatalf("unchanged display moved the window to %q", moved)
	}
}

func TestPrefsComputeMenuStyleFromViewStyleAndController(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)
	attached := false
	s.ControllerAttached = func() bool { return attached }
	var events []map[string]any
	s.PrefsChanged = func(p map[string]any) { events = append(events, p) }

	if got := s.Prefs()["menuStyle"]; got != "menu" {
		t.Fatalf("automatic view with no pad gave menuStyle %v, want menu", got)
	}
	// A forced view wins whatever is plugged in and is sent to the page.
	merged, err := s.SetPrefs(map[string]any{"viewStyle": "consoleui"})
	if err != nil {
		t.Fatalf("SetPrefs consoleui: %v", err)
	}
	if merged["menuStyle"] != "consoleui" || s.Prefs()["menuStyle"] != "consoleui" {
		t.Fatalf("forced console view gave menuStyle %v / %v", merged["menuStyle"], s.Prefs()["menuStyle"])
	}
	if len(events) != 1 || events[0]["menuStyle"] != "consoleui" {
		t.Fatalf("forced console view event = %#v", events)
	}

	attached = true
	merged, err = s.SetPrefs(map[string]any{"viewStyle": "menu"})
	if err != nil {
		t.Fatalf("SetPrefs menu: %v", err)
	}
	if merged["menuStyle"] != "menu" {
		t.Fatalf("forced menu view with pad gave menuStyle %v, want menu", merged["menuStyle"])
	}

	// Automatic follows the controller, and a change tells the page.
	if _, err := s.SetPrefs(map[string]any{"viewStyle": "auto"}); err != nil {
		t.Fatalf("SetPrefs auto: %v", err)
	}
	if got := s.Prefs()["menuStyle"]; got != "consoleui" {
		t.Fatalf("automatic view with pad gave menuStyle %v, want consoleui", got)
	}
	attached = false
	s.syncMenuStyle()
	if got := events[len(events)-1]["menuStyle"]; got != "menu" {
		t.Fatalf("sync after disconnect gave menuStyle %v, want menu", got)
	}
}

func TestActionExitRespectsKioskAndUnknown(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)
	quit := false
	hidden := false
	s.QuitApp = func() { quit = true }
	s.HideWindow = func() { hidden = true }

	if result := s.Action("unknown-action"); result["ok"] != false {
		t.Fatalf("unknown action should fail: %v", result)
	}
	if _, err := s.SetPrefs(map[string]any{"kiosk": true}); err != nil {
		t.Fatalf("SetPrefs kiosk: %v", err)
	}
	if result := s.Action("exit"); result["ok"] != false || quit {
		t.Fatalf("kiosk mode must refuse exit: %v quit=%v", result, quit)
	}
	if _, err := s.SetPrefs(map[string]any{"kiosk": false}); err != nil {
		t.Fatalf("SetPrefs kiosk off: %v", err)
	}
	if result := s.Action("exit"); result["ok"] != true || !quit {
		t.Fatalf("exit should quit: %v quit=%v", result, quit)
	}
	s.Action("hide")
	if !hidden {
		t.Fatalf("hide action did not call HideWindow")
	}
}

func TestCapabilitiesExposeSystemFeatures(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)
	report := s.Capabilities()
	for _, name := range []string{"autostart", "audio", "wifi", "bluetooth", "displays", "display-modes", "power-plans", "battery", "power-actions", "system-stats", "files", "media"} {
		if _, ok := report.Capabilities[name]; !ok {
			t.Fatalf("capability %q missing from report: %v", name, report.Capabilities)
		}
		if report.Capabilities[name] == false && report.Reasons[name] == "" {
			t.Fatalf("false capability %q has no reason: %v", name, report.Reasons)
		}
	}
	if _, ok := report.Capabilities["system-controls"]; !ok {
		t.Fatalf("system-controls missing from report")
	}
}
