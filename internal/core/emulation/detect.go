package emulation

import (
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
)

// knownLaunchTemplates matches emulator-wiring.js KNOWN_LAUNCH_TEMPLATES.
// Matched by substring of the lower-case exe name; first match wins.
var knownLaunchTemplates = []struct {
	exeContains      string
	argumentTemplate string
}{
	{"dolphin", `-b -e "{rom}" -C Dolphin.Display.Fullscreen=True`},
	{"pcsx2", `-fullscreen "{rom}"`},
	{"rpcs3", `--no-gui --fullscreen "{rom}"`},
	{"shadps4", `--fullscreen true "{rom}"`},
	{"cemu", `-f -g "{rom}"`},
	{"vita3k", `--fullscreen "{rom}"`},
	{"xemu", `-full-screen -dvd_path "{rom}"`},
	{"xenia", `--fullscreen=true "{rom}"`},
	{"ruffle", `--fullscreen --scale=show-all --force-scale "{rom}"`},
	{"azahar", `-f "{rom}"`},
	{"melonds", `-f "{rom}"`},
	{"ppsspp", `--fullscreen "{rom}"`},
	{"mame", `-nowindow "{rom}"`},
	{"supermodel", `"{rom}" -fullscreen`},
	{"vpinballx", `-Play "{rom}"`},
}

// emulatorDef matches one row of emulator-wiring.js EMULATORS.
type emulatorDef struct {
	ID           string
	Name         string
	ExeNames     []string
	DirNames     []string
	Bios         bool
	Achievements bool
}

var emulatorDefs = []emulatorDef{
	{
		ID: "retroarch", Name: "RetroArch",
		ExeNames: []string{"retroarch.exe"},
		DirNames: []string{"RetroArch-Win64", "RetroArch", "retroarch"},
		Bios:     true, Achievements: true,
	},
	{
		ID: "pcsx2", Name: "PCSX2",
		ExeNames: []string{"pcsx2-qt.exe", "pcsx2.exe"},
		DirNames: []string{"PCSX2"},
		Bios:     true, Achievements: true,
	},
	{
		ID: "duckstation", Name: "DuckStation",
		ExeNames: []string{"duckstation-qt-x64-ReleaseLTCG.exe", "duckstation-qt-x64-Release.exe", "duckstation.exe"},
		DirNames: []string{"DuckStation"},
		Bios:     true, Achievements: false,
	},
	{
		ID: "melonds", Name: "melonDS",
		ExeNames: []string{"melonDS.exe"},
		DirNames: []string{"melonDS"},
		Bios:     true, Achievements: false,
	},
	{
		ID: "mame", Name: "MAME",
		ExeNames: []string{"mame.exe"},
		DirNames: []string{"mame", "MAME"},
		Bios:     true, Achievements: false,
	},
	{
		ID: "dolphin", Name: "Dolphin",
		ExeNames: []string{"Dolphin.exe"},
		DirNames: []string{"Dolphin-x64", "Dolphin"},
		Bios:     false, Achievements: true,
	},
	{
		ID: "rpcs3", Name: "RPCS3",
		ExeNames: []string{"rpcs3.exe"},
		DirNames: []string{"RPCS3", "rpcs3"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "shadps4", Name: "shadPS4",
		ExeNames: []string{"shadPS4.exe", "shadps4.exe"},
		DirNames: []string{"shadPS4", "shadps4"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "cemu", Name: "Cemu",
		ExeNames: []string{"Cemu.exe", "cemu.exe"},
		DirNames: []string{"Cemu", "cemu"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "vita3k", Name: "Vita3K",
		ExeNames: []string{"Vita3K.exe", "vita3k.exe"},
		DirNames: []string{"Vita3K", "vita3k"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "xemu", Name: "xemu",
		ExeNames: []string{"xemu.exe"},
		DirNames: []string{"xemu", "Xemu"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "xenia", Name: "Xenia",
		ExeNames: []string{"xenia.exe", "xenia_canary.exe"},
		DirNames: []string{"xenia", "Xenia", "xenia-canary"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "ruffle", Name: "Ruffle",
		ExeNames: []string{"ruffle.exe"},
		DirNames: []string{"ruffle", "Ruffle"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "azahar", Name: "Azahar",
		ExeNames: []string{"azahar.exe"},
		DirNames: []string{"azahar", "Azahar"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "ppsspp", Name: "PPSSPP",
		ExeNames: []string{"PPSSPPWindows64.exe", "PPSSPPWindows.exe", "ppsspp.exe"},
		DirNames: []string{"PPSSPP", "ppsspp"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "supermodel", Name: "Supermodel",
		ExeNames: []string{"Supermodel.exe", "supermodel.exe"},
		DirNames: []string{"Supermodel", "supermodel"},
		Bios:     false, Achievements: false,
	},
	{
		ID: "vpinballx", Name: "Visual Pinball",
		ExeNames: []string{"VPinballX64.exe", "VPinballX_GL64.exe", "VPinballX.exe", "VPinballX_GL.exe"},
		DirNames: []string{"Visual Pinball", "VPinballX", "vpinball"},
		Bios:     false, Achievements: false,
	},
}

// launchTemplate returns the launch template for an exe, matching
// emulator-wiring.js launchTemplate(): a template set to anything other than
// the untouched default is kept as written.
func launchTemplate(exePath, current string) string {
	if current != "" && current != defaultArgumentTemplate {
		return current
	}
	name := strings.ToLower(filepath.Base(exePath))
	if name != "" {
		for _, entry := range knownLaunchTemplates {
			if strings.Contains(name, entry.exeContains) {
				return entry.argumentTemplate
			}
		}
	}
	if current != "" {
		return current
	}
	return ""
}

// detectedEmulator is one emulator found on this PC.
type detectedEmulator struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	ExePath          string `json:"exePath"`
	InstallDir       string `json:"installDir"`
	Bios             bool   `json:"bios"`
	Achievements     bool   `json:"achievements"`
	ArgumentTemplate string `json:"argumentTemplate"`
}

func pathExists(path string) bool {
	if path == "" {
		return false
	}
	_, err := os.Stat(path)
	return err == nil
}

// isFile reports whether path is an existing file, not a folder. It keeps a
// case-insensitive macOS app folder such as RetroArch from matching the
// executable name retroarch.
func isFile(path string) bool {
	if path == "" {
		return false
	}
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func isDir(path string) bool {
	if path == "" {
		return false
	}
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

func absoluteLower(path string) string {
	abs, err := filepath.Abs(path)
	if err != nil {
		abs = filepath.Clean(path)
	}
	return strings.ToLower(abs)
}

// steamRoots returns Steam library common folders read from
// libraryfolders.vdf when present, like emulator-wiring.js steamRoots().
var steamPathPattern = regexp.MustCompile(`"path"\s+"([^"]+)"`)

func steamRoots(env func(string) string) []string {
	return steamRootsFor(runtime.GOOS, env)
}

func steamRootsFor(goos string, env func(string) string) []string {
	candidates := []string{}
	if value := env("ProgramFiles(x86)"); value != "" {
		candidates = append(candidates, filepath.Join(value, "Steam"))
	}
	if value := env("ProgramFiles"); value != "" {
		candidates = append(candidates, filepath.Join(value, "Steam"))
	}
	if value := env("LOCALAPPDATA"); value != "" {
		candidates = append(candidates, filepath.Join(value, "Steam"))
	}
	switch goos {
	case "darwin":
		if home := env("HOME"); home != "" {
			candidates = append(candidates, filepath.Join(home, "Library", "Application Support", "Steam"))
		}
	case "windows":
	default:
		if home := env("HOME"); home != "" {
			candidates = append(candidates,
				filepath.Join(home, ".steam", "steam"),
				filepath.Join(home, ".local", "share", "Steam"),
			)
		}
	}

	roots := []string{}
	seen := map[string]bool{}
	add := func(steamDir string) {
		common := filepath.Join(steamDir, "steamapps", "common")
		key := strings.ToLower(common)
		if !seen[key] && pathExists(common) {
			seen[key] = true
			roots = append(roots, common)
		}
	}

	for _, steamDir := range candidates {
		if !pathExists(steamDir) {
			continue
		}
		add(steamDir)
		text, err := os.ReadFile(filepath.Join(steamDir, "steamapps", "libraryfolders.vdf"))
		if err != nil {
			continue
		}
		for _, match := range steamPathPattern.FindAllStringSubmatch(string(text), -1) {
			path := strings.ReplaceAll(match[1], `\\`, `\`)
			add(path)
		}
	}
	return roots
}

// searchRoots returns the folders searched for emulators, in the same order as
// emulator-wiring.js searchRoots().
func searchRoots(env func(string) string, extraRoots []string) []string {
	return searchRootsFor(runtime.GOOS, env, extraRoots)
}

func searchRootsFor(goos string, env func(string) string, extraRoots []string) []string {
	roots := []string{}
	add := func(value string) {
		if value != "" {
			roots = append(roots, value)
		}
	}
	add(env("ProgramFiles"))
	add(env("ProgramFiles(x86)"))
	if value := env("LOCALAPPDATA"); value != "" {
		add(filepath.Join(value, "Programs"))
	}
	add(env("LOCALAPPDATA"))
	add(env("USERPROFILE"))
	switch goos {
	case "darwin":
		// macOS emulators live in the application folders or Homebrew's bin.
		if home := env("HOME"); home != "" {
			add(filepath.Join(home, "Applications"))
		}
		add("/Applications")
		add("/opt/homebrew/bin")
		add("/usr/local/bin")
	case "windows":
	default:
		// Linux emulators are usually on PATH or in /opt; the emulators folder
		// chosen in gaming.json arrives through extraRoots.
		if home := env("HOME"); home != "" {
			add(filepath.Join(home, ".local", "bin"))
		}
		add("/usr/local/bin")
		add("/usr/bin")
		add("/usr/games")
		add("/opt")
	}
	for _, root := range extraRoots {
		add(root)
	}
	for _, root := range steamRootsFor(goos, env) {
		add(root)
	}

	unique := []string{}
	seen := map[string]bool{}
	for _, root := range roots {
		key := absoluteLower(root)
		if seen[key] {
			continue
		}
		seen[key] = true
		unique = append(unique, root)
	}
	return unique
}

func subdirectories(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			names = append(names, entry.Name())
		}
	}
	sort.Strings(names)
	return names
}

// executablePlaces returns every folder an exe might sit in under one root:
// the root itself, a known folder name, then any folder one level down.
func executablePlaces(root string, def emulatorDef) []string {
	places := []string{root}
	seen := map[string]bool{absoluteLower(root): true}
	push := func(dir string) {
		key := absoluteLower(dir)
		if seen[key] {
			return
		}
		seen[key] = true
		places = append(places, dir)
	}
	for _, dirName := range def.DirNames {
		push(filepath.Join(root, dirName))
	}
	for _, dirName := range def.DirNames {
		dir := filepath.Join(root, dirName)
		for _, name := range subdirectories(dir) {
			push(filepath.Join(dir, name))
		}
	}
	return places
}

func describeEmulator(def emulatorDef, exePath string) detectedEmulator {
	return detectedEmulator{
		ID:               def.ID,
		Name:             def.Name,
		ExePath:          exePath,
		InstallDir:       filepath.Dir(exePath),
		Bios:             def.Bios,
		Achievements:     def.Achievements,
		ArgumentTemplate: launchTemplate(exePath, ""),
	}
}

// linuxExeNames lists the usual Linux executable names for emulators whose
// Windows names end in .exe. Matching is by emulator id.
var linuxExeNames = map[string][]string{
	"retroarch":   {"retroarch"},
	"pcsx2":       {"pcsx2-qt", "pcsx2"},
	"duckstation": {"duckstation-qt", "duckstation"},
	"melonds":     {"melonDS", "melonds"},
	"mame":        {"mame", "sdlmame"},
	"dolphin":     {"dolphin-emu"},
	"rpcs3":       {"rpcs3"},
	"shadps4":     {"shadps4", "shadPS4"},
	"cemu":        {"Cemu", "cemu"},
	"vita3k":      {"Vita3K", "vita3k"},
	"xemu":        {"xemu"},
	"ruffle":      {"ruffle"},
	"azahar":      {"azahar"},
	"ppsspp":      {"PPSSPPQt", "ppsspp", "PPSSPPSDL"},
	"supermodel":  {"supermodel"},
}

// ExecutableNames returns every executable name NetStar Launcher recognizes
// as an emulator, including the Linux and macOS app names. The pad owner
// state machine watches these names so an emulator's windows keep the pad
// away from the bridge's virtual pad.
func ExecutableNames() []string {
	seen := map[string]bool{}
	out := make([]string, 0, 64)
	add := func(name string) {
		name = strings.TrimSpace(name)
		if name == "" || seen[strings.ToLower(name)] {
			return
		}
		seen[strings.ToLower(name)] = true
		out = append(out, name)
	}
	for _, def := range emulatorDefs {
		for _, name := range def.ExeNames {
			add(name)
		}
		for _, name := range linuxExeNames[def.ID] {
			add(name)
		}
		for _, name := range darwinEmulatorApps[def.ID] {
			add(name)
			add(strings.TrimSuffix(name, ".app"))
		}
	}
	return out
}

// executableNames returns the file names tried for an emulator on this OS.
func executableNames(def emulatorDef) []string {
	return executableNamesFor(runtime.GOOS, def)
}

func executableNamesFor(goos string, def emulatorDef) []string {
	names := append([]string(nil), def.ExeNames...)
	if goos != "windows" {
		names = append(names, linuxExeNames[def.ID]...)
	}
	return names
}

// darwinEmulatorApps lists the usual macOS app-bundle names by emulator id.
var darwinEmulatorApps = map[string][]string{
	"retroarch":   {"RetroArch.app"},
	"pcsx2":       {"PCSX2.app", "PCSX2-Qt.app"},
	"duckstation": {"DuckStation.app"},
	"melonds":     {"melonDS.app"},
	"mame":        {"MAME.app"},
	"dolphin":     {"Dolphin.app"},
	"rpcs3":       {"RPCS3.app"},
	"shadps4":     {"shadPS4.app"},
	"cemu":        {"Cemu.app"},
	"vita3k":      {"Vita3K.app"},
	"xemu":        {"xemu.app"},
	"xenia":       {"Xenia.app", "Xenia Canary.app"},
	"ruffle":      {"Ruffle.app"},
	"azahar":      {"Azahar.app"},
	"ppsspp":      {"PPSSPP.app"},
	"supermodel":  {"Supermodel.app"},
	"vpinballx":   {"Visual Pinball.app", "VPinballX.app"},
}

// darwinApplicationDirs lists the folders that hold macOS app bundles.
func darwinApplicationDirs(env func(string) string) []string {
	dirs := []string{}
	if home := strings.TrimSpace(env("HOME")); home != "" {
		dirs = append(dirs, filepath.Join(home, "Applications"))
	}
	dirs = append(dirs, "/Applications")
	return dirs
}

// darwinEmulatorAppPath returns the first installed emulator app bundle, or "".
func darwinEmulatorAppPath(def emulatorDef, appDirs []string) string {
	for _, appDir := range appDirs {
		if appDir == "" {
			continue
		}
		for _, appName := range darwinEmulatorApps[def.ID] {
			candidate := filepath.Join(appDir, appName)
			if isDir(candidate) {
				return candidate
			}
		}
	}
	return ""
}

// detectEmulators finds the emulators installed on this PC, matching
// emulator-wiring.js detectEmulators(). overrides ({id: exePath}) wins, then
// the usual install roots and Steam libraries are searched.
func detectEmulators(overrides map[string]string, extraRoots []string, env func(string) string) []detectedEmulator {
	return detectEmulatorsFor(runtime.GOOS, overrides, extraRoots, env)
}

func detectEmulatorsFor(goos string, overrides map[string]string, extraRoots []string, env func(string) string) []detectedEmulator {
	roots := searchRootsFor(goos, env, extraRoots)
	appDirs := []string{}
	if goos == "darwin" {
		appDirs = darwinApplicationDirs(env)
	}
	found := make([]detectedEmulator, 0, len(emulatorDefs))

	for _, def := range emulatorDefs {
		if override := strings.TrimSpace(overrides[def.ID]); override != "" && pathExists(override) {
			found = append(found, describeEmulator(def, override))
			continue
		}

		matched := ""
		for _, root := range roots {
			for _, place := range executablePlaces(root, def) {
				for _, exeName := range executableNamesFor(goos, def) {
					candidate := filepath.Join(place, exeName)
					if isFile(candidate) {
						matched = candidate
						break
					}
				}
				if matched != "" {
					break
				}
			}
			if matched != "" {
				break
			}
		}
		if matched == "" && goos == "darwin" {
			matched = darwinEmulatorAppPath(def, appDirs)
		}
		if matched != "" {
			found = append(found, describeEmulator(def, matched))
		}
	}
	return found
}

func findDetected(found []detectedEmulator, id string) *detectedEmulator {
	for i := range found {
		if found[i].ID == id {
			return &found[i]
		}
	}
	return nil
}
