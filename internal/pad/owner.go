package pad

import (
	"path/filepath"
	"strings"
	"sync"

	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

// OwnerState is one answer from the pad ownership state machine, matching
// the fields watchPadOwners computes in electron/main.js.
type OwnerState struct {
	// Quiet is true while any pad owner (an emulator, or a guarded game's
	// window) is open anywhere on the desktop. The pointer mapping and the
	// feed's owner flag go quiet while it is true.
	Quiet bool
	// GameOpen mirrors Quiet for the light re-apply check.
	GameOpen bool
	// BridgeOut is true while an owner that reads the controller itself is
	// open; the virtual pad is unplugged while it is true. RetroArch reads the
	// bridge's pad, so it never sets this.
	BridgeOut bool
	// FeedOwner is true when an owner has the front, or a NetStar Launcher
	// window is in front while an owner is open (so the owner behind a panel
	// has not lost the front). Programs reading the loopback feed then stop
	// acting on the samples.
	FeedOwner bool
	// OwnerFront is true only when an owner's own window is in front; the
	// keyboard's L3 toggle refuses to open over it.
	OwnerFront bool
}

// OwnerMachine is the one owner/one writer state machine for the pad.
type OwnerMachine struct {
	mu           sync.Mutex
	selfPID      int
	emulatorExes map[string]bool
	state        OwnerState
}

// NewOwnerMachine returns a machine that knows this process's PID so its own
// windows are never mistaken for a game.
func NewOwnerMachine(selfPID int) *OwnerMachine {
	return &OwnerMachine{selfPID: selfPID, emulatorExes: map[string]bool{}}
}

func imageBase(window platform.Window) string {
	exe := window.Exe
	if exe == "" {
		exe = window.Process
	}
	return strings.ToLower(filepath.Base(strings.ReplaceAll(exe, "\\", "/")))
}

// SetEmulatorNames replaces the executable names that count as pad owners.
// Names are matched case-insensitively on the executable base name, with and
// without an .exe suffix.
func (m *OwnerMachine) SetEmulatorNames(names []string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	set := make(map[string]bool, len(names)*2)
	for _, raw := range names {
		name := strings.ToLower(strings.TrimSpace(raw))
		if name == "" {
			continue
		}
		name = filepath.Base(strings.ReplaceAll(name, "\\", "/"))
		set[name] = true
		set[strings.TrimSuffix(name, ".exe")] = true
		// macOS app bundles name their binary inside Contents/MacOS.
		if strings.HasSuffix(name, ".app") {
			base := strings.TrimSuffix(name, ".app")
			set[base] = true
			set[strings.ToLower(strings.TrimSuffix(base, ".exe"))] = true
		}
	}
	m.emulatorExes = set
}

func (m *OwnerMachine) isEmulator(window platform.Window) bool {
	image := imageBase(window)
	if image == "" {
		return false
	}
	if m.emulatorExes[image] {
		return true
	}
	return m.emulatorExes[strings.TrimSuffix(image, ".exe")]
}

// ReadsVirtualPad reports whether a window belongs to an emulator that plays
// through the bridge's virtual pad. RetroArch is the one such emulator.
func ReadsVirtualPad(window platform.Window) bool {
	image := strings.TrimSuffix(imageBase(window), ".exe")
	return image == "retroarch"
}

// State returns the last evaluated answer.
func (m *OwnerMachine) State() OwnerState {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.state
}

// Evaluate runs one ownership pass. When snapshot.OK is false the previous
// answer is held unchanged, because a failed window-list probe must never
// put the virtual pad back into a game that is still open.
func (m *OwnerMachine) Evaluate(snapshot platform.Snapshot, guard *Guard) OwnerState {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !snapshot.OK {
		return m.state
	}
	if guard != nil {
		guard.Observe(snapshot.Windows)
	}
	owners := make([]platform.Window, 0)
	for _, window := range snapshot.Windows {
		if m.isEmulator(window) || (guard != nil && guard.Matches(window)) {
			owners = append(owners, window)
		}
	}
	quiet := len(owners) > 0
	bridgeOut := false
	if quiet {
		bridgeOut = true
		for _, window := range owners {
			if ReadsVirtualPad(window) {
				bridgeOut = false
				break
			}
		}
	}
	front := snapshot.Foreground
	frontItemFound := false
	frontPID := 0
	for _, window := range snapshot.Windows {
		if window.Handle == front {
			frontItemFound = true
			frontPID = window.PID
			break
		}
	}
	frontIsNetStar := frontItemFound && m.selfPID != 0 && frontPID == m.selfPID
	elsewhere := false
	owned := false
	for _, window := range owners {
		if front != "" && window.Handle == front {
			owned = true
			elsewhere = true
			break
		}
	}
	if !elsewhere && frontIsNetStar && quiet {
		elsewhere = true
	}
	m.state = OwnerState{
		Quiet:      quiet,
		GameOpen:   quiet,
		BridgeOut:  bridgeOut,
		FeedOwner:  elsewhere,
		OwnerFront: owned,
	}
	return m.state
}

// MatchImage reports whether a window's executable image equals want,
// case-insensitively. Used by tests and diagnostics.
func MatchImage(window platform.Window, want string) bool {
	return imageBase(window) == strings.ToLower(want)
}
