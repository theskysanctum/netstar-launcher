// Package settings keeps the launcher's own settings (settings.json) with the
// same defaults and cleaning rules as the Electron app, so both builds read
// and write one file.
package settings

import (
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// ProfileFolder is the profile folder used before the NetStar rename. It is
// kept so existing settings and user data keep working.
const ProfileFolder = "netstar-shell"

// SettingsFile is the launcher's own settings file inside the profile folder.
const SettingsFile = "settings.json"

// DefaultDir returns the NetStar profile folder for the current user.
func DefaultDir() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, ProfileFolder), nil
}

var (
	hexColour    = regexp.MustCompile(`^#[0-9a-f]{6}$`)
	dataImage    = regexp.MustCompile(`(?i)^data:image/(?:png|jpeg|webp|gif);base64,`)
	uiFonts      = map[string]bool{"gaming": true, "roboto": true, "rajdhani": true, "orbitron": true}
	menuStyles   = map[string]bool{"menu": true, "consoleui": true}
	viewStyles   = map[string]bool{"auto": true, "menu": true, "consoleui": true}
	startIcons   = map[string]bool{"apps": true, "grid_view": true, "dashboard": true}
	pointerSizes = map[float64]bool{32: true, 48: true, 64: true}
	pointerMoves = map[string]bool{"spin": true, "slow": true, "still": true}
	pointerShape = map[string]bool{"all": true, "arrow": true}
)

const (
	maxIconChars     = 400000
	maxBackdropChars = 1500000
)

// Defaults returns a copy of the default settings.
func Defaults() map[string]any {
	return map[string]any{
		"uiFont":             "gaming",
		"menuStyle":          "menu",
		"viewStyle":          "auto",
		"kiosk":              false,
		"sounds":             true,
		"palette":            "",
		"accent":             "#38bdf8",
		"secondary":          "",
		"dim":                0.9,
		"backdropImage":      "",
		"backdropImageName":  "",
		"backdropBlur":       0,
		"displayId":          "",
		"pointerSize":        32,
		"pointerMotion":      "spin",
		"pointerShapes":      "all",
		"startIcon":          "grid_view",
		"startIconImage":     "",
		"startIconImageName": "",
	}
}

// Clean applies the Electron settings rules to any saved or patched values.
func Clean(input map[string]any) map[string]any {
	out := Defaults()
	if input == nil {
		return out
	}

	kiosk, _ := input["kiosk"].(bool)
	out["kiosk"] = kiosk
	if sounds, ok := input["sounds"].(bool); ok {
		out["sounds"] = sounds
	}

	viewStyle := strings.ToLower(asString(input["viewStyle"]))
	if viewStyles[viewStyle] {
		out["viewStyle"] = viewStyle
	} else if gameView, ok := input["gameView"].(bool); ok && !gameView {
		out["viewStyle"] = "menu"
	}

	if font := asString(input["uiFont"]); uiFonts[font] {
		out["uiFont"] = font
	}
	if menuStyle := asString(input["menuStyle"]); menuStyles[menuStyle] {
		out["menuStyle"] = menuStyle
	}

	palette := strings.ToLower(asString(input["palette"]))
	if hexColour.MatchString(palette) {
		out["palette"] = palette
	}
	accent := strings.ToLower(asString(input["accent"]))
	if hexColour.MatchString(accent) {
		out["accent"] = accent
	}
	secondary := strings.ToLower(asString(input["secondary"]))
	if hexColour.MatchString(secondary) {
		out["secondary"] = secondary
	}

	if dim, ok := asFloat(input["dim"]); ok {
		out["dim"] = math.Round(clampFloat(dim, 0, 1)*100) / 100
	}

	backdrop := asString(input["backdropImage"])
	if len(backdrop) <= maxBackdropChars && dataImage.MatchString(backdrop) {
		out["backdropImage"] = backdrop
		out["backdropImageName"] = truncate(asString(input["backdropImageName"]), 120)
	} else {
		out["backdropImage"] = ""
		out["backdropImageName"] = ""
	}

	if blur, ok := asFloat(input["backdropBlur"]); ok {
		out["backdropBlur"] = int(math.Round(clampFloat(blur, 0, 40)))
	}

	out["displayId"] = truncate(asString(input["displayId"]), 80)

	if size, ok := asFloat(input["pointerSize"]); ok && pointerSizes[size] {
		out["pointerSize"] = int(size)
	}
	if motion := asString(input["pointerMotion"]); pointerMoves[motion] {
		out["pointerMotion"] = motion
	}
	if shapes := asString(input["pointerShapes"]); pointerShape[shapes] {
		out["pointerShapes"] = shapes
	}

	if icon := asString(input["startIcon"]); startIcons[icon] {
		out["startIcon"] = icon
	}

	iconImage := asString(input["startIconImage"])
	if len(iconImage) <= maxIconChars && dataImage.MatchString(iconImage) {
		out["startIconImage"] = iconImage
		out["startIconImageName"] = truncate(asString(input["startIconImageName"]), 120)
	} else {
		out["startIconImage"] = ""
		out["startIconImageName"] = ""
	}

	return out
}

// Store is the settings file. All access goes through its mutex.
type Store struct {
	mu     sync.Mutex
	dir    string
	cache  map[string]any
	loaded bool
}

// New returns a settings store in the given profile folder.
func New(dir string) *Store {
	return &Store{dir: dir}
}

// Dir returns the profile folder.
func (s *Store) Dir() string { return s.dir }

// File returns the path of settings.json.
func (s *Store) File() string { return filepath.Join(s.dir, SettingsFile) }

// Load returns the cleaned settings. A missing or broken file gives defaults.
func (s *Store) Load() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadLocked()
	return clone(s.cache)
}

// Set merges patch into the saved settings, cleans the result and writes it.
// The in-memory copy changes even when the write fails, so the choice applies
// for this session.
func (s *Store) Set(patch map[string]any) (map[string]any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadLocked()
	merged := clone(s.cache)
	for key, value := range patch {
		merged[key] = value
	}
	s.cache = Clean(merged)
	result := clone(s.cache)
	err := storefile.WriteJSON(s.File(), result, true)
	return result, err
}

func (s *Store) loadLocked() {
	if s.loaded {
		return
	}
	s.loaded = true
	saved, _ := storefile.ReadJSON(s.File(), nil).(map[string]any)
	s.cache = Clean(saved)
}

func asString(value any) string {
	text, _ := value.(string)
	return text
}

func asFloat(value any) (float64, bool) {
	switch number := value.(type) {
	case float64:
		if math.IsNaN(number) || math.IsInf(number, 0) {
			return 0, false
		}
		return number, true
	case float32:
		return float64(number), true
	case int:
		return float64(number), true
	case int64:
		return float64(number), true
	}
	return 0, false
}

func clampFloat(value, low, high float64) float64 {
	if value < low {
		return low
	}
	if value > high {
		return high
	}
	return value
}

func truncate(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	return text[:limit]
}

func clone(source map[string]any) map[string]any {
	out := make(map[string]any, len(source))
	for key, value := range source {
		out[key] = value
	}
	return out
}
