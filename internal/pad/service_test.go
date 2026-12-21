package pad

import (
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

func platformSnapshotForTest(exe string) platform.Snapshot {
	return platform.Snapshot{
		OK: true,
		Windows: []platform.Window{{
			Handle: "1", PID: 10, Exe: exe, Process: filepath.Base(strings.ReplaceAll(exe, "\\", "/")),
		}},
		Foreground: "1",
	}
}

func TestServiceSettingsAndReadOnlyMethods(t *testing.T) {
	dir := t.TempDir()
	service := NewService(dir)
	if got := service.Pointer(); got != DefaultPointer {
		t.Fatalf("pointer defaults = %#v", got)
	}
	pointer := service.SetPointer(map[string]any{"speed": 25})
	if pointer.Speed != 25 || pointer.Enabled != true {
		t.Fatalf("SetPointer = %#v", pointer)
	}
	if _, err := filepath.Glob(filepath.Join(dir, "pointer.json")); err != nil {
		t.Fatal(err)
	}

	// No bridge yet: lights use the global profile, status is empty, batteries empty.
	if got := service.CurrentLeds(); got != DefaultLeds {
		t.Fatalf("led defaults = %#v", got)
	}
	leds := service.SetLeds(map[string]any{"colour": "#ff0000", "pattern": 0x15})
	if leds != (Leds{Colour: "#ff0000", Pattern: 0x15}) {
		t.Fatalf("SetLeds = %#v", leds)
	}
	if got := service.CurrentLeds(); got != leds {
		t.Fatalf("CurrentLeds = %#v, want %#v", got, leds)
	}
	if caps := service.LedCaps(); caps["mirrored"] != false {
		t.Fatalf("LedCaps = %#v", caps)
	}

	if got := service.CurrentTriggers(); got != DefaultTriggers {
		t.Fatalf("trigger defaults = %#v", got)
	}
	triggers := service.SetTriggers(map[string]any{"left": map[string]any{"mode": "rigid", "strength": 70}})
	if triggers.Left != (TriggerSide{Mode: "rigid", Strength: 70}) || triggers.Right != DefaultTriggers.Right {
		t.Fatalf("SetTriggers = %#v", triggers)
	}
	if got := service.CurrentTriggers(); got != triggers {
		t.Fatalf("CurrentTriggers = %#v", got)
	}

	status := service.Controller()
	if status.Running || status.Pad || status.Controller != "" || status.Failure != "" {
		t.Fatalf("controller before start = %#v", status)
	}
	if rows := service.Batteries(); rows == nil || len(rows) != 0 {
		t.Fatalf("batteries before start = %#v", rows)
	}
	result := service.PhonePad(map[string]any{"buttons": []any{"a"}})
	if result["ok"] != false || !strings.Contains(result["error"].(string), "not running") {
		t.Fatalf("PhonePad before start = %#v", result)
	}
	if index := service.OwnPadIndex(); index != 1 {
		t.Fatalf("OwnPadIndex before start = %d", index)
	}
}

func TestServiceGuardHooksAndEmulatorNames(t *testing.T) {
	dir := t.TempDir()
	service := NewService(dir)
	service.SetEmulatorNames([]string{"RetroArch.exe", "Dolphin.exe"})
	service.ArmGuard("Game", `/games/Game.exe`)
	raw := guardGames(t, service.Guard)
	if raw["game.exe"] != "Game" {
		t.Fatalf("guard after Arm = %#v", raw)
	}
	service.ForgetGuard(`/games/Game.exe`)
	if raw = guardGames(t, service.Guard); len(raw) != 0 {
		t.Fatalf("guard after Forget = %#v", raw)
	}
	service.ArmGuard("Cancel Me", `/games/cancel.exe`)
	service.CancelGuard()
	if raw = guardGames(t, service.Guard); len(raw) != 0 {
		t.Fatalf("guard after Cancel = %#v", raw)
	}
	// The owner machine knows the emulator names handed to the service.
	state := service.Owner.Evaluate(
		platformSnapshotForTest("C:\\Emu\\RetroArch.exe"),
		nil,
	)
	if !state.Quiet || state.BridgeOut {
		t.Fatalf("RetroArch owner state = %#v", state)
	}
}

func TestServiceInjectPhoneKinds(t *testing.T) {
	dir := t.TempDir()
	service := NewService(dir)
	injector := newFakeInjector()
	service.injector = injector

	if err := service.InjectPhone("move", map[string]any{"dx": 5.0, "dy": -3.0}); err != nil {
		t.Fatalf("move: %v", err)
	}
	if err := service.InjectPhone("mouse", map[string]any{"button": "right", "down": true}); err != nil {
		t.Fatalf("mouse: %v", err)
	}
	if err := service.InjectPhone("click", map[string]any{}); err != nil {
		t.Fatalf("click: %v", err)
	}
	if err := service.InjectPhone("wheel", map[string]any{"amount": 120}); err != nil {
		t.Fatalf("wheel: %v", err)
	}
	if err := service.InjectPhone("type", map[string]any{"text": "hello"}); err != nil {
		t.Fatalf("type: %v", err)
	}
	if err := service.InjectPhone("key", map[string]any{"vk": 0x0d}); err != nil {
		t.Fatalf("key: %v", err)
	}
	if err := service.InjectPhone("combo", map[string]any{"vk": 0x25, "modifiers": []any{0x11, 0x10}}); err != nil {
		t.Fatalf("combo: %v", err)
	}
	if err := service.InjectPhone("combo", map[string]any{"vk": 0x25, "modifiers": []int{0x11}}); err != nil {
		t.Fatalf("combo int: %v", err)
	}
	if err := service.InjectPhone("nonsense", nil); err == nil || !strings.Contains(err.Error(), "unknown input kind") {
		t.Fatalf("unknown kind error = %v", err)
	}
	moves, buttons, wheels, texts, keys := injector.snapshot()
	if !reflect.DeepEqual(moves, [][2]int{{5, -3}}) {
		t.Fatalf("moves = %v", moves)
	}
	if !reflect.DeepEqual(buttons, []string{"right:down", "left:down", "left:up"}) {
		t.Fatalf("buttons = %v", buttons)
	}
	if !reflect.DeepEqual(wheels, []string{"v:120"}) {
		t.Fatalf("wheels = %v", wheels)
	}
	if !reflect.DeepEqual(texts, []string{"hello"}) {
		t.Fatalf("texts = %v", texts)
	}
	if !reflect.DeepEqual(keys, []string{"13:[]", "37:[17 16]", "37:[17]"}) {
		t.Fatalf("keys = %v", keys)
	}

	// An unavailable injector gives its reason instead of sending input.
	blocked := newFakeInjector()
	blocked.unavailable = "Input injection is limited to X11 sessions on Linux; this is a Wayland session."
	service.injector = blocked
	if err := service.InjectPhone("click", nil); err == nil || !strings.Contains(err.Error(), "Wayland") {
		t.Fatalf("blocked error = %v", err)
	}
	if moves, _, _, _, _ := blocked.snapshot(); len(moves) != 0 {
		t.Fatalf("blocked injector moved mouse: %v", moves)
	}
}

func TestPointerApplySettingsThroughService(t *testing.T) {
	// A running pointer receives saved settings immediately.
	rig := newPointerRig(t)
	rig.injector.unavailable = ""
	if status := rig.pointer.Start(); status["running"] != true {
		t.Fatalf("start = %#v", status)
	}
	defer rig.pointer.Stop()
	updated := DefaultPointer
	updated.Enabled = false
	rig.pointer.ApplySettings(updated)
	rig.pointer.mu.Lock()
	current := rig.pointer.settings
	rig.pointer.mu.Unlock()
	if current != updated {
		t.Fatalf("settings not applied: %#v", current)
	}
}
