// Package gamingpaths keeps the shared folders of the NetStar family:
// gaming.json in the NetStar profile. The launcher, Store, Downloads, ROMs and
// Setup all read and write the same file, so a folder chosen in one program
// is the folder the others use.
//
// Older programs saved their folders in their own files. A key the shared
// file has not answered yet is taken from the first old file that has one,
// and is written to the shared file, so the import happens once per machine
// and a shared value always wins.
package gamingpaths

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// FileName is the shared paths file inside the profile folder.
const FileName = "gaming.json"

// Paths are the shared folders.
type Paths struct {
	RomsRoot      string   `json:"romsRoot"`
	EmulatorsRoot string   `json:"emulatorsRoot"`
	Pools         []string `json:"pools"`
}

type legacyEntry struct {
	program string
	file    string
	keys    map[string]string
}

var legacy = []legacyEntry{
	{program: "NetStar ROMs", file: "roms.json", keys: map[string]string{"romsRoot": "romsRoot"}},
	{program: "NetStar Downloads", file: "downloads.json", keys: map[string]string{"romsRoot": "romsRoot"}},
	{program: "NetStar Store", file: "store.json", keys: map[string]string{"emulatorsRoot": "installRoot", "romsRoot": "romsRoot"}},
	{program: "NetStar Setup", file: "setup.json", keys: map[string]string{"romsRoot": "romsRoot"}},
}

// Store is gaming.json. All access goes through its mutex.
type Store struct {
	mu      sync.Mutex
	appData string
	profile string
}

// New returns the paths store. profileDir is the netstar-shell profile folder;
// the legacy files sit next to it in appData.
func New(profileDir string) *Store {
	return &Store{
		profile: profileDir,
		appData: filepath.Dir(profileDir),
	}
}

// File returns the path of gaming.json.
func (s *Store) File() string { return filepath.Join(s.profile, FileName) }

// Defaults are the folders a fresh profile uses.
func Defaults() Paths {
	home, err := os.UserHomeDir()
	if err != nil {
		home = "."
	}
	base := filepath.Join(home, "NetStar Shell")
	return Paths{
		RomsRoot:      filepath.Join(base, "ROMs"),
		EmulatorsRoot: filepath.Join(base, "Emulators"),
		Pools:         []string{},
	}
}

// Normalize keeps absolute folders, removes repeats, and drops a pool that
// is the games folder itself (it would list every game twice).
func Normalize(input Paths) Paths {
	base := Defaults()
	romsRoot := absolute(input.RomsRoot)
	if romsRoot == "" {
		romsRoot = base.RomsRoot
	}
	emulatorsRoot := absolute(input.EmulatorsRoot)
	if emulatorsRoot == "" {
		emulatorsRoot = base.EmulatorsRoot
	}
	pools := []string{}
	for _, raw := range input.Pools {
		folder := absolute(raw)
		if folder == "" || strings.EqualFold(folder, romsRoot) {
			continue
		}
		seen := false
		for _, kept := range pools {
			if strings.EqualFold(kept, folder) {
				seen = true
				break
			}
		}
		if !seen {
			pools = append(pools, folder)
		}
	}
	return Paths{RomsRoot: romsRoot, EmulatorsRoot: emulatorsRoot, Pools: pools}
}

// Read returns the normalized shared folders, importing missing keys from the
// older programs' files once.
func (s *Store) Read() Paths {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readLocked()
}

// Write saves the normalized folders.
func (s *Store) Write(next Paths) Paths {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.persistLocked(Normalize(next))
}

// Describe returns the folders with whether each one exists on disk.
func (s *Store) Describe() map[string]any {
	paths := s.Read()
	pools := make([]map[string]any, 0, len(paths.Pools))
	for _, folder := range paths.Pools {
		pools = append(pools, map[string]any{"folder": folder, "exists": isDir(folder)})
	}
	return map[string]any{
		"romsRoot":            paths.RomsRoot,
		"emulatorsRoot":       paths.EmulatorsRoot,
		"romsRootExists":      isDir(paths.RomsRoot),
		"emulatorsRootExists": isDir(paths.EmulatorsRoot),
		"pools":               pools,
	}
}

// RomRoots returns the games folder first, then the pools without repeats.
func (s *Store) RomRoots() []string {
	paths := s.Read()
	roots := []string{paths.RomsRoot}
	for _, pool := range paths.Pools {
		duplicate := false
		for _, kept := range roots {
			if strings.EqualFold(kept, pool) {
				duplicate = true
				break
			}
		}
		if !duplicate {
			roots = append(roots, pool)
		}
	}
	return roots
}

// EmulatorRoots returns one folder per sub-folder of the emulators root, plus
// the root itself, because Store installs as Emulators/<emulator>/<program>.
func (s *Store) EmulatorRoots() []string {
	paths := s.Read()
	roots := []string{}
	entries, err := os.ReadDir(paths.EmulatorsRoot)
	if err == nil {
		for _, entry := range entries {
			if entry.IsDir() {
				roots = append(roots, filepath.Join(paths.EmulatorsRoot, entry.Name()))
			}
		}
	}
	return append(roots, paths.EmulatorsRoot)
}

// Apply points the games or emulators folder somewhere else, or adds a pool.
// The reply is {ok, paths} or {ok, error}.
func (s *Store) Apply(kind, folder string) map[string]any {
	target := absolute(folder)
	if target == "" {
		return map[string]any{"ok": false, "error": "Choose a folder first."}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	paths := s.readLocked()
	switch kind {
	case "roms":
		paths.RomsRoot = target
	case "emulators":
		paths.EmulatorsRoot = target
	case "pool":
		paths.Pools = append(paths.Pools, target)
	default:
		return map[string]any{"ok": false, "error": "That is not a folder NetStar Launcher knows."}
	}
	s.persistLocked(Normalize(paths))
	return map[string]any{"ok": true, "paths": s.describeLocked()}
}

// RemovePool drops one pool folder. The reply is {ok, paths}.
func (s *Store) RemovePool(folder string) map[string]any {
	target := absolute(folder)
	s.mu.Lock()
	defer s.mu.Unlock()
	paths := s.readLocked()
	kept := make([]string, 0, len(paths.Pools))
	for _, pool := range paths.Pools {
		if !strings.EqualFold(pool, target) {
			kept = append(kept, pool)
		}
	}
	paths.Pools = kept
	s.persistLocked(Normalize(paths))
	return map[string]any{"ok": true, "paths": s.describeLocked()}
}

// Titles and button labels for the folder picker, by kind.
var chooser = map[string]struct {
	title  string
	button string
}{
	"roms":      {"Choose the games folder", "Use folder"},
	"emulators": {"Choose the emulators folder", "Use folder"},
	"pool":      {"Add a folder of ROMs", "Add folder"},
}

// Choose describes the picker for a kind so the entry point can show it.
// ok is false when the kind is not known.
func (s *Store) Choose(kind string) (title, button, start string, ok bool) {
	labels, known := chooser[kind]
	if !known {
		return "", "", "", false
	}
	paths := s.Read()
	start = paths.RomsRoot
	if kind == "emulators" {
		start = paths.EmulatorsRoot
	}
	return labels.title, labels.button, start, true
}

func (s *Store) describeLocked() map[string]any {
	paths := s.readLocked()
	pools := make([]map[string]any, 0, len(paths.Pools))
	for _, folder := range paths.Pools {
		pools = append(pools, map[string]any{"folder": folder, "exists": isDir(folder)})
	}
	return map[string]any{
		"romsRoot":            paths.RomsRoot,
		"emulatorsRoot":       paths.EmulatorsRoot,
		"romsRootExists":      isDir(paths.RomsRoot),
		"emulatorsRootExists": isDir(paths.EmulatorsRoot),
		"pools":               pools,
	}
}

func (s *Store) readLocked() Paths {
	raw := map[string]any{}
	if saved, ok := storefile.ReadJSON(s.File(), nil).(map[string]any); ok {
		raw = saved
	}
	paths := Normalize(pathsFrom(raw))
	missing := []string{}
	if strings.TrimSpace(asString(raw["romsRoot"])) == "" {
		missing = append(missing, "romsRoot")
	}
	if strings.TrimSpace(asString(raw["emulatorsRoot"])) == "" {
		missing = append(missing, "emulatorsRoot")
	}
	if len(missing) == 0 {
		return paths
	}
	found := s.legacyFolders()
	patch := false
	for _, key := range missing {
		value, ok := found[key]
		if !ok || value == "" {
			continue
		}
		if key == "romsRoot" {
			paths.RomsRoot = value
		} else if key == "emulatorsRoot" {
			paths.EmulatorsRoot = value
		}
		patch = true
	}
	if !patch {
		return paths
	}
	return s.persistLocked(Normalize(paths))
}

func (s *Store) persistLocked(paths Paths) Paths {
	_ = storefile.WriteJSON(s.File(), paths, true)
	return paths
}

func (s *Store) legacyFolders() map[string]string {
	found := map[string]string{}
	for _, entry := range legacy {
		data, err := os.ReadFile(filepath.Join(s.appData, entry.program, entry.file))
		if err != nil {
			continue
		}
		var saved map[string]any
		if json.Unmarshal(data, &saved) != nil {
			continue
		}
		for sharedKey, savedKey := range entry.keys {
			value := strings.TrimSpace(asString(saved[savedKey]))
			if _, exists := found[sharedKey]; !exists && value != "" {
				found[sharedKey] = value
			}
		}
	}
	return found
}

func pathsFrom(raw map[string]any) Paths {
	paths := Paths{
		RomsRoot:      asString(raw["romsRoot"]),
		EmulatorsRoot: asString(raw["emulatorsRoot"]),
	}
	if pools, ok := raw["pools"].([]any); ok {
		for _, pool := range pools {
			if text, ok := pool.(string); ok {
				paths.Pools = append(paths.Pools, text)
			}
		}
	}
	return paths
}

func asString(value any) string {
	text, _ := value.(string)
	return text
}

func absolute(value string) string {
	text := strings.TrimSpace(value)
	if text == "" {
		return ""
	}
	abs, err := filepath.Abs(text)
	if err != nil {
		return filepath.Clean(text)
	}
	return abs
}

func isDir(folder string) bool {
	info, err := os.Stat(folder)
	return err == nil && info.IsDir()
}
