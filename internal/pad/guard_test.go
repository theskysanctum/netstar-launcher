package pad

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

func guardGames(t *testing.T, g *Guard) map[string]any {
	t.Helper()
	raw, err := os.ReadFile(g.File())
	if err != nil {
		if os.IsNotExist(err) {
			return map[string]any{}
		}
		t.Fatalf("read guard file: %v", err)
	}
	var payload struct {
		Games map[string]any `json:"games"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		t.Fatalf("parse guard file: %v\n%s", err, raw)
	}
	if payload.Games == nil {
		return map[string]any{}
	}
	return payload.Games
}

func TestGuardProgramName(t *testing.T) {
	g := NewGuard(t.TempDir(), func(target string) string {
		if target == `C:\Links\game.lnk` {
			return `D:\Apps\Game.exe`
		}
		if target == "broken.lnk" {
			return `C:\Apps\readme.txt`
		}
		return ""
	})
	if got := g.ProgramName(`C:\Games\My Game.EXE`); got != "My Game.EXE" {
		t.Fatalf("exe name = %q", got)
	}
	if got := g.ProgramName(`C:\Links\game.lnk`); got != "Game.exe" {
		t.Fatalf("lnk name = %q", got)
	}
	for _, target := range []string{"", "game.txt", "broken.lnk", "missing.lnk"} {
		if got := g.ProgramName(target); got != "" {
			t.Fatalf("ProgramName(%q) = %q, want empty", target, got)
		}
	}
}

func TestGuardArmObserveMatchesAndForget(t *testing.T) {
	dir := t.TempDir()
	now := time.Unix(1000, 0)
	resolve := func(string) string { return "" }
	g := NewGuard(dir, resolve)
	g.ResetForTest(func() time.Time { return now }, resolve, func(string, ...any) {})
	g.Arm("My Game", `/games/MyGame.exe`)
	if games := guardGames(t, g); games["mygame.exe"] != "My Game" {
		t.Fatalf("armed guard = %#v", games)
	}
	window := platform.Window{Handle: "42", PID: 7, Exe: `/games/MyGame.exe`, Process: "MyGame.exe", Title: "My Game"}
	other := platform.Window{Handle: "43", PID: 8, Exe: `/usr/bin/other`, Process: "other", Title: "Other"}
	if g.Matches(other) {
		t.Fatal("unrelated window matched before Observe")
	}
	g.Observe([]platform.Window{other, window})
	if !g.Matches(window) {
		t.Fatal("guarded game window not held after Observe")
	}
	if g.Matches(other) {
		t.Fatal("unrelated window held")
	}
	// A window with only the process name set still matches while the guard is armed.
	processOnly := platform.Window{Handle: "44", PID: 9, Process: "MyGame.exe"}
	g.Observe([]platform.Window{processOnly})
	if !g.Matches(processOnly) {
		t.Fatal("process-only window not held")
	}

	// A restarted guard reads the written ask and holds an already running game.
	var logs []string
	restored := NewGuard(dir, resolve)
	restored.ResetForTest(func() time.Time { return now }, resolve, func(format string, args ...any) {
		logs = append(logs, format)
	})
	restored.Observe([]platform.Window{window})
	if !restored.Matches(window) {
		t.Fatal("restored guard did not hold running game")
	}
	if len(logs) != 1 || logs[0] != "Pad guard: %s was already running, so the virtual pad stays away" {
		t.Fatalf("restored logs = %#v", logs)
	}
	// Once the game closes, the guard and its saved ask go away.
	restored.Observe(nil)
	if restored.Matches(window) {
		t.Fatal("guard should end when the game closes")
	}
	if games := guardGames(t, restored); len(games) != 0 {
		t.Fatalf("guard file should be empty: %#v", games)
	}
}

func TestGuardCancelExpiryAndForget(t *testing.T) {
	dir := t.TempDir()
	now := time.Unix(2000, 0)
	g := NewGuard(dir, nil)
	g.ResetForTest(func() time.Time { return now }, nil, func(string, ...any) {})
	g.Arm("Never Opens", `/games/never.exe`)
	g.Cancel()
	if games := guardGames(t, g); len(games) != 0 {
		t.Fatalf("Cancel left guard: %#v", games)
	}
	// Cancel without a launch is harmless.
	g.Cancel()

	g.Arm("Slow Game", `/games/slow.exe`)
	g.Observe(nil)
	if _, ok := guardGames(t, g)["slow.exe"]; !ok {
		t.Fatal("guard expired too early")
	}
	now = now.Add(GuardArmMS*time.Millisecond + time.Millisecond)
	g.Observe(nil)
	if games := guardGames(t, g); len(games) != 0 {
		t.Fatalf("guard did not expire: %#v", games)
	}

	g.Arm("Forget Me", `/games/forget.exe`)
	forgetWindow := platform.Window{Handle: "9", Exe: `/games/forget.exe`}
	g.Observe([]platform.Window{forgetWindow})
	if !g.Matches(forgetWindow) {
		t.Fatal("forget game should be held")
	}
	if !g.Forget(`/games/forget.exe`) {
		t.Fatal("Forget reported no change")
	}
	if g.Matches(forgetWindow) {
		t.Fatal("window still held after Forget")
	}
	if games := guardGames(t, g); len(games) != 0 {
		t.Fatalf("guard file after Forget: %#v", games)
	}
	if g.Forget(`/games/forget.exe`) {
		t.Fatal("second Forget should report no change")
	}
	// A target that cannot be resolved is never saved, and it clears lastAsk
	// so a later Cancel cannot remove an earlier ask.
	g.Arm("Valid", `/games/valid.exe`)
	g.Arm("Ignored", `/games/readme.txt`)
	if games := guardGames(t, g); games["valid.exe"] != "Valid" {
		t.Fatalf("ignored arm changed the guard: %#v", games)
	}
	g.Cancel()
	if games := guardGames(t, g); games["valid.exe"] != "Valid" {
		t.Fatalf("Cancel after unresolved arm removed the guard: %#v", games)
	}
	if filepath.Base(g.File()) != "pad-guard.json" {
		t.Fatalf("guard file = %s", g.File())
	}
}
