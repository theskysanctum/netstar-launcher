package pad

import (
	"testing"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

func TestOwnerMachineStates(t *testing.T) {
	m := NewOwnerMachine(100)
	m.SetEmulatorNames([]string{"RetroArch.exe", "Ryujinx.exe", "RetroArch.app"})
	chrome := platform.Window{Handle: "1", PID: 11, Exe: `C:\Program Files\Chrome\chrome.exe`, Process: "chrome.exe"}
	launcher := platform.Window{Handle: "9", PID: 100, Exe: `C:\NetStar\netstar-launcher.exe`, Process: "netstar-launcher.exe"}
	retro := platform.Window{Handle: "2", PID: 12, Exe: `C:\Emu\RetroArch.exe`, Process: "RetroArch.exe", Title: "RetroArch"}
	ryujinx := platform.Window{Handle: "3", PID: 13, Exe: `C:\Emu\Ryujinx.exe`, Process: "Ryujinx.exe", Title: "Ryujinx"}

	// No owner open, unrelated window in front.
	state := m.Evaluate(platform.Snapshot{OK: true, Windows: []platform.Window{chrome, launcher}, Foreground: "1"}, nil)
	if state != (OwnerState{}) {
		t.Fatalf("idle state = %#v", state)
	}

	// RetroArch is an owner that reads the bridge's virtual pad: quiet, but not bridge-out.
	state = m.Evaluate(platform.Snapshot{OK: true, Windows: []platform.Window{retro, launcher}, Foreground: "2"}, nil)
	want := OwnerState{Quiet: true, GameOpen: true, BridgeOut: false, FeedOwner: true, OwnerFront: true}
	if state != want {
		t.Fatalf("retro front state = %#v, want %#v", state, want)
	}

	// Another emulator in front unplugs the virtual pad.
	state = m.Evaluate(platform.Snapshot{OK: true, Windows: []platform.Window{ryujinx, launcher}, Foreground: "3"}, nil)
	want = OwnerState{Quiet: true, GameOpen: true, BridgeOut: true, FeedOwner: true, OwnerFront: true}
	if state != want {
		t.Fatalf("ryujinx front state = %#v, want %#v", state, want)
	}

	// An owner behind another app still holds the pad quiet, but does not take the feed.
	state = m.Evaluate(platform.Snapshot{OK: true, Windows: []platform.Window{chrome, ryujinx, launcher}, Foreground: "1"}, nil)
	want = OwnerState{Quiet: true, GameOpen: true, BridgeOut: true, FeedOwner: false, OwnerFront: false}
	if state != want {
		t.Fatalf("owner behind state = %#v, want %#v", state, want)
	}

	// NetStar Launcher in front over an owner keeps the feed with the owner.
	state = m.Evaluate(platform.Snapshot{OK: true, Windows: []platform.Window{launcher, ryujinx}, Foreground: "9"}, nil)
	want = OwnerState{Quiet: true, GameOpen: true, BridgeOut: true, FeedOwner: true, OwnerFront: false}
	if state != want {
		t.Fatalf("launcher over owner state = %#v, want %#v", state, want)
	}

	// A mixed set with RetroArch and another emulator keeps the virtual pad in.
	state = m.Evaluate(platform.Snapshot{OK: true, Windows: []platform.Window{retro, ryujinx}, Foreground: "2"}, nil)
	if state.BridgeOut {
		t.Fatalf("RetroArch should keep the virtual pad in: %#v", state)
	}

	// A failed snapshot holds every answer, never flickering the pad back.
	held := m.Evaluate(platform.Snapshot{OK: false, Foreground: "1"}, nil)
	if held != state || m.State() != state {
		t.Fatalf("failed snapshot changed state: got %#v held %#v", held, m.State())
	}
}

func TestOwnerMachineNamesAndGuard(t *testing.T) {
	m := NewOwnerMachine(5)
	m.SetEmulatorNames([]string{"RetroArch.exe", "RetroArch.app", "Dolphin.exe"})
	// Process-only windows and app bundle binaries count as emulators.
	for _, window := range []platform.Window{
		{Handle: "1", PID: 1, Exe: `/usr/bin/retroarch`},
		{Handle: "2", PID: 2, Process: "dolphin.exe"},
		{Handle: "3", PID: 3, Exe: `/Applications/RetroArch.app/Contents/MacOS/RetroArch`},
		{Handle: "4", PID: 4, Exe: `C:\Emu\RETROARCH.EXE`},
	} {
		state := m.Evaluate(platform.Snapshot{OK: true, Windows: []platform.Window{window}, Foreground: window.Handle}, nil)
		if !state.Quiet {
			t.Fatalf("window %#v was not treated as an emulator owner: %#v", window, state)
		}
	}
	// RetroArch's app binary does not match a different process name.
	if ReadsVirtualPad(platform.Window{Exe: `/usr/bin/retroarch`}) != true {
		t.Fatal("retroarch without extension should read the virtual pad")
	}
	if ReadsVirtualPad(platform.Window{Exe: `C:\Emu\RetroArch.exe`}) != true {
		t.Fatal("RetroArch.exe should read the virtual pad")
	}
	if ReadsVirtualPad(platform.Window{Exe: `C:\Emu\Dolphin.exe`}) {
		t.Fatal("Dolphin should read the controller itself")
	}

	// A guarded PC game is an owner while its window is open, then releases.
	dir := t.TempDir()
	guard := NewGuard(dir, nil)
	guard.ResetForTest(func() time.Time { return time.Unix(3000, 0) }, nil, func(string, ...any) {})
	guard.Arm("Guarded", `/games/guarded.exe`)
	gameWindow := platform.Window{Handle: "7", PID: 70, Exe: `/games/guarded.exe`, Title: "Guarded"}
	state := m.Evaluate(platform.Snapshot{OK: true, Windows: []platform.Window{gameWindow}, Foreground: "7"}, guard)
	want := OwnerState{Quiet: true, GameOpen: true, BridgeOut: true, FeedOwner: true, OwnerFront: true}
	if state != want {
		t.Fatalf("guarded state = %#v, want %#v", state, want)
	}
	guard.Forget(`/games/guarded.exe`)
	state = m.Evaluate(platform.Snapshot{OK: true, Windows: []platform.Window{gameWindow}, Foreground: "7"}, guard)
	if state != (OwnerState{}) {
		t.Fatalf("guard should release game: %#v", state)
	}
}

func TestMatchImage(t *testing.T) {
	if !MatchImage(platform.Window{Exe: `C:\Apps\Game.exe`}, "game.exe") {
		t.Fatal("MatchImage should ignore case and folder")
	}
	if MatchImage(platform.Window{Exe: `C:\Apps\Other.exe`}, "game.exe") {
		t.Fatal("MatchImage matched the wrong name")
	}
}
