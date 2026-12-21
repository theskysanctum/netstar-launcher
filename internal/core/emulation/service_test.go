package emulation

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/gamingpaths"
)

type launchCall struct {
	path string
	args []string
}

type fixture struct {
	t             *testing.T
	temp          string
	appData       string
	profile       string
	romsRoot      string
	pool          string
	emulatorsRoot string
	svc           *Service
	launched      []launchCall
	pickFolder    string
	pickOK        bool
	pickTitle     string
}

func writeTestFile(t *testing.T, path, data string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(data), 0o644); err != nil {
		t.Fatal(err)
	}
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	temp := t.TempDir()
	appData := temp
	profile := filepath.Join(temp, "netstar-shell")
	romsRoot := filepath.Join(temp, "ROMs")
	pool := filepath.Join(temp, "Pool")
	emulatorsRoot := filepath.Join(temp, "Emulators")
	for _, dir := range []string{profile, romsRoot, pool, emulatorsRoot} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	f := &fixture{
		t:             t,
		temp:          temp,
		appData:       appData,
		profile:       profile,
		romsRoot:      romsRoot,
		pool:          pool,
		emulatorsRoot: emulatorsRoot,
	}
	f.svc = New(&deps.Deps{
		ProfileDir: profile,
		AppDataDir: appData,
		LaunchFile: func(path string, args []string) error {
			f.launched = append(f.launched, launchCall{path: path, args: append([]string{}, args...)})
			return nil
		},
		PickFolder: func(title, button, start string) (string, bool) {
			f.pickTitle = title
			return f.pickFolder, f.pickOK
		},
	})
	// No real Program Files or Steam folders: only the fixture's emulators root.
	f.svc.env = func(string) string { return "" }
	f.svc.home = func() (string, error) { return filepath.Join(temp, "home"), nil }
	if paths := (gamingpaths.New(profile)).Write(gamingpaths.Paths{
		RomsRoot:      romsRoot,
		EmulatorsRoot: emulatorsRoot,
		Pools:         []string{pool},
	}); paths.RomsRoot != romsRoot {
		t.Fatalf("gaming paths were not saved: %#v", paths)
	}
	return f
}

func (f *fixture) addEmulator(dir, exe string) string {
	path := filepath.Join(f.emulatorsRoot, dir, exe)
	writeTestFile(f.t, path, "MZ")
	return path
}

func findPlatform(t *testing.T, scan map[string]any, slug string) map[string]any {
	t.Helper()
	platforms, ok := scan["platforms"].([]map[string]any)
	if !ok {
		t.Fatalf("scan platforms has unexpected type %T", scan["platforms"])
	}
	for _, platform := range platforms {
		if platform["slug"] == slug {
			return platform
		}
	}
	t.Fatalf("platform %q not in scan", slug)
	return nil
}

func findGame(t *testing.T, platform map[string]any, title string) map[string]any {
	t.Helper()
	games, _ := platform["games"].([]map[string]any)
	for _, game := range games {
		if game["title"] == title {
			return game
		}
	}
	t.Fatalf("game %q not in platform %v", title, platform["slug"])
	return nil
}

func TestScanFindsPlatformsMergesPoolsAndArt(t *testing.T) {
	f := newFixture(t)

	snesA := filepath.Join(f.romsRoot, "snes", "Super Mario.sfc")
	writeTestFile(t, snesA, "rom")
	snesB := filepath.Join(f.romsRoot, "snes", "Nested", "Zelda.zip")
	writeTestFile(t, snesB, "rom")
	writeTestFile(t, filepath.Join(f.romsRoot, "snes", ".hidden.sfc"), "skip")
	writeTestFile(t, filepath.Join(f.romsRoot, "snes", "notes.txt"), "skip")

	psx := filepath.Join(f.pool, "psx", "Final Fantasy.chd")
	writeTestFile(t, psx, "rom")

	gba := filepath.Join(f.pool, "gba", "L1", "L2", "L3", "Deep.gba")
	writeTestFile(t, gba, "rom")
	writeTestFile(t, filepath.Join(f.pool, "gba", "L1", "L2", "L3", "L4", "TooDeep.gba"), "skip")

	// A kept cover in the profile metadata store.
	metadata, _ := json.Marshal(map[string]any{
		"snes:" + snesB: map[string]any{"cover": "https://art.example/zelda.jpg"},
	})
	writeTestFile(t, filepath.Join(f.profile, "metadata.json"), string(metadata))

	// RGSX platform artwork: the plain set wins over a second row for the same folder.
	writeTestFile(t,
		filepath.Join(f.appData, "NetStar RGSX", "catalog.json"),
		`{"platforms":[{"folder":"snes","id":12},{"folder":"SNES","id":13}]}`)
	writeTestFile(t, filepath.Join(f.appData, "NetStar RGSX", "artwork", "12.png"), "png")
	writeTestFile(t, filepath.Join(f.appData, "NetStar RGSX", "artwork", "13.png"), "png")

	scan := f.svc.Scan()
	platforms, _ := scan["platforms"].([]map[string]any)
	if len(platforms) != 3 {
		t.Fatalf("want 3 platforms, got %d: %#v", len(platforms), platforms)
	}
	if platforms[0]["slug"] != "gba" || platforms[1]["slug"] != "psx" || platforms[2]["slug"] != "snes" {
		t.Fatalf("platforms not sorted by name: %v, %v, %v", platforms[0]["slug"], platforms[1]["slug"], platforms[2]["slug"])
	}
	if scan["totalGames"] != 4 {
		t.Fatalf("want 4 games, got %v", scan["totalGames"])
	}
	if scan["romsRoot"] != f.romsRoot {
		t.Fatalf("romsRoot = %v, want %s", scan["romsRoot"], f.romsRoot)
	}
	if scan["platformsKnown"] != len(f.svc.tables.all()) || scan["platformsKnown"] != 195 {
		t.Fatalf("platformsKnown = %v", scan["platformsKnown"])
	}
	if scan["coreVersion"] == "" || scan["coreVersion"] != f.svc.tables.coreVersion {
		t.Fatalf("coreVersion = %v", scan["coreVersion"])
	}

	snes := findPlatform(t, scan, "snes")
	if snes["name"] != "Super Nintendo (SNES)" {
		t.Fatalf("name = %v", snes["name"])
	}
	if snes["emulator"] != nil {
		t.Fatalf("expected no emulator without one installed, got %v", snes["emulator"])
	}
	if art, _ := snes["art"].(string); !strings.HasPrefix(art, "file://") || !strings.HasSuffix(art, "12.png") {
		t.Fatalf("platform art = %q", art)
	}
	zelda := findGame(t, snes, "Zelda")
	if zelda["path"] != snesB || zelda["file"] != "Zelda.zip" {
		t.Fatalf("zelda game = %#v", zelda)
	}
	if zelda["art"] != "https://art.example/zelda.jpg" {
		t.Fatalf("zelda art = %v", zelda["art"])
	}
	mario := findGame(t, snes, "Super Mario")
	if mario["art"] != "" {
		t.Fatalf("mario art = %v", mario["art"])
	}

	gbaPlatform := findPlatform(t, scan, "gba")
	if games, _ := gbaPlatform["games"].([]map[string]any); len(games) != 1 {
		t.Fatalf("depth limit not applied: %#v", gbaPlatform["games"])
	}
	psxGame := findGame(t, findPlatform(t, scan, "psx"), "Final Fantasy")
	if psxGame["path"] != psx {
		t.Fatalf("pool game path = %v", psxGame["path"])
	}
}

func TestScanMergesSamePlatformAcrossRoots(t *testing.T) {
	f := newFixture(t)
	writeTestFile(t, filepath.Join(f.romsRoot, "snes", "One.sfc"), "rom")
	writeTestFile(t, filepath.Join(f.pool, "snes", "Two.smc"), "rom")
	f.addEmulator("Dolphin-x64", "Dolphin.exe")

	scan := f.svc.Scan()
	platforms, _ := scan["platforms"].([]map[string]any)
	if len(platforms) != 1 {
		t.Fatalf("want 1 merged platform, got %d", len(platforms))
	}
	games, _ := platforms[0]["games"].([]map[string]any)
	if len(games) != 2 {
		t.Fatalf("want 2 games after merging pools, got %d", len(games))
	}
	if scan["totalGames"] != 2 {
		t.Fatalf("totalGames = %v", scan["totalGames"])
	}
	// Batocera's snes table has only libretro cores, and no RetroArch is installed.
	if platforms[0]["emulator"] != nil {
		t.Fatalf("emulator = %v, want nil", platforms[0]["emulator"])
	}
}

func TestDetails(t *testing.T) {
	f := newFixture(t)
	file := filepath.Join(f.romsRoot, "snes", "Game.sfc")
	writeTestFile(t, file, "12345")

	info := f.svc.Details(file)
	if info == nil {
		t.Fatal("Details returned nil for an existing file")
	}
	if info["path"] != file || info["file"] != "Game.sfc" || info["folder"] != filepath.Dir(file) {
		t.Fatalf("unexpected details: %#v", info)
	}
	if info["size"] != int64(5) {
		t.Fatalf("size = %v", info["size"])
	}
	stat, _ := os.Stat(file)
	if info["changed"] != stat.ModTime().UnixMilli() {
		t.Fatalf("changed = %v, want %v", info["changed"], stat.ModTime().UnixMilli())
	}
	if got := f.svc.Details(filepath.Join(f.romsRoot, "snes", "Gone.sfc")); got != nil {
		t.Fatalf("missing file details = %#v", got)
	}
	if got := f.svc.Details(filepath.Dir(file)); got != nil {
		t.Fatalf("folder details = %#v", got)
	}
	if got := f.svc.Details(""); got != nil {
		t.Fatalf("empty details = %#v", got)
	}
}

func TestManageWireBios(t *testing.T) {
	f := newFixture(t)
	writeTestFile(t, filepath.Join(f.romsRoot, "snes", "Game.sfc"), "rom")
	retroArch := f.addEmulator("RetroArch-Win64", "retroarch.exe")
	dolphin := f.addEmulator("Dolphin-x64", "Dolphin.exe")

	// With RetroArch installed but no core, snes follows Batocera's first core in pending form.
	scan := f.svc.Scan()
	snes := findPlatform(t, scan, "snes")
	if snes["emulator"] != "RetroArch" {
		t.Fatalf("emulator = %v, want RetroArch", snes["emulator"])
	}

	manage := f.svc.Manage()
	biosDefault := filepath.Join(f.temp, "home", "NetStar Shell", "BIOS")
	if manage["biosRoot"] != biosDefault {
		t.Fatalf("biosRoot = %v, want %s", manage["biosRoot"], biosDefault)
	}
	if manage["biosExists"] != false {
		t.Fatalf("biosExists = %v", manage["biosExists"])
	}
	if manage["achievementsUsername"] != "" {
		t.Fatalf("achievementsUsername = %v", manage["achievementsUsername"])
	}
	paths := manage["paths"].(map[string]any)
	if paths["romsRoot"] != f.romsRoot || paths["emulatorsRoot"] != f.emulatorsRoot {
		t.Fatalf("paths = %#v", paths)
	}
	if pools, ok := paths["pools"].([]string); !ok || len(pools) != 1 || pools[0] != f.pool {
		t.Fatalf("pools = %#v", paths["pools"])
	}

	detected := manage["detected"].([]map[string]any)
	ids := map[string]map[string]any{}
	for _, row := range detected {
		ids[row["id"].(string)] = row
	}
	if ids["retroarch"]["exePath"] != retroArch || ids["dolphin"]["exePath"] != dolphin {
		t.Fatalf("detected = %#v", detected)
	}
	rows := manage["platforms"].([]map[string]any)
	if len(rows) != 1 {
		t.Fatalf("manage platforms = %#v", rows)
	}
	row := rows[0]
	if row["slug"] != "snes" || row["name"] != "Super Nintendo (SNES)" || row["games"] != 1 {
		t.Fatalf("manage platform = %#v", row)
	}
	if row["emulator"] != "RetroArch" || row["manual"] != "" {
		t.Fatalf("manage platform emulator/manual = %#v", row)
	}

	// Wire the platform to Dolphin by hand.
	result := f.svc.Wire("snes", "dolphin")
	if result["ok"] != true {
		t.Fatalf("Wire failed: %#v", result)
	}
	registry := readObjectFile(f.svc.registryFile())
	emulators := registry["emulators"].(map[string]any)
	snesEntry, ok := emulators["snes"].(map[string]any)
	if !ok {
		t.Fatalf("snes wiring not saved: %#v", registry)
	}
	if snesEntry["emulatorPath"] != dolphin {
		t.Fatalf("emulatorPath = %v", snesEntry["emulatorPath"])
	}
	if snesEntry["argumentTemplate"] != `-b -e "{rom}" -C Dolphin.Display.Fullscreen=True` {
		t.Fatalf("argumentTemplate = %v", snesEntry["argumentTemplate"])
	}
	if folders, ok := registry["extraRomFolders"].([]any); !ok || len(folders) != 0 {
		t.Fatalf("extraRomFolders = %#v", registry["extraRomFolders"])
	}

	manage = f.svc.Manage()
	row = manage["platforms"].([]map[string]any)[0]
	if row["emulator"] != "Dolphin" || row["manual"] != dolphin {
		t.Fatalf("after Wire: %#v", row)
	}

	if bad := f.svc.Wire("notaplatform", "dolphin"); bad["ok"] != false || !strings.Contains(bad["error"].(string), "is not in the platform table") {
		t.Fatalf("unknown platform wire = %#v", bad)
	}
	if bad := f.svc.Wire("snes", "not-installed"); bad["ok"] != false || bad["error"] != "That emulator is not installed." {
		t.Fatalf("unknown emulator wire = %#v", bad)
	}
	if bad := f.svc.Wire("", "dolphin"); bad["ok"] != false || bad["error"] != "There is no platform to wire." {
		t.Fatalf("empty slug wire = %#v", bad)
	}

	// Empty id returns the platform to Batocera's table.
	if cleared := f.svc.Wire("snes", ""); cleared["ok"] != true {
		t.Fatalf("clear wire = %#v", cleared)
	}
	emulators = readObjectFile(f.svc.registryFile())["emulators"].(map[string]any)
	if _, exists := emulators["snes"]; exists {
		t.Fatalf("snes wiring was not removed: %#v", emulators)
	}
	manage = f.svc.Manage()
	row = manage["platforms"].([]map[string]any)[0]
	if row["manual"] != "" || row["emulator"] != "RetroArch" {
		t.Fatalf("after clearing wire: %#v", row)
	}

	// BIOS folder: cancel keeps everything, a pick saves setup.json and keeps other fields.
	if cancelled := f.svc.ChooseBios(); cancelled["ok"] != true || cancelled["cancelled"] != true {
		t.Fatalf("cancelled ChooseBios = %#v", cancelled)
	}
	if f.pickTitle != "Choose the BIOS folder" {
		t.Fatalf("picker title = %q", f.pickTitle)
	}
	setupFile := filepath.Join(f.appData, "NetStar Setup", "setup.json")
	writeTestFile(t, setupFile, `{"biosRoot":"old","overrides":{"retroarch":"`+strings.ReplaceAll(retroArch, `\`, `\\`)+`"},"achievements":{"username":"bob"},"extra":"keep"}`)
	biosFolder := filepath.Join(f.temp, "Bios")
	if err := os.MkdirAll(biosFolder, 0o755); err != nil {
		t.Fatal(err)
	}
	f.pickFolder = biosFolder
	f.pickOK = true
	picked := f.svc.ChooseBios()
	if picked["ok"] != true || picked["biosRoot"] != biosFolder {
		t.Fatalf("ChooseBios = %#v", picked)
	}
	saved := readObjectFile(setupFile)
	if saved["biosRoot"] != biosFolder || saved["extra"] != "keep" {
		t.Fatalf("setup.json = %#v", saved)
	}
	if saved["achievements"].(map[string]any)["username"] != "bob" {
		t.Fatalf("achievements not kept: %#v", saved["achievements"])
	}
	if saved["overrides"].(map[string]any)["retroarch"] != retroArch {
		t.Fatalf("overrides not kept: %#v", saved["overrides"])
	}
	manage = f.svc.Manage()
	if manage["biosRoot"] != biosFolder || manage["biosExists"] != true || manage["achievementsUsername"] != "bob" {
		t.Fatalf("manage after BIOS pick = %#v", manage)
	}
}

func TestLaunchWiredAndAutomaticEmulators(t *testing.T) {
	f := newFixture(t)
	romPath := filepath.Join(f.romsRoot, "snes", "Game.sfc")
	writeTestFile(t, romPath, "rom")
	dolphin := f.addEmulator("Dolphin-x64", "Dolphin.exe")
	retroArch := f.addEmulator("RetroArch-Win64", "retroarch.exe")

	if result := f.svc.Wire("snes", "dolphin"); result["ok"] != true {
		t.Fatalf("Wire = %#v", result)
	}
	result := f.svc.Launch("snes", romPath)
	if result["ok"] != true {
		t.Fatalf("Launch = %#v", result)
	}
	if result["platform"] != "Super Nintendo (SNES)" || result["emulator"] != "Dolphin" {
		t.Fatalf("Launch result = %#v", result)
	}
	if len(f.launched) != 1 {
		t.Fatalf("launched %d times", len(f.launched))
	}
	call := f.launched[0]
	if call.path != dolphin {
		t.Fatalf("launched %s, want %s", call.path, dolphin)
	}
	wantArgs := []string{"-b", "-e", romPath, "-C", "Dolphin.Display.Fullscreen=True"}
	if strings.Join(call.args, "|") != strings.Join(wantArgs, "|") {
		t.Fatalf("args = %#v, want %#v", call.args, wantArgs)
	}

	// A ROM outside the scanned roots is refused.
	outside := filepath.Join(f.temp, "Outside.sfc")
	writeTestFile(t, outside, "rom")
	if bad := f.svc.Launch("snes", outside); bad["ok"] != false || !strings.Contains(bad["error"].(string), "is not in") {
		t.Fatalf("outside launch = %#v", bad)
	}
	if bad := f.svc.Launch("bogus", romPath); bad["ok"] != false || bad["error"] != `"bogus" is not in the platform table.` {
		t.Fatalf("unknown platform launch = %#v", bad)
	}
	gone := filepath.Join(f.romsRoot, "snes", "Gone.sfc")
	if bad := f.svc.Launch("snes", gone); bad["ok"] != false || !strings.Contains(bad["error"].(string), "Gone.sfc is not there any more.") {
		t.Fatalf("missing ROM launch = %#v", bad)
	}

	// Wiring to RetroArch writes the kiosk file and adds the appendconfig and fullscreen flags.
	if result := f.svc.Wire("snes", "retroarch"); result["ok"] != true {
		t.Fatalf("Wire retroarch = %#v", result)
	}
	f.launched = nil
	result = f.svc.Launch("snes", romPath)
	if result["ok"] != true || result["emulator"] != "RetroArch" {
		t.Fatalf("RetroArch launch = %#v", result)
	}
	kiosk := filepath.Join(filepath.Dir(retroArch), retrArchKioskFile)
	kioskText, err := os.ReadFile(kiosk)
	if err != nil {
		t.Fatalf("kiosk file not written: %v", err)
	}
	if !strings.Contains(string(kioskText), `input_player1_joypad_index = "1"`) ||
		!strings.Contains(string(kioskText), `input_autodetect_enable = "false"`) ||
		!strings.HasSuffix(string(kioskText), "\n") {
		t.Fatalf("kiosk text is not as expected:\n%s", kioskText)
	}
	call = f.launched[0]
	if call.path != retroArch {
		t.Fatalf("launched %s, want %s", call.path, retroArch)
	}
	wantArgs = []string{"--appendconfig=" + kiosk, "-f", romPath}
	if strings.Join(call.args, "|") != strings.Join(wantArgs, "|") {
		t.Fatalf("RetroArch args = %#v, want %#v", call.args, wantArgs)
	}

	// Back to Batocera's table with a libretro core on disk: no download, core flag, -f and appendconfig.
	if cleared := f.svc.Wire("snes", ""); cleared["ok"] != true {
		t.Fatalf("clear wire = %#v", cleared)
	}
	core := filepath.Join(filepath.Dir(retroArch), "cores", "pocketsnes_libretro.dll")
	writeTestFile(t, core, "core")
	f.launched = nil
	result = f.svc.Launch("snes", romPath)
	if result["ok"] != true || result["emulator"] != "RetroArch" {
		t.Fatalf("libretro launch = %#v", result)
	}
	call = f.launched[0]
	wantArgs = []string{"--appendconfig=" + kiosk, "-f", "-L", core, romPath}
	if strings.Join(call.args, "|") != strings.Join(wantArgs, "|") {
		t.Fatalf("libretro args = %#v, want %#v", call.args, wantArgs)
	}
}

func TestLaunchErrorsWhenEmulatorGoneOrNoLauncher(t *testing.T) {
	f := newFixture(t)
	romPath := filepath.Join(f.romsRoot, "snes", "Game.sfc")
	writeTestFile(t, romPath, "rom")

	// No emulator installed at all.
	if bad := f.svc.Launch("snes", romPath); bad["ok"] != false ||
		bad["error"] != "No emulator for Super Nintendo (SNES) yet - pick one, or install RetroArch." {
		t.Fatalf("no emulator launch = %#v", bad)
	}

	// Wired by hand to an emulator that has since been removed.
	writeTestFile(t, f.svc.registryFile(), `{"emulators":{"snes":{"emulatorPath":"`+
		strings.ReplaceAll(filepath.Join(f.temp, "Gone", "Dolphin.exe"), `\`, `\\`)+
		`","argumentTemplate":"\"{rom}\""}},"extraRomFolders":[]}`)
	if bad := f.svc.Launch("snes", romPath); bad["ok"] != false ||
		!strings.Contains(bad["error"].(string), "Dolphin.exe is not installed any more.") {
		t.Fatalf("missing emulator launch = %#v", bad)
	}

	// The launcher reports spawn errors in the result.
	dolphin := f.addEmulator("Dolphin-x64", "Dolphin.exe")
	f.svc.deps.LaunchFile = func(string, []string) error { return &plainError{"spawn failed"} }
	if ok := f.svc.Wire("snes", "dolphin"); ok["ok"] != true {
		t.Fatalf("wire = %#v", ok)
	}
	if bad := f.svc.Launch("snes", romPath); bad["ok"] != false || bad["error"] != "spawn failed" {
		t.Fatalf("spawn error launch = %#v", bad)
	}
	_ = dolphin

	// Without a launch callback the result is a clear error.
	f.svc.deps.LaunchFile = nil
	if bad := f.svc.Launch("snes", romPath); bad["ok"] != false || !strings.Contains(bad["error"].(string), "not available") {
		t.Fatalf("nil launch callback = %#v", bad)
	}
}

func TestOverridesDetectionAndTemplates(t *testing.T) {
	f := newFixture(t)
	custom := filepath.Join(f.temp, "Custom", "Dolphin.exe")
	writeTestFile(t, custom, "MZ")
	f.addEmulator("Dolphin-x64", "Dolphin.exe")
	writeTestFile(t,
		filepath.Join(f.appData, "NetStar Setup", "setup.json"),
		`{"overrides":{"dolphin":"`+strings.ReplaceAll(custom, `\`, `\\`)+`"}}`)

	found := f.svc.detectedEmulators()
	dolphin := findDetected(found, "dolphin")
	if dolphin == nil || dolphin.ExePath != custom {
		t.Fatalf("setup override did not win: %#v", found)
	}
	if dolphin.ArgumentTemplate != `-b -e "{rom}" -C Dolphin.Display.Fullscreen=True` {
		t.Fatalf("template = %q", dolphin.ArgumentTemplate)
	}

	// roms.json overrides are read too, but setup.json wins for the same id.
	retro := filepath.Join(f.temp, "Custom", "retroarch.exe")
	writeTestFile(t, retro, "MZ")
	writeTestFile(t,
		filepath.Join(f.appData, "NetStar ROMs", "roms.json"),
		`{"overrides":{"retroarch":"`+strings.ReplaceAll(retro, `\`, `\\`)+`"}}`)
	found = f.svc.detectedEmulators()
	if got := findDetected(found, "retroarch"); got == nil || got.ExePath != retro {
		t.Fatalf("roms.json override did not apply: %#v", found)
	}

	if got := launchTemplate(`C:\Emu\PCSX2.exe`, ""); got != `-fullscreen "{rom}"` {
		t.Fatalf("launchTemplate(pcsx2) = %q", got)
	}
	if got := launchTemplate(`C:\Emu\custom.exe`, ""); got != "" {
		t.Fatalf("launchTemplate(unknown) = %q", got)
	}
	if got := launchTemplate(`C:\Emu\Dolphin.exe`, `-custom "{rom}"`); got != `-custom "{rom}"` {
		t.Fatalf("launchTemplate kept custom = %q", got)
	}
	if got := launchTemplate(`C:\Emu\custom.exe`, defaultArgumentTemplate); got != defaultArgumentTemplate {
		t.Fatalf("launchTemplate(default) = %q", got)
	}

	// A custom template saved in the registry is not rewritten when the exe matches a known table.
	adapter := &registryAdapter{
		reg:    &emulatorRegistry{emulators: map[string]registryEntry{"snes": {EmulatorPath: `C:\Emu\Dolphin.exe`, ArgumentTemplate: `-mine "{rom}"`}}},
		tables: f.svc.tables,
		found:  found,
	}
	launcher := launcherFor("snes", adapter, found, f.svc.tables)
	if launcher == nil || launcher.ArgumentTemplate != `-mine "{rom}"` || launcher.Source != "registry" {
		t.Fatalf("launcherFor custom = %#v", launcher)
	}
}

func TestDetectEmulatorsSteamRoots(t *testing.T) {
	temp := t.TempDir()
	local := filepath.Join(temp, "Local")
	steam := filepath.Join(local, "Steam")
	writeTestFile(t, filepath.Join(steam, "steamapps", "common", "RetroArch", "retroarch.exe"), "MZ")

	otherLib := filepath.Join(temp, "OtherLib")
	writeTestFile(t, filepath.Join(otherLib, "steamapps", "common", "Dolphin", "Dolphin.exe"), "MZ")
	vdf := `"libraryfolders" { "0" { "path" "` + strings.ReplaceAll(otherLib, `\`, `\\`) + `" } }`
	writeTestFile(t, filepath.Join(steam, "steamapps", "libraryfolders.vdf"), vdf)

	env := func(key string) string {
		if key == "LOCALAPPDATA" {
			return local
		}
		return ""
	}
	found := detectEmulatorsFor("windows", nil, nil, env)
	ids := map[string]string{}
	for _, emulator := range found {
		ids[emulator.ID] = emulator.ExePath
	}
	if ids["retroarch"] != filepath.Join(steam, "steamapps", "common", "RetroArch", "retroarch.exe") {
		t.Fatalf("retroarch not found under Steam: %#v", found)
	}
	if ids["dolphin"] != filepath.Join(otherLib, "steamapps", "common", "Dolphin", "Dolphin.exe") {
		t.Fatalf("dolphin not found under libraryfolders.vdf: %#v", found)
	}
}

func TestLinuxEmulatorNamesAndSteamRoots(t *testing.T) {
	for _, id := range []string{"retroarch", "pcsx2", "dolphin", "ppsspp", "rpcs3"} {
		if len(linuxExeNames[id]) == 0 {
			t.Fatalf("linuxExeNames[%q] is empty", id)
		}
	}
	names := executableNamesFor("linux", emulatorDef{ID: "retroarch", ExeNames: []string{"retroarch.exe"}})
	if len(names) == 0 || names[0] != "retroarch.exe" {
		t.Fatalf("executableNames = %#v", names)
	}
	found := false
	for _, name := range names {
		if name == "retroarch" {
			found = true
		}
	}
	if !found {
		t.Fatalf("executableNames = %#v, want the Linux retroarch name", names)
	}
	home := filepath.Join(t.TempDir(), "home")
	first := filepath.Join(home, ".steam", "steam", "steamapps", "common")
	second := filepath.Join(home, ".local", "share", "Steam", "steamapps", "common")
	for _, dir := range []string{first, second} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	roots := steamRootsFor("linux", func(key string) string {
		if key == "HOME" {
			return home
		}
		return ""
	})
	joined := strings.Join(roots, "|")
	if !strings.Contains(joined, first) || !strings.Contains(joined, second) {
		t.Fatalf("steamRoots = %#v, want %s and %s", roots, first, second)
	}
}

func TestMacEmulatorDetectionAndRoots(t *testing.T) {
	home := filepath.Join(t.TempDir(), "home")
	env := func(key string) string {
		if key == "HOME" {
			return home
		}
		return ""
	}
	steamCommon := filepath.Join(home, "Library", "Application Support", "Steam", "steamapps", "common")
	if err := os.MkdirAll(steamCommon, 0o755); err != nil {
		t.Fatalf("mkdir steam common: %v", err)
	}
	steamRoots := steamRootsFor("darwin", env)
	if !strings.Contains(strings.Join(steamRoots, "|"), steamCommon) {
		t.Fatalf("macOS steam roots = %#v, want %s", steamRoots, steamCommon)
	}
	roots := searchRootsFor("darwin", env, nil)
	joined := strings.Join(roots, "|")
	for _, want := range []string{
		filepath.Join(home, "Applications"),
		"/Applications",
		"/opt/homebrew/bin",
		"/usr/local/bin",
		steamCommon,
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("macOS search roots = %#v, missing %s", roots, want)
		}
	}

	apps := filepath.Join(home, "Applications")
	retro := filepath.Join(apps, "RetroArch.app")
	if err := os.MkdirAll(retro, 0o755); err != nil {
		t.Fatalf("mkdir RetroArch.app: %v", err)
	}
	found := detectEmulatorsFor("darwin", nil, nil, env)
	retroArch := findDetected(found, "retroarch")
	if retroArch == nil || retroArch.ExePath != retro {
		t.Fatalf("macOS RetroArch detection = %#v, want %s", retroArch, retro)
	}
	if !isRetroArch(retro) {
		t.Fatalf("isRetroArch(%q) = false", retro)
	}
	names := executableNamesFor("darwin", emulatorDef{ID: "retroarch", ExeNames: []string{"retroarch.exe"}})
	if !strings.Contains(strings.Join(names, "|"), "retroarch") {
		t.Fatalf("macOS executable names = %#v", names)
	}
}

func TestSplitArgumentsAndCoreNames(t *testing.T) {
	tokens := splitArguments(`-f -L "C:\Roms\Some Dir\core.dll" "C:\Roms\My Game.sfc"`)
	want := []string{"-f", "-L", `C:\Roms\Some Dir\core.dll`, `C:\Roms\My Game.sfc`}
	if strings.Join(tokens, "|") != strings.Join(want, "|") {
		t.Fatalf("splitArguments = %#v, want %#v", tokens, want)
	}
	names := coreNames("mupen64plus-next")
	if names[0] != "mupen64plus_next" {
		t.Fatalf("coreNames first = %q (%#v)", names[0], names)
	}
	found := []string{}
	for _, name := range names {
		found = append(found, name)
	}
	if len(found) != 2 || found[1] != "mupen64plus-next" {
		t.Fatalf("coreNames = %#v", found)
	}
}

func TestExecutableNamesAndPadIndex(t *testing.T) {
	names := ExecutableNames()
	seen := map[string]bool{}
	for _, name := range names {
		if name == "" {
			t.Fatal("ExecutableNames returned an empty name")
		}
		seen[strings.ToLower(name)] = true
	}
	for _, want := range []string{"retroarch.exe", "retroarch", "retroarch.app", "dolphin.exe", "dolphin"} {
		if !seen[want] {
			t.Fatalf("ExecutableNames missing %q (have %d names)", want, len(names))
		}
	}

	f := newFixture(t)
	romPath := filepath.Join(f.romsRoot, "snes", "Game.sfc")
	writeTestFile(t, romPath, "rom")
	retroArch := f.addEmulator("RetroArch-Win64", "retroarch.exe")
	if result := f.svc.Wire("snes", "retroarch"); result["ok"] != true {
		t.Fatalf("Wire retroarch = %#v", result)
	}
	f.svc.PadIndex = func() int { return 3 }
	if result := f.svc.Launch("snes", romPath); result["ok"] != true {
		t.Fatalf("Launch = %#v", result)
	}
	kiosk := filepath.Join(filepath.Dir(retroArch), retrArchKioskFile)
	text, err := os.ReadFile(kiosk)
	if err != nil {
		t.Fatalf("kiosk file: %v", err)
	}
	if !strings.Contains(string(text), `input_player1_joypad_index = "3"`) {
		t.Fatalf("kiosk did not use PadIndex 3:\n%s", text)
	}
}
