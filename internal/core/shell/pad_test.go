package shell

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func readGuardFile(t *testing.T, path string) map[string]any {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return map[string]any{}
		}
		t.Fatalf("read pad guard: %v", err)
	}
	var payload struct {
		Games map[string]any `json:"games"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		t.Fatalf("parse pad guard: %v\n%s", err, raw)
	}
	if payload.Games == nil {
		return map[string]any{}
	}
	return payload.Games
}

func TestPadLayerBoundMethodsAndGuardWiring(t *testing.T) {
	rec := &launchRecorder{}
	s := newTestShell(t, rec)

	if got := s.Pointer(); got.Speed != 18 || !got.Enabled {
		t.Fatalf("pointer defaults = %#v", got)
	}
	if got := s.SetPointer(map[string]any{"speed": 30, "enabled": true}); got.Speed != 30 {
		t.Fatalf("SetPointer = %#v", got)
	}
	leds := s.SetLeds(map[string]any{"colour": "#ff8800", "pattern": 0x04})
	if leds.Colour != "#ff8800" || s.Leds().Colour != "#ff8800" {
		t.Fatalf("leds = %#v / %#v", leds, s.Leds())
	}
	if caps := s.LedCaps(); caps["mirrored"] != false {
		t.Fatalf("LedCaps = %#v", caps)
	}
	triggers := s.SetTriggers(map[string]any{"right": map[string]any{"mode": "pulse", "strength": 40}})
	if triggers.Right.Mode != "pulse" || s.Triggers().Right.Strength != 40 {
		t.Fatalf("triggers = %#v / %#v", triggers, s.Triggers())
	}
	status := s.Controller()
	if status.Running || status.Failure != "" {
		t.Fatalf("Controller = %#v", status)
	}
	if rows := s.ControllerBattery(); rows == nil || len(rows) != 0 {
		t.Fatalf("ControllerBattery = %#v", rows)
	}
	if result := s.ShowKeyboard("pin"); result["ok"] != true || result["open"] != true || result["mode"] != "pin" {
		t.Fatalf("ShowKeyboard = %#v", result)
	}
	if result := s.CloseKeyboard(); result["ok"] != true {
		t.Fatalf("CloseKeyboard = %#v", result)
	}
	s.AskKeyboardPad("pin")
	s.SetSettingsVisible(true)
	s.SetPinVisible(true)
	if s.pad.OwnPadIndex() != 1 {
		t.Fatalf("OwnPadIndex = %d", s.pad.OwnPadIndex())
	}
	if s.emulation.PadIndex == nil {
		t.Fatal("emulation PadIndex callback not wired")
	}
	if s.games.OnGuardArm == nil || s.games.OnGuardCancel == nil || s.games.OnGuardForget == nil {
		t.Fatal("games guard callbacks not wired")
	}

	// A guarded PC game arms the pad guard on launch, and edits/removal forget it.
	exe := filepath.Join(t.TempDir(), "MyGame.exe")
	if err := os.WriteFile(exe, []byte("MZ"), 0o644); err != nil {
		t.Fatal(err)
	}
	s.d.PickFile = func(title, button, start string) (string, bool) { return exe, true }
	added := s.AddPcGame("My Game", map[string]any{})
	if added["ok"] != true {
		t.Fatalf("AddPcGame = %#v", added)
	}
	id := ""
	if rows, ok := added["entries"].([]map[string]any); ok && len(rows) > 0 {
		id, _ = rows[0]["id"].(string)
	}
	if id == "" {
		t.Fatalf("no game id in %#v", added)
	}
	guardPath := filepath.Join(s.d.ProfileDir, "pad-guard.json")
	if launched := s.LaunchMyGame(id); launched["ok"] != true {
		t.Fatalf("LaunchMyGame = %#v", launched)
	}
	if len(rec.files) != 1 || rec.files[0] != exe {
		t.Fatalf("LaunchFile calls = %v", rec.files)
	}
	if games := readGuardFile(t, guardPath); games["mygame.exe"] != "My Game" {
		t.Fatalf("guard after launch = %#v", games)
	}
	// Turning the guard off forgets the game at once.
	if edited := s.EditGame(id, map[string]any{"padGuard": false}); edited["ok"] != true {
		t.Fatalf("EditGame = %#v", edited)
	}
	if games := readGuardFile(t, guardPath); len(games) != 0 {
		t.Fatalf("guard after opt-out = %#v", games)
	}
	// Turning it back on and launching, then removing the game, forgets it too.
	if edited := s.EditGame(id, map[string]any{"padGuard": true}); edited["ok"] != true {
		t.Fatalf("EditGame re-enable = %#v", edited)
	}
	if launched := s.LaunchMyGame(id); launched["ok"] != true {
		t.Fatalf("second LaunchMyGame = %#v", launched)
	}
	if games := readGuardFile(t, guardPath); games["mygame.exe"] != "My Game" {
		t.Fatalf("guard after second launch = %#v", games)
	}
	if removed := s.RemoveGame(id); removed["ok"] != true {
		t.Fatalf("RemoveGame = %#v", removed)
	}
	if games := readGuardFile(t, guardPath); len(games) != 0 {
		t.Fatalf("guard after remove = %#v", games)
	}
}
