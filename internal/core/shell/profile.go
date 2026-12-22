package shell

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/logbook"
	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// profileNames are the stores that travel in an exported profile. api.json is
// deliberately left out: a backup file is easy to copy to a USB stick, and a
// secret is not something to carry that way.
var profileNames = []string{
	"settings.json",
	"apps.json",
	"programs.json",
	"games.json",
	"parental.json",
	"pointer.json",
	"leds.json",
	"triggers.json",
	"pad-guard.json",
	"recents.json",
}

// PickStartIcon shows the image picker for the Start button image and returns
// it as a data URL. It is kept at 128 pixels.
func (s *Shell) PickStartIcon() map[string]any {
	return s.pickImage("Choose a NetStar Launcher button image", "Use image", 128, 0, 400000)
}

// PickBackdrop shows the image picker for the backdrop picture and returns it
// resized to 1920 pixels as a JPEG data URL.
func (s *Shell) PickBackdrop() map[string]any {
	return s.pickImage("Choose a backdrop picture", "Use picture", 1920, 80, 1500000)
}

// collectProfile reads the profile stores into the export shape.
func (s *Shell) collectProfile() map[string]any {
	stores := map[string]any{}
	for _, name := range profileNames {
		value := storefile.ReadJSON(filepath.Join(s.d.ProfileDir, name), nil)
		if value != nil {
			stores[name] = value
		}
	}
	return map[string]any{
		"format":     "netstar-profile",
		"version":    1,
		"exportedAt": time.Now().UTC().Format("2006-01-02T15:04:05.000Z"),
		"build":      s.build,
		"stores":     stores,
	}
}

// ExportProfile asks for a file and writes the profile there.
func (s *Shell) ExportProfile() map[string]any {
	if s.d == nil || s.d.SaveFile == nil {
		return map[string]any{"ok": false, "error": "The save dialog is not available."}
	}
	stamp := time.Now().UTC().Format("2006-01-02")
	defaultName := "netstar-profile-" + stamp + ".json"
	path, ok := s.d.SaveFile("Export NetStar Launcher profile", defaultName)
	if !ok || path == "" {
		return map[string]any{"ok": false, "cancelled": true}
	}
	if err := storefile.WriteJSON(path, s.collectProfile(), false); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{"ok": true, "path": path}
}

// ImportProfile asks for a profile file, confirms the replacement and writes
// the known stores. The launcher restarts to read them.
func (s *Shell) ImportProfile() map[string]any {
	if s.d == nil || s.d.PickFile == nil {
		return map[string]any{"ok": false, "error": "The file picker is not available."}
	}
	path, ok := s.d.PickFile("Import a NetStar Launcher profile", "Open", "")
	if !ok || path == "" {
		return map[string]any{"ok": false, "cancelled": true}
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return map[string]any{"ok": false, "error": "That file is not a NetStar Launcher profile."}
	}
	var profile map[string]any
	if err := json.Unmarshal(data, &profile); err != nil {
		return map[string]any{"ok": false, "error": "That file is not a NetStar Launcher profile."}
	}
	if format, _ := profile["format"].(string); format != "netstar-profile" {
		return map[string]any{"ok": false, "error": "That file is not a NetStar Launcher profile."}
	}
	stores, ok := profile["stores"].(map[string]any)
	if !ok {
		return map[string]any{"ok": false, "error": "That file is not a NetStar Launcher profile."}
	}
	known := make([]string, 0, len(profileNames))
	for _, name := range profileNames {
		if _, present := stores[name]; present {
			known = append(known, name)
		}
	}
	if len(known) == 0 {
		return map[string]any{"ok": false, "error": "That profile has nothing NetStar Launcher recognises in it."}
	}
	if s.d.Confirm == nil || !s.d.Confirm(
		"NetStar Launcher",
		"Replace this profile with the one in the file?",
		"Settings, tiles, games and parental controls are replaced. NetStar Launcher restarts to read them. API keys are not in a profile and are left as they are.",
		"Replace and restart",
	) {
		return map[string]any{"ok": false, "cancelled": true}
	}
	for _, name := range known {
		if err := storefile.WriteJSON(filepath.Join(s.d.ProfileDir, name), stores[name], true); err != nil {
			return map[string]any{"ok": false, "error": "The profile could not be written: " + err.Error()}
		}
	}
	if s.d.Relaunch != nil {
		time.AfterFunc(300*time.Millisecond, s.d.Relaunch)
	}
	return map[string]any{"ok": true, "restarting": true}
}

// Diagnostics returns a short report for the About pane: the build, display,
// controller and phone facts, and the end of the log.
func (s *Shell) Diagnostics() string {
	prefs := s.settings.Load()
	info := s.Info()
	lines := []string{
		fmt.Sprintf("NetStar Launcher %s (%s)", info.Version, s.build.Describe()),
		fmt.Sprintf("Wails v3 · %s %s", info.Platform, info.Arch),
		fmt.Sprintf("Windowed: %v", s.windowed),
		fmt.Sprintf("Profile: %s", s.d.ProfileDir),
	}
	choices := []map[string]any{}
	if s.ListDisplays != nil {
		choices = s.ListDisplays()
	}
	displayLine := "Display: Windows did not report one"
	if current := currentDisplay(choices); current != nil {
		displayLine = fmt.Sprintf("Display: %v (%vx%v @ %vx)",
			current["label"], current["width"], current["height"], current["scale"])
	}
	lines = append(lines, displayLine)
	for _, entry := range choices {
		mark := " "
		if current, _ := entry["current"].(bool); current {
			mark = "*"
		}
		primary := ""
		if isPrimary, _ := entry["primary"].(bool); isPrimary {
			primary = " primary"
		}
		lines = append(lines, fmt.Sprintf("  %s %v %vx%v @ %vx%s",
			mark, entry["label"], entry["width"], entry["height"], entry["scale"], primary))
	}
	controller := "none"
	if s.ControllerAttached != nil && s.ControllerAttached() {
		controller = "attached"
	}
	lines = append(lines, fmt.Sprintf("Controller: %s", controller))
	hubs := "the harvest checked into the repo"
	if stamp := s.sites.Stamp(); stamp != nil {
		hubs = fmt.Sprintf("%v sites from FMHY, fetched %v", stamp["count"], stamp["at"])
	}
	lines = append(lines, "Hubs: "+hubs)
	kiosk := "off"
	if enabled, _ := prefs["kiosk"].(bool); enabled {
		kiosk = "on"
	}
	sounds := "on"
	if disabled, ok := prefs["sounds"].(bool); ok && !disabled {
		sounds = "off"
	}
	lines = append(lines, fmt.Sprintf("Kiosk: %s · sounds: %s", kiosk, sounds))
	lines = append(lines, "", "Recent log:")
	tail := logbook.Tail(s.d.ProfileDir, 80)
	if tail == "" {
		tail = "(empty)"
	}
	lines = append(lines, tail)
	return strings.Join(lines, "\n")
}

func currentDisplay(choices []map[string]any) map[string]any {
	for _, entry := range choices {
		if current, _ := entry["current"].(bool); current {
			return entry
		}
	}
	return nil
}

// CopyDiagnostics puts the diagnostics report on the clipboard.
func (s *Shell) CopyDiagnostics() map[string]any {
	if s.WriteClipboard == nil {
		return map[string]any{"ok": false, "error": "Diagnostics could not be copied."}
	}
	s.WriteClipboard(s.Diagnostics())
	return map[string]any{"ok": true}
}

// OpenLogs opens the logs folder in the OS file manager.
func (s *Shell) OpenLogs() map[string]any {
	folder := logbook.Folder(s.d.ProfileDir)
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return map[string]any{"ok": false, "error": "The log folder could not be opened."}
	}
	if s.d.OpenFolder == nil {
		return map[string]any{"ok": false, "error": "The log folder could not be opened."}
	}
	if err := s.d.OpenFolder(folder); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{"ok": true}
}
