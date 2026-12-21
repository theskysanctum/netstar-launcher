package pad

import (
	"log"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

// Pad guard constants. A launch that never puts a window up stops being a
// guard after this long.
const GuardArmMS = 30000

type guardEntry struct {
	Label    string
	Seen     bool
	AskedAt  int64 // unix milliseconds
	Restored bool
}

// Guard is the Windows PC-game pad guard ported from electron/pad-guard.js.
// A guarded game holds the pad by the executable its target resolves to,
// not by whatever window opens next.
type Guard struct {
	path    string
	mu      sync.Mutex
	loaded  bool
	holds   map[string]string // window handle -> executable image
	asked   map[string]*guardEntry
	lastAsk string
	resolve func(target string) string
	now     func() time.Time
	logf    func(string, ...any)
}

// NewGuard returns a guard store in the profile folder. resolve is the
// platform shortcut resolver (platform.ResolveShortcut); nil only resolves
// .exe targets by name.
func NewGuard(profileDir string, resolve func(string) string) *Guard {
	if resolve == nil {
		resolve = func(string) string { return "" }
	}
	return &Guard{
		path:    filepath.Join(profileDir, "pad-guard.json"),
		holds:   map[string]string{},
		asked:   map[string]*guardEntry{},
		resolve: resolve,
		now:     time.Now,
		logf:    log.Printf,
	}
}

func (g *Guard) File() string { return g.path }

func (g *Guard) loadLocked() {
	if g.loaded {
		return
	}
	g.loaded = true
	raw, _ := storefile.ReadJSON(g.path, nil).(map[string]any)
	if raw == nil {
		return
	}
	games, ok := raw["games"].(map[string]any)
	if !ok {
		return
	}
	for image, label := range games {
		name := strings.ToLower(image)
		if name == "" {
			continue
		}
		text, _ := label.(string)
		g.asked[name] = &guardEntry{
			Label: text, Seen: false, AskedAt: g.now().UnixMilli(), Restored: true,
		}
	}
}

func (g *Guard) saveLocked() {
	games := make(map[string]any, len(g.asked))
	for image, entry := range g.asked {
		games[image] = entry.Label
	}
	_ = storefile.WriteJSON(g.path, map[string]any{"games": games}, false)
}

// imageOf returns a window's executable base name in lower case.
func imageOf(window platform.Window) string {
	exe := window.Exe
	if exe == "" {
		exe = window.Process
	}
	base := filepath.Base(strings.ReplaceAll(exe, "\\", "/"))
	return strings.ToLower(base)
}

// ProgramName resolves a target to the executable name the guard watches:
// an .exe's base name, or the target of a .lnk shortcut. Anything else is
// left unguarded and returns "".
func (g *Guard) ProgramName(target string) string {
	file := strings.TrimSpace(target)
	lower := strings.ToLower(file)
	base := filepath.Base(strings.ReplaceAll(file, "\\", "/"))
	if strings.HasSuffix(lower, ".exe") {
		return base
	}
	if !strings.HasSuffix(lower, ".lnk") {
		return ""
	}
	resolved := strings.TrimSpace(g.resolve(file))
	if resolved == "" {
		return ""
	}
	resolvedBase := filepath.Base(strings.ReplaceAll(resolved, "\\", "/"))
	if !strings.HasSuffix(strings.ToLower(resolved), ".exe") {
		return ""
	}
	return resolvedBase
}

// Arm starts watching for a game's windows. It is called before the game
// starts, and the ask is written down so it survives a launcher restart.
func (g *Guard) Arm(label, target string) {
	g.mu.Lock()
	g.lastAsk = ""
	name := g.ProgramName(target)
	if name == "" {
		g.mu.Unlock()
		return
	}
	g.loadLocked()
	image := strings.ToLower(name)
	g.asked[image] = &guardEntry{
		Label: label, Seen: false, AskedAt: g.now().UnixMilli(),
	}
	g.lastAsk = image
	g.saveLocked()
	g.mu.Unlock()
}

// Cancel removes the most recent ask after its launch failed.
func (g *Guard) Cancel() {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.lastAsk == "" {
		return
	}
	delete(g.asked, g.lastAsk)
	g.lastAsk = ""
	g.saveLocked()
}

// Forget removes a game from the guard and releases any windows it holds.
func (g *Guard) Forget(target string) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	name := g.ProgramName(target)
	if name == "" {
		return false
	}
	g.loadLocked()
	image := strings.ToLower(name)
	changed := false
	if _, exists := g.asked[image]; exists {
		delete(g.asked, image)
		changed = true
	}
	for handle, held := range g.holds {
		if held == image {
			delete(g.holds, handle)
			changed = true
		}
	}
	if changed {
		g.saveLocked()
	}
	return changed
}

// Observe walks one window list: it forgets closed windows, holds the
// guarded game's windows and drops guards whose game never came or has gone.
func (g *Guard) Observe(windows []platform.Window) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.loadLocked()
	open := make(map[string]bool, len(windows))
	for _, window := range windows {
		open[window.Handle] = true
	}
	for handle := range g.holds {
		if !open[handle] {
			delete(g.holds, handle)
		}
	}
	changed := false
	now := g.now().UnixMilli()
	for image, entry := range g.asked {
		matched := make([]platform.Window, 0, 1)
		for _, window := range windows {
			if imageOf(window) == image {
				matched = append(matched, window)
			}
		}
		if len(matched) > 0 {
			for _, window := range matched {
				g.holds[window.Handle] = image
			}
			if !entry.Seen {
				entry.Seen = true
				changed = true
				if entry.Restored && g.logf != nil {
					label := entry.Label
					if label == "" {
						label = image
					}
					g.logf("Pad guard: %s was already running, so the virtual pad stays away", label)
				}
			}
			continue
		}
		if entry.Seen || now-entry.AskedAt > GuardArmMS {
			delete(g.asked, image)
			changed = true
		}
	}
	if changed {
		g.saveLocked()
	}
}

// Matches reports whether a window belongs to a guarded game.
func (g *Guard) Matches(window platform.Window) bool {
	if window.Handle == "" {
		return false
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if _, held := g.holds[window.Handle]; held {
		return true
	}
	g.loadLocked()
	image := imageOf(window)
	if image == "" {
		return false
	}
	_, asked := g.asked[image]
	return asked
}

// ResetForTest sets the guard's clock, logger and shortcut resolver. It is
// only used by package tests and never by the launcher.
func (g *Guard) ResetForTest(now func() time.Time, resolve func(string) string, logf func(string, ...any)) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if now != nil {
		g.now = now
	}
	if resolve != nil {
		g.resolve = resolve
	}
	if logf != nil {
		g.logf = logf
	}
}
