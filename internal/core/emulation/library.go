package emulation

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// A multi-disc set nests a folder or two; a runaway tree must not freeze the
// shell, so the scan stops descending at this depth and stops collecting at
// this many files, like library.js.
const (
	defaultMaxDepth = 3
	defaultMaxGames = 20000
)

type romGame struct {
	Title     string
	File      string
	Path      string
	Extension string
	Bytes     int64
}

// launcherInfo is one resolved launcher: the exe and argument template.
type launcherInfo struct {
	EmulatorPath     string
	ArgumentTemplate string
	Source           string
	Core             string
	Pending          string
	PendingList      []string
}

// standaloneIDs maps Batocera emulator names to the detected emulator id, like
// emulation.js STANDALONE_IDS.
var standaloneIDs = map[string]string{
	"mame":             "mame",
	"dolphin":          "dolphin",
	"dolphin_triforce": "dolphin",
	"pcsx2":            "pcsx2",
	"duckstation":      "duckstation",
	"melonds":          "melonds",
	"rpcs3":            "rpcs3",
	"cemu":             "cemu",
	"xemu":             "xemu",
	"xenia":            "xenia",
	"xenia-canary":     "xenia",
	"vita3k":           "vita3k",
	"ppsspp":           "ppsspp",
	"supermodel":       "supermodel",
	"ryujinx":          "ryujinx",
	"yuzu":             "yuzu",
	"citra":            "citra",
	"cxbx":             "cxbx",
	"cxbx-reloaded":    "cxbx",
	"redream":          "redream",
	"flycast":          "flycast",
	"mupen64plus":      "mupen64plus",
	"solarus-run":      "solarus",
	"scummvm-run":      "scummvm",
	"easyrpg-player":   "easyrpg",
	"pico-8":           "pico8",
}

// batoceraLaunch returns what Batocera would start the platform with on this
// machine, matching emulation.js batoceraLaunch(). Pending is set when nothing
// is installed yet and the first named core would have to be fetched first.
func batoceraLaunch(slug string, found []detectedEmulator, t *tables) *launcherInfo {
	entries := t.systemEntries(slug)
	retroArch := findDetected(found, "retroarch")

	for _, entry := range entries {
		if entry.Emulator == "libretro" {
			if retroArch == nil {
				continue
			}
			for _, name := range entry.Cores {
				file := findCore(retroArch, name)
				if file == "" {
					continue
				}
				return &launcherInfo{
					EmulatorPath:     retroArch.ExePath,
					ArgumentTemplate: `-L "` + file + `" "{rom}"`,
					Core:             name,
				}
			}
			continue
		}

		id, known := standaloneIDs[entry.Emulator]
		if !known {
			continue
		}
		installed := findDetected(found, id)
		if installed == nil {
			continue
		}
		template := installed.ArgumentTemplate
		if template == "" {
			template = launchTemplate(installed.ExePath, "")
		}
		if template == "" {
			template = defaultArgumentTemplate
		}
		core := ""
		if len(entry.Cores) > 0 {
			core = entry.Cores[0]
		}
		return &launcherInfo{
			EmulatorPath:     installed.ExePath,
			ArgumentTemplate: template,
			Core:             core,
		}
	}

	if retroArch != nil {
		for _, entry := range entries {
			if entry.Emulator != "libretro" || len(entry.Cores) == 0 {
				continue
			}
			name := entry.Cores[0]
			return &launcherInfo{
				EmulatorPath:     retroArch.ExePath,
				ArgumentTemplate: `-L "` + corePath(retroArch, name) + `" "{rom}"`,
				Core:             name,
				Pending:          name,
				PendingList:      append([]string{}, entry.Cores...),
			}
		}
	}
	return nil
}

// registryAdapter matches emulation.js launchers(found): the registry's pick
// for a platform if one exists, otherwise Batocera's automatic choice.
type registryAdapter struct {
	reg    *emulatorRegistry
	tables *tables
	found  []detectedEmulator
}

func (a *registryAdapter) forSlug(slug string) *launcherInfo {
	if entry, ok := a.reg.forSlug(slug); ok {
		return &launcherInfo{
			EmulatorPath:     entry.EmulatorPath,
			ArgumentTemplate: entry.ArgumentTemplate,
		}
	}
	automatic := batoceraLaunch(slug, a.found, a.tables)
	if automatic == nil {
		return nil
	}
	// emulation.js launchers() hands only the path and template on.
	return &launcherInfo{
		EmulatorPath:     automatic.EmulatorPath,
		ArgumentTemplate: automatic.ArgumentTemplate,
	}
}

// launcherFor resolves one platform: the registry adapter first (manual pick
// or Batocera's choice), then the core map plus RetroArch, like
// library.js launcherFor().
func launcherFor(slug string, adapter *registryAdapter, found []detectedEmulator, t *tables) *launcherInfo {
	recorded := adapter.forSlug(slug)
	if recorded != nil && recorded.EmulatorPath != "" {
		template := launchTemplate(recorded.EmulatorPath, recorded.ArgumentTemplate)
		if template == "" {
			template = recorded.ArgumentTemplate
		}
		return &launcherInfo{
			EmulatorPath:     recorded.EmulatorPath,
			ArgumentTemplate: template,
			Source:           "registry",
		}
	}

	// The core map plus RetroArch (retroArchLaunch in library.js).
	coreFile := t.coreFileName(slug)
	if coreFile == "" {
		return nil
	}
	retroArch := findDetected(found, "retroarch")
	if retroArch == nil {
		return nil
	}
	return &launcherInfo{
		EmulatorPath:     retroArch.ExePath,
		ArgumentTemplate: `-f -L "` + filepath.Join(retroArch.InstallDir, "cores", coreFile) + `" "{rom}"`,
		Source:           "core-map",
	}
}

// launcherName returns the emulator's name, or the exe's own name, like
// library.js launcherName().
func launcherName(launcher *launcherInfo) string {
	if launcher == nil || launcher.EmulatorPath == "" {
		return ""
	}
	exeName := strings.ToLower(filepath.Base(launcher.EmulatorPath))
	for _, def := range emulatorDefs {
		for _, candidate := range def.ExeNames {
			if strings.ToLower(candidate) == exeName {
				return def.Name
			}
		}
	}
	base := filepath.Base(launcher.EmulatorPath)
	return strings.TrimSuffix(base, filepath.Ext(base))
}

// listRoms lists the files in one platform folder that the table says are ROMs
// for that platform, up to maxDepth folders deep, like library.js listRoms().
func listRoms(folder string, p platformInfo, maxDepth, maxGames int) []romGame {
	games := []romGame{}

	var walk func(directory string, remainingDepth int)
	walk = func(directory string, remainingDepth int) {
		entries, err := os.ReadDir(directory)
		if err != nil {
			return
		}
		sort.SliceStable(entries, func(i, j int) bool {
			return strings.ToLower(entries[i].Name()) < strings.ToLower(entries[j].Name())
		})

		for _, entry := range entries {
			name := entry.Name()
			if strings.HasPrefix(name, ".") {
				continue
			}
			full := filepath.Join(directory, name)

			if entry.IsDir() {
				if remainingDepth > 0 {
					walk(full, remainingDepth-1)
				}
				continue
			}
			if !entry.Type().IsRegular() || entry.Type()&fs.ModeSymlink != 0 {
				continue
			}

			extension := strings.ToLower(filepath.Ext(name))
			if !acceptsExtension(p, extension) {
				continue
			}

			var bytes int64
			if info, err := entry.Info(); err == nil {
				bytes = info.Size()
			}

			games = append(games, romGame{
				Title:     strings.TrimSuffix(name, filepath.Ext(name)),
				File:      name,
				Path:      full,
				Extension: extension,
				Bytes:     bytes,
			})
			if len(games) >= maxGames {
				return
			}
		}
	}

	walk(folder, maxDepth)
	return games
}

var splitArgumentsPattern = regexp.MustCompile(`"([^"]*)"|(\S+)`)

// splitArguments splits a command-line template into argv, dropping the
// quoting the template owns, like library.js splitArguments().
func splitArguments(template string) []string {
	tokens := []string{}
	for _, match := range splitArgumentsPattern.FindAllStringSubmatch(template, -1) {
		token := match[1]
		if token == "" {
			token = match[2]
		}
		if token != "" {
			tokens = append(tokens, token)
		}
	}
	return tokens
}

func isRetroArch(emulatorPath string) bool {
	base := strings.ToLower(filepath.Base(strings.TrimRight(emulatorPath, `/\`)))
	return base == "retroarch.exe" || base == "retroarch" || base == "retroarch.app"
}

// buildCommand returns the executable and argv that start one ROM, without
// starting it, like library.js buildCommand().
func buildCommand(launcher *launcherInfo, romPath string) (string, []string, error) {
	if launcher == nil || launcher.EmulatorPath == "" {
		return "", nil, errors.New("That launcher has no emulator path.")
	}
	template := launcher.ArgumentTemplate
	if template == "" {
		template = defaultArgumentTemplate
	}
	args := splitArguments(formatArguments(template, romPath))
	if isRetroArch(launcher.EmulatorPath) {
		fullscreen := false
		for _, arg := range args {
			switch strings.ToLower(arg) {
			case "-f", "--fullscreen", "--full-screen":
				fullscreen = true
			}
		}
		if !fullscreen {
			args = append([]string{"-f"}, args...)
		}
		kiosk := filepath.Join(filepath.Dir(launcher.EmulatorPath), retrArchKioskFile)
		if pathExists(kiosk) {
			args = append([]string{"--appendconfig=" + kiosk}, args...)
		}
	}
	return launcher.EmulatorPath, args, nil
}

// retroArchKiosk is the text of the appendconfig file written beside a
// RetroArch exe, matching emulator-wiring.js retroArchKiosk(). padIndex is the
// bridge pad's place among the pads RetroArch lists; it is never an XInput slot.
func retroArchKiosk(padIndex int) string {
	index := padIndex
	if index < 0 {
		index = 1
	}
	lines := []string{
		"# Written by NetStar Shell and loaded with --appendconfig, so RetroArch's own retroarch.cfg is left",
		"# alone. NetStar Shell rewrites this file whenever it changes, so edits here are temporary.",
		"",
		"# An appended config is merged into the emulator's own on exit, which would make these settings",
		"# permanent and quietly rewrite the retroarch.cfg this file exists to leave alone.",
		`config_save_on_exit = "false"`,
		"",
		"# Nothing on screen but the game.",
		`video_font_enable = "false"`,
		`statistics_show = "false"`,
		`fps_show = "false"`,
		"",
		"# No notification banners.",
		`notification_show_autoconfig = "false"`,
		`notification_show_autoconfig_fails = "false"`,
		`notification_show_cheats_applied = "false"`,
		`notification_show_config_override_load = "false"`,
		`notification_show_disk_control = "false"`,
		`notification_show_fast_forward = "false"`,
		`notification_show_netplay_extra = "false"`,
		`notification_show_patch_applied = "false"`,
		`notification_show_refresh_rate = "false"`,
		`notification_show_remap_load = "false"`,
		`notification_show_save_state = "false"`,
		`notification_show_screenshot = "false"`,
		`notification_show_screenshot_duration = "0"`,
		`notification_show_screenshot_flash = "0"`,
		`notification_show_set_initial_disk = "false"`,
		`notification_show_when_menu_is_alive = "false"`,
		"",
		"# The menu stays shut: no key, no button, no pad combo opens it.",
		`input_menu_toggle = "nul"`,
		`input_menu_toggle_axis = "nul"`,
		`input_menu_toggle_btn = "nul"`,
		`input_menu_toggle_mbtn = "nul"`,
		`input_menu_toggle_gamepad_combo = "0"`,
		`desktop_menu_enable = "false"`,
		`input_overlay_enable = "false"`,
		"",
		"# Port 1 is the bridge's pad, and this block is what puts it there. RetroArch hands port 1 to the",
		"# pad at the index asked for, and it numbers pads in the order they are plugged in: the bridge's",
		"# pad comes after every controller that was already connected, so the launch asks for its place",
		"# in that list, not for XInput slot 0. Autodetection stays off, or it takes port 1 back and these",
		"# numbers land on a controller. The numbers are RetroArch's own Xbox 360 profile in",
		"# autoconfig/xinput; they match the bridge's pad, never the controller.",
		`input_autodetect_enable = "false"`,
		`input_player1_joypad_index = "` + strconv.Itoa(index) + `"`,
		`input_player1_a_btn = "1"`,
		`input_player1_b_btn = "0"`,
		`input_player1_x_btn = "3"`,
		`input_player1_y_btn = "2"`,
		`input_player1_l_btn = "4"`,
		`input_player1_r_btn = "5"`,
		`input_player1_l2_axis = "+4"`,
		`input_player1_r2_axis = "+5"`,
		`input_player1_l3_btn = "8"`,
		`input_player1_r3_btn = "9"`,
		`input_player1_start_btn = "6"`,
		`input_player1_select_btn = "7"`,
		`input_player1_up_btn = "h0up"`,
		`input_player1_down_btn = "h0down"`,
		`input_player1_left_btn = "h0left"`,
		`input_player1_right_btn = "h0right"`,
		`input_player1_l_x_plus_axis = "+0"`,
		`input_player1_l_x_minus_axis = "-0"`,
		`input_player1_l_y_plus_axis = "-1"`,
		`input_player1_l_y_minus_axis = "+1"`,
		`input_player1_r_x_plus_axis = "+2"`,
		`input_player1_r_x_minus_axis = "-2"`,
		`input_player1_r_y_plus_axis = "-3"`,
		`input_player1_r_y_minus_axis = "+3"`,
		"",
		"# Saving and loading are the launcher panel's rows: it hides, then sends one of these two keys to the",
		"# game itself. No pad button is bound to either, so a resting thumb cannot overwrite a save, and a",
		"# keyboard keeps F2 and F4 for anyone at a desk.",
		`input_save_state = "f2"`,
		`input_save_state_axis = "nul"`,
		`input_save_state_btn = "nul"`,
		`input_save_state_mbtn = "nul"`,
		`input_load_state = "f4"`,
		`input_load_state_axis = "nul"`,
		`input_load_state_btn = "nul"`,
		`input_load_state_mbtn = "nul"`,
		"",
		"# Hotkeys a couch press could reach by accident: state slots, speed, shaders, cheats, the pointer",
		"# over the game. All unbound, keys and pad buttons alike.",
	}
	unbound := []string{
		"input_state_slot_increase",
		"input_state_slot_decrease",
		"input_hold_fast_forward",
		"input_toggle_fast_forward",
		"input_rewind",
		"input_shader_next",
		"input_shader_prev",
		"input_cheat_toggle",
		"input_cheat_index_plus",
		"input_cheat_index_minus",
		"input_screenshot",
		"input_audio_mute",
		"input_volume_up",
		"input_volume_down",
		"input_ai_service",
		"input_game_focus_toggle",
	}
	for _, key := range unbound {
		lines = append(lines, key+` = "nul"`, key+`_btn = "nul"`)
	}
	lines = append(lines,
		"",
		"# Leaving is the launcher's: Guide opens NetStar Shell's card, and its first row closes this",
		"# emulator the way Alt+F4 would. RetroArch must not quit on a pad button as well, or the card",
		"# would open over a game that is already going away. Escape keeps working for a keyboard.",
		`quit_press_twice = "false"`,
		`input_enable_hotkey = "nul"`,
		`input_enable_hotkey_btn = "nul"`,
		`input_exit_emulator = "escape"`,
		`input_exit_emulator_axis = "nul"`,
		`input_exit_emulator_btn = "nul"`,
		`input_exit_emulator_mbtn = "nul"`,
		"",
	)
	return strings.Join(lines, "\n")
}

// writeRetroArchKiosk writes the appendconfig file beside a RetroArch exe,
// rewriting it only when its text changed. Nil or an empty slice means no file
// was written.
func writeRetroArchKiosk(emulator *detectedEmulator, padIndex int) []map[string]any {
	if emulator == nil || emulator.ID != "retroarch" || emulator.InstallDir == "" {
		return nil
	}
	text := retroArchKiosk(padIndex)
	if text == "" {
		return nil
	}
	file := filepath.Join(emulator.InstallDir, retrArchKioskFile)
	if existing, err := os.ReadFile(file); err == nil && string(existing) == text {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return nil
	}
	if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
		return nil
	}
	return []map[string]any{{"changed": true, "file": file}}
}
