package emulation

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/gamingpaths"
)

// Service serves the emulated library for the shell: scan, details, manage,
// wire, chooseBios and launch.
type Service struct {
	deps       *deps.Deps
	profileDir string
	appDataDir string
	tables     *tables
	paths      *gamingpaths.Store
	env        func(string) string
	home       func() (string, error)

	// PadIndex reports the pad bridge's place in RetroArch's controller
	// list. Nil keeps the one-controller default (index 1).
	PadIndex func() int
}

// New returns the emulation service. The profile folder is Electron's
// userData folder (netstar-shell); AppDataDir is its parent, where the shared
// NetStar ROMs, NetStar Setup and NetStar RGSX folders live.
func New(d *deps.Deps) *Service {
	if d == nil {
		d = &deps.Deps{}
	}
	profileDir := d.ProfileDir
	appDataDir := d.AppDataDir
	if profileDir == "" && appDataDir != "" {
		profileDir = filepath.Join(appDataDir, "netstar-shell")
	}
	if appDataDir == "" && profileDir != "" {
		appDataDir = filepath.Dir(profileDir)
	}
	return &Service{
		deps:       d,
		profileDir: profileDir,
		appDataDir: appDataDir,
		tables:     loadTables(),
		paths:      gamingpaths.New(profileDir),
		env:        os.Getenv,
		home:       os.UserHomeDir,
	}
}

func (s *Service) homeDir() string {
	if s.home == nil {
		home, err := os.UserHomeDir()
		if err != nil || home == "" {
			return "."
		}
		return home
	}
	home, err := s.home()
	if err != nil || home == "" {
		return "."
	}
	return home
}

func (s *Service) getenv(key string) string {
	if s.env == nil {
		return os.Getenv(key)
	}
	return s.env(key)
}

func (s *Service) detectedEmulators() []detectedEmulator {
	return detectEmulators(s.handPickedOverrides(), s.paths.EmulatorRoots(), s.getenv)
}

func (s *Service) loadRegistry() *emulatorRegistry {
	return loadRegistry(s.registryFile())
}

// scannedPlatform is one platform folder with games while a scan is in
// progress, matching core.library.scan()'s platform rows.
type scannedPlatform struct {
	slug     string
	name     string
	category string
	games    []romGame
	launcher *launcherInfo
}

// scanRoot lists every platform folder under one ROM root that holds playable
// files, with the launcher each platform resolves to.
func (s *Service) scanRoot(root string, adapter *registryAdapter, found []detectedEmulator) []*scannedPlatform {
	listed := []*scannedPlatform{}
	for _, p := range s.tables.all() {
		folder := filepath.Join(root, p.Slug)
		games := listRoms(folder, p, defaultMaxDepth, defaultMaxGames)
		if len(games) == 0 {
			continue
		}
		listed = append(listed, &scannedPlatform{
			slug:     p.Slug,
			name:     p.Name,
			category: p.Category,
			games:    games,
			launcher: launcherFor(p.Slug, adapter, found, s.tables),
		})
	}
	return listed
}

// Scan returns the whole library: one entry per platform folder that holds
// something playable, merged across the games folder and every drive pool.
func (s *Service) Scan() map[string]any {
	found := s.detectedEmulators()
	roots := s.paths.RomRoots()
	adapter := &registryAdapter{reg: s.loadRegistry(), tables: s.tables, found: found}

	merged := map[string]*scannedPlatform{}
	for _, root := range roots {
		for _, platform := range s.scanRoot(root, adapter, found) {
			entry, exists := merged[platform.slug]
			if !exists {
				merged[platform.slug] = platform
				continue
			}
			entry.games = append(entry.games, platform.games...)
			if entry.launcher == nil && platform.launcher != nil {
				entry.launcher = platform.launcher
			}
		}
	}

	listed := make([]*scannedPlatform, 0, len(merged))
	for _, platform := range merged {
		if len(platform.games) > 0 {
			listed = append(listed, platform)
		}
	}
	sort.SliceStable(listed, func(i, j int) bool {
		left := strings.ToLower(listed[i].name)
		right := strings.ToLower(listed[j].name)
		if left == right {
			return listed[i].name < listed[j].name
		}
		return left < right
	})

	artwork := s.platformArtwork()
	covers := s.metadata()
	platforms := make([]map[string]any, 0, len(listed))
	totalGames := 0
	for _, platform := range listed {
		var emulator any
		if platform.launcher != nil {
			emulator = launcherName(platform.launcher)
		}
		games := make([]map[string]any, 0, len(platform.games))
		for _, game := range platform.games {
			games = append(games, map[string]any{
				"title": game.Title,
				"path":  game.Path,
				"file":  game.File,
				"art":   coverFor(covers, platform.slug, game.Path),
			})
		}
		totalGames += len(games)
		platforms = append(platforms, map[string]any{
			"slug":     platform.slug,
			"name":     platform.name,
			"art":      artwork[strings.ToLower(platform.slug)],
			"emulator": emulator,
			"games":    games,
		})
	}

	romsRoot := ""
	if len(roots) > 0 {
		romsRoot = roots[0]
	}
	return map[string]any{
		"platforms":      platforms,
		"totalGames":     totalGames,
		"romsRoot":       romsRoot,
		"coreVersion":    s.tables.coreVersion,
		"platformsKnown": len(s.tables.all()),
	}
}

// metadata reads the kept cover art map from the profile folder.
func (s *Service) metadata() map[string]any {
	profile := s.profileDir
	if profile == "" {
		profile = filepath.Join(s.appDataDir, "netstar-shell")
	}
	art := readObjectFile(filepath.Join(profile, "metadata.json"))
	if art == nil {
		return map[string]any{}
	}
	return art
}

// coverFor returns the cover kept for one ROM, keyed "<slug>:<full path>".
func coverFor(metadata map[string]any, slug, romPath string) string {
	entry, ok := metadata[slug+":"+romPath]
	if !ok {
		return ""
	}
	object, ok := entry.(map[string]any)
	if !ok {
		return ""
	}
	for _, field := range []string{"cover", "art", "image"} {
		if cover, ok := object[field].(string); ok && cover != "" {
			return cover
		}
	}
	return ""
}

// platformArtwork maps a platform folder slug to the artwork RGSX downloaded
// for it, read from <appData>/NetStar RGSX/catalog.json.
func (s *Service) platformArtwork() map[string]string {
	images := map[string]string{}
	base := filepath.Join(s.appDataDir, "NetStar RGSX")
	catalog := readObjectFile(filepath.Join(base, "catalog.json"))
	if catalog == nil {
		return images
	}
	rows, ok := catalog["platforms"].([]any)
	if !ok {
		return images
	}
	for _, row := range rows {
		entry, ok := row.(map[string]any)
		if !ok {
			continue
		}
		folder := strings.ToLower(stringField(entry["folder"]))
		if folder == "" || images[folder] != "" {
			continue
		}
		id := numberString(entry["id"])
		if id == "" {
			continue
		}
		image := filepath.Join(base, "artwork", id+".png")
		if pathExists(image) {
			images[folder] = fileURL(image)
		}
	}
	return images
}

func stringField(value any) string {
	text, _ := value.(string)
	return text
}

func numberString(value any) string {
	switch number := value.(type) {
	case float64:
		return formatNumber(number)
	case int:
		return formatNumber(float64(number))
	case string:
		if number == "" {
			return ""
		}
		return number
	default:
		return ""
	}
}

func formatNumber(value float64) string {
	if value != value { // NaN
		return ""
	}
	text := strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.6f", value), "0"), ".")
	if text == "" || text == "-" {
		return ""
	}
	return text
}

// fileURL builds a file:// URL the way Node's pathToFileURL does.
func fileURL(path string) string {
	abs, err := filepath.Abs(path)
	if err != nil {
		abs = path
	}
	slash := filepath.ToSlash(abs)
	if !strings.HasPrefix(slash, "/") {
		slash = "/" + slash
	}
	return (&url.URL{Scheme: "file", Path: slash}).String()
}

// Details returns one ROM file's facts, or nil when the file is gone or is not
// a file, like emulation.js details().
func (s *Service) Details(filePath string) map[string]any {
	if filePath == "" {
		return nil
	}
	info, err := os.Stat(filePath)
	if err != nil || !info.Mode().IsRegular() {
		return nil
	}
	return map[string]any{
		"path":    filePath,
		"file":    filepath.Base(filePath),
		"folder":  filepath.Dir(filePath),
		"size":    info.Size(),
		"changed": info.ModTime().UnixMilli(),
	}
}

// Manage returns what the Emulation section of Settings shows: the folders,
// BIOS, detected emulators and which emulator each platform opens in.
func (s *Service) Manage() map[string]any {
	found := s.detectedEmulators()
	shared := s.paths.Read()
	biosRoot := s.biosRoot()
	registry := s.loadRegistry()

	detected := make([]map[string]any, 0, len(found))
	for _, emulator := range found {
		detected = append(detected, map[string]any{
			"id":      emulator.ID,
			"name":    emulator.Name,
			"exePath": emulator.ExePath,
		})
	}

	platforms := []map[string]any{}
	if library, ok := s.Scan()["platforms"].([]map[string]any); ok {
		for _, platform := range library {
			slug := stringField(platform["slug"])
			games := 0
			if rows, ok := platform["games"].([]map[string]any); ok {
				games = len(rows)
			}
			var manual any = ""
			if entry, exists := registry.forSlug(slug); exists {
				if entry.EmulatorPath == "" {
					manual = nil
				} else {
					manual = entry.EmulatorPath
				}
			}
			platforms = append(platforms, map[string]any{
				"slug":     slug,
				"name":     platform["name"],
				"games":    games,
				"emulator": platform["emulator"],
				"manual":   manual,
			})
		}
	}

	pools := shared.Pools
	if pools == nil {
		pools = []string{}
	}
	return map[string]any{
		"paths": map[string]any{
			"romsRoot":      shared.RomsRoot,
			"pools":         pools,
			"emulatorsRoot": shared.EmulatorsRoot,
		},
		"biosRoot":             biosRoot,
		"biosExists":           isDir(biosRoot),
		"achievementsUsername": s.achievementsUsername(),
		"detected":             detected,
		"platforms":            platforms,
	}
}

// Wire records one platform's emulator by hand, or removes the manual pick
// when emulatorID is empty so the platform follows Batocera's table again.
func (s *Service) Wire(slug, emulatorID string) map[string]any {
	target := strings.ToLower(slug)
	if target == "" {
		return map[string]any{"ok": false, "error": "There is no platform to wire."}
	}
	registry := s.loadRegistry()

	if emulatorID == "" {
		registry.remove(target)
		if err := registry.save(s.registryFile()); err != nil {
			return map[string]any{"ok": false, "error": "Could not save the emulator wiring: " + err.Error()}
		}
		return map[string]any{"ok": true}
	}

	emulator := findDetected(s.detectedEmulators(), emulatorID)
	if emulator == nil {
		return map[string]any{"ok": false, "error": "That emulator is not installed."}
	}
	template := emulator.ArgumentTemplate
	if template == "" {
		template = launchTemplate(emulator.ExePath, "")
	}
	if template == "" {
		template = defaultArgumentTemplate
	}
	if err := registry.set(s.tables, target, emulator.ExePath, template); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	if err := registry.save(s.registryFile()); err != nil {
		return map[string]any{"ok": false, "error": "Could not save the emulator wiring: " + err.Error()}
	}
	return map[string]any{"ok": true}
}

// ChooseBios shows the folder picker for the BIOS folder and saves the answer.
func (s *Service) ChooseBios() map[string]any {
	if s.deps == nil || s.deps.PickFolder == nil {
		return map[string]any{"ok": false, "error": "The folder picker is not available."}
	}
	folder, ok := s.deps.PickFolder("Choose the BIOS folder", "Use folder", s.biosRoot())
	if !ok || strings.TrimSpace(folder) == "" {
		return map[string]any{"ok": true, "cancelled": true}
	}
	return s.setBios(folder)
}

// rootFor returns the ROM root that contains romPath, or "" when none does.
func (s *Service) rootFor(romPath string) string {
	resolved, err := filepath.Abs(romPath)
	if err != nil {
		resolved = filepath.Clean(romPath)
	}
	file := strings.ToLower(resolved)
	for _, root := range s.paths.RomRoots() {
		base, err := filepath.Abs(root)
		if err != nil {
			base = filepath.Clean(root)
		}
		lowerBase := strings.ToLower(base)
		if file == lowerBase || strings.HasPrefix(file, lowerBase+string(filepath.Separator)) {
			return root
		}
	}
	return ""
}

// Launch starts one ROM with the emulator its platform resolves to. When the
// platform is on Batocera's pending core, the core is downloaded first.
func (s *Service) Launch(slug, romPath string) map[string]any {
	found := s.detectedEmulators()
	registry := s.loadRegistry()

	if _, manual := registry.forSlug(slug); !manual {
		automatic := batoceraLaunch(slug, found, s.tables)
		if automatic != nil && automatic.Pending != "" {
			retroArch := findDetected(found, "retroarch")
			wanted := automatic.PendingList
			if len(wanted) == 0 {
				wanted = []string{automatic.Pending}
			}
			failures := []string{}
			for _, name := range wanted {
				if _, err := ensureCore(retroArch, name); err != nil {
					failures = append(failures, err.Error())
					continue
				}
				failures = nil
				break
			}
			if len(failures) > 0 {
				return map[string]any{"ok": false, "error": failures[len(failures)-1]}
			}
		}
	}

	if retroArch := findDetected(found, "retroarch"); retroArch != nil {
		padIndex := 1
		if s.PadIndex != nil {
			padIndex = s.PadIndex()
		}
		writeRetroArchKiosk(retroArch, padIndex)
	}

	root := s.rootFor(romPath)
	adapter := &registryAdapter{reg: registry, tables: s.tables, found: found}
	result, err := s.launchInRoot(root, slug, romPath, adapter, found)
	if err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return result
}

// launchInRoot holds the ROM to the root that was scanned, like
// library.js launch().
func (s *Service) launchInRoot(root, slug, romPath string, adapter *registryAdapter, found []detectedEmulator) (map[string]any, error) {
	if romPath == "" {
		return nil, errors.New("launch needs a ROM path.")
	}
	rootAbs, err := filepath.Abs(root)
	if err != nil {
		rootAbs = filepath.Clean(root)
	}
	resolved, err := filepath.Abs(romPath)
	if err != nil {
		resolved = filepath.Clean(romPath)
	}
	prefix := rootAbs
	if !strings.HasSuffix(prefix, string(filepath.Separator)) {
		prefix += string(filepath.Separator)
	}
	if !strings.HasPrefix(strings.ToLower(resolved), strings.ToLower(prefix)) {
		return nil, fmt.Errorf("%s is not in %s.", filepath.Base(resolved), rootAbs)
	}
	return s.launchFile(slug, resolved, adapter, found)
}

// launchFile starts a ROM file the caller picked itself, with no root to hold
// it to, like library.js launchFile().
func (s *Service) launchFile(slug, romPath string, adapter *registryAdapter, found []detectedEmulator) (map[string]any, error) {
	platform := s.tables.find(slug)
	if platform == nil {
		return nil, fmt.Errorf(`"%s" is not in the platform table.`, slug)
	}
	if romPath == "" {
		return nil, errors.New("launch needs a ROM path.")
	}
	resolved, err := filepath.Abs(romPath)
	if err != nil {
		resolved = filepath.Clean(romPath)
	}
	if !pathExists(resolved) {
		return nil, fmt.Errorf("%s is not there any more.", filepath.Base(resolved))
	}

	launcher := launcherFor(platform.Slug, adapter, found, s.tables)
	if launcher == nil {
		return nil, fmt.Errorf("No emulator for %s yet - pick one, or install RetroArch.", platform.Name)
	}
	if !pathExists(launcher.EmulatorPath) {
		return nil, fmt.Errorf("%s is not installed any more.", launcher.EmulatorPath)
	}

	emulatorPath, args, err := buildCommand(launcher, resolved)
	if err != nil {
		return nil, err
	}
	if s.deps == nil || s.deps.LaunchFile == nil {
		return nil, errors.New("Starting emulators is not available in the Wails shell yet.")
	}
	if err := s.deps.LaunchFile(emulatorPath, args); err != nil {
		return nil, err
	}
	return map[string]any{
		"ok":       true,
		"platform": platform.Name,
		"emulator": launcherName(launcher),
		"args":     args,
	}, nil
}
