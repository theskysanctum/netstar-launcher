package emulation

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

const (
	defaultArgumentTemplate = `"{rom}"`
	retrArchKioskFile       = "netstar-retroarch.cfg"
)

// normalizeConfig matches emulator-config.js normalizeConfig: the emulator
// path is empty when missing, and the template defaults to "{rom}".
func normalizeConfig(emulatorPath, argumentTemplate string) (string, string) {
	if argumentTemplate == "" {
		argumentTemplate = defaultArgumentTemplate
	}
	return emulatorPath, argumentTemplate
}

// formatArguments replaces {rom} with the raw ROM path. The template owns the
// quoting, like emulator-config.js formatArguments.
func formatArguments(argumentTemplate, romPath string) string {
	if argumentTemplate == "" {
		argumentTemplate = defaultArgumentTemplate
	}
	return strings.ReplaceAll(argumentTemplate, "{rom}", romPath)
}

type registryEntry struct {
	EmulatorPath     string
	ArgumentTemplate string
}

// emulatorRegistry is the per-launcher wiring file under
// <appData>/NetStar ROMs/emulators.json.
type emulatorRegistry struct {
	emulators       map[string]registryEntry
	extraRomFolders []any
}

func newRegistry() *emulatorRegistry {
	return &emulatorRegistry{
		emulators:       map[string]registryEntry{},
		extraRomFolders: []any{},
	}
}

// loadRegistry reads emulators.json. A missing or malformed file gives an empty
// registry, matching EmulatorRegistry.load().
func loadRegistry(file string) *emulatorRegistry {
	reg := newRegistry()
	data, err := os.ReadFile(file)
	if err != nil {
		return reg
	}
	var raw map[string]any
	if json.Unmarshal(data, &raw) != nil || raw == nil {
		return reg
	}
	if folders, ok := raw["extraRomFolders"].([]any); ok {
		reg.extraRomFolders = append(reg.extraRomFolders, folders...)
	}
	if emulators, ok := raw["emulators"].(map[string]any); ok {
		for slug, value := range emulators {
			config, ok := value.(map[string]any)
			if !ok {
				config = map[string]any{}
			}
			path := ""
			if text, ok := config["emulatorPath"].(string); ok && text != "" {
				path = text
			}
			template := ""
			if text, ok := config["argumentTemplate"].(string); ok {
				template = text
			}
			path, template = normalizeConfig(path, template)
			reg.emulators[strings.ToLower(slug)] = registryEntry{
				EmulatorPath:     path,
				ArgumentTemplate: template,
			}
		}
	}
	return reg
}

// forSlug returns the recorded config for a slug and whether an entry exists.
// An entry with an empty path exists (normalizeConfig turned it into null in JS).
func (r *emulatorRegistry) forSlug(slug string) (registryEntry, bool) {
	if r == nil || slug == "" {
		return registryEntry{}, false
	}
	entry, ok := r.emulators[strings.ToLower(slug)]
	return entry, ok
}

func (r *emulatorRegistry) remove(slug string) {
	if r == nil || slug == "" {
		return
	}
	delete(r.emulators, strings.ToLower(slug))
}

// set records a platform wiring, matching EmulatorRegistry.set(): the slug
// must be in the platform table and the path must not be empty.
func (r *emulatorRegistry) set(t *tables, slug, emulatorPath, argumentTemplate string) error {
	lower := strings.ToLower(slug)
	if t.find(lower) == nil {
		return &plainError{`"` + slug + `" is not in the platform table.`}
	}
	if emulatorPath == "" {
		return &plainError{"An emulator path is required."}
	}
	emulatorPath, argumentTemplate = normalizeConfig(emulatorPath, argumentTemplate)
	r.emulators[lower] = registryEntry{
		EmulatorPath:     emulatorPath,
		ArgumentTemplate: argumentTemplate,
	}
	return nil
}

// save writes the registry atomically as {emulators, extraRomFolders}.
func (r *emulatorRegistry) save(file string) error {
	emulators := map[string]any{}
	for slug, entry := range r.emulators {
		var path any = entry.EmulatorPath
		if entry.EmulatorPath == "" {
			path = nil
		}
		emulators[slug] = map[string]any{
			"emulatorPath":     path,
			"argumentTemplate": entry.ArgumentTemplate,
		}
	}
	folders := r.extraRomFolders
	if folders == nil {
		folders = []any{}
	}
	return storefile.WriteJSON(file, map[string]any{
		"emulators":       emulators,
		"extraRomFolders": folders,
	}, true)
}

// plainError is a simple error with no wrapping, used for the user-facing
// sentences the Electron code throws.
type plainError struct{ text string }

func (e *plainError) Error() string { return e.text }

// setupFile is NetStar Setup's setup.json under AppData.
func (s *Service) setupFile() string {
	return filepath.Join(s.appDataDir, "NetStar Setup", "setup.json")
}

// romsFile is a file under the NetStar ROMs folder, where the library wiring
// lives.
func (s *Service) romsFile(name string) string {
	return filepath.Join(s.appDataDir, "NetStar ROMs", name)
}

func (s *Service) settingsFile() string {
	return s.romsFile("roms.json")
}

func (s *Service) registryFile() string {
	return s.romsFile("emulators.json")
}

func readObjectFile(file string) map[string]any {
	data, err := os.ReadFile(file)
	if err != nil {
		return nil
	}
	var value map[string]any
	if json.Unmarshal(data, &value) != nil || value == nil {
		return nil
	}
	return value
}

func copyMap(source map[string]any) map[string]any {
	copied := make(map[string]any, len(source))
	for key, value := range source {
		copied[key] = value
	}
	return copied
}

func mergeSubObject(defaults map[string]any, parsed map[string]any, key string) map[string]any {
	merged := copyMap(defaults)
	if parsed == nil {
		return merged
	}
	if sub, ok := parsed[key].(map[string]any); ok {
		for k, v := range sub {
			merged[k] = v
		}
	}
	return merged
}

// defaultSetup matches emulation.js defaultSetup().
func (s *Service) defaultSetup() map[string]any {
	return map[string]any{
		"biosRoot":     filepath.Join(s.homeDir(), "NetStar Shell", "BIOS"),
		"overrides":    map[string]any{},
		"achievements": map[string]any{"username": ""},
	}
}

// currentSetup merges setup.json over the defaults, keeping any other fields
// the file holds, like emulation.js currentSetup().
func (s *Service) currentSetup() map[string]any {
	defaults := s.defaultSetup()
	parsed := readObjectFile(s.setupFile())
	if parsed == nil {
		return defaults
	}
	merged := copyMap(defaults)
	for key, value := range parsed {
		merged[key] = value
	}
	merged["overrides"] = mergeSubObject(defaults["overrides"].(map[string]any), parsed, "overrides")
	merged["achievements"] = mergeSubObject(defaults["achievements"].(map[string]any), parsed, "achievements")
	return merged
}

// currentSettings merges the library's roms.json over {overrides: {}}.
func (s *Service) currentSettings() map[string]any {
	defaults := map[string]any{"overrides": map[string]any{}}
	parsed := readObjectFile(s.settingsFile())
	if parsed == nil {
		return defaults
	}
	merged := copyMap(defaults)
	for key, value := range parsed {
		merged[key] = value
	}
	merged["overrides"] = mergeSubObject(defaults["overrides"].(map[string]any), parsed, "overrides")
	return merged
}

// biosRoot is the BIOS folder chosen in Settings, or the default one.
func (s *Service) biosRoot() string {
	setup := s.currentSetup()
	if root, ok := setup["biosRoot"].(string); ok && strings.TrimSpace(root) != "" {
		return root
	}
	return filepath.Join(s.homeDir(), "NetStar Shell", "BIOS")
}

func (s *Service) achievementsUsername() string {
	setup := s.currentSetup()
	if achievements, ok := setup["achievements"].(map[string]any); ok {
		if username, ok := achievements["username"].(string); ok {
			return username
		}
	}
	return ""
}

// handPickedOverrides merges the library's roms.json overrides with NetStar
// Setup's setup.json overrides; setup.json wins, as in emulation.js.
func (s *Service) handPickedOverrides() map[string]string {
	overrides := map[string]string{}
	add := func(value any) {
		object, ok := value.(map[string]any)
		if !ok {
			return
		}
		for id, raw := range object {
			if text, ok := raw.(string); ok && text != "" {
				overrides[id] = text
			}
		}
	}
	add(s.currentSettings()["overrides"])
	add(s.currentSetup()["overrides"])
	return overrides
}

// setBios saves a picked BIOS folder to setup.json, like emulation.js setBios().
func (s *Service) setBios(folder string) map[string]any {
	target := strings.TrimSpace(folder)
	if target == "" {
		return map[string]any{"ok": false, "error": "There is no folder to use."}
	}
	setup := s.currentSetup()
	setup["biosRoot"] = target
	if err := storefile.WriteJSON(s.setupFile(), setup, true); err != nil {
		return map[string]any{"ok": false, "error": "Could not save the BIOS folder: " + err.Error()}
	}
	return map[string]any{"ok": true, "biosRoot": target}
}
