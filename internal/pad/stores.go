package pad

import (
	"math"
	"path/filepath"
	"regexp"
	"strings"
	"sync"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// PointerSettings is the cleaned pointer.json shape.
type PointerSettings struct {
	Enabled  bool    `json:"enabled"`
	Speed    int     `json:"speed"`
	Deadzone float64 `json:"deadzone"`
	Curve    float64 `json:"curve"`
	Scroll   int     `json:"scroll"`
	Spin     float64 `json:"spin"`
}

func pointerToMap(settings PointerSettings) map[string]any {
	return map[string]any{
		"enabled": settings.Enabled, "speed": settings.Speed, "deadzone": settings.Deadzone,
		"curve": settings.Curve, "scroll": settings.Scroll, "spin": settings.Spin,
	}
}

// CleanPointer fills every missing or invalid field from the defaults and
// clamps the rest, so a hand-edited file cannot leave the pointer unreachable.
func CleanPointer(input map[string]any) PointerSettings {
	out := DefaultPointer
	if input == nil {
		return out
	}
	if enabled, ok := input["enabled"].(bool); ok {
		out.Enabled = enabled
	}
	if value, ok := floatValue(input["speed"]); ok {
		out.Speed = clampInt(int(math.Round(value)), 4, 40)
	}
	if value, ok := floatValue(input["deadzone"]); ok {
		out.Deadzone = clampFloat(math.Round(value*100)/100, 0.02, 0.4)
	}
	if value, ok := floatValue(input["curve"]); ok {
		out.Curve = clampFloat(math.Round(value*100)/100, 1, 2)
	}
	if value, ok := floatValue(input["scroll"]); ok {
		out.Scroll = clampInt(int(math.Round(value)), 1, 24)
	}
	if value, ok := floatValue(input["spin"]); ok {
		out.Spin = clampFloat(math.Round(value*100)/100, 0.05, 1)
	}
	return out
}

func clampFloat(value, min, max float64) float64 {
	if math.IsNaN(value) || value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}

// PointerStore owns pointer.json.
type PointerStore struct {
	path string
	mu   sync.Mutex
}

func NewPointerStore(profileDir string) *PointerStore {
	return &PointerStore{path: filepath.Join(profileDir, "pointer.json")}
}

func (s *PointerStore) File() string { return s.path }

func (s *PointerStore) Get() PointerSettings {
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, _ := storefile.ReadJSON(s.path, nil).(map[string]any)
	return CleanPointer(raw)
}

// Set merges input over the saved values and writes the cleaned result.
func (s *PointerStore) Set(input map[string]any) PointerSettings {
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, _ := storefile.ReadJSON(s.path, nil).(map[string]any)
	merged := pointerToMap(CleanPointer(raw))
	for key, value := range input {
		merged[key] = value
	}
	next := CleanPointer(merged)
	_ = storefile.WriteJSON(s.path, next, true)
	return next
}

// LedStore owns leds.json, including per-controller profiles.
type LedStore struct {
	path string
	mu   sync.Mutex
}

type ledFile struct {
	Leds
	Profiles map[string]Leds
}

func NewLedStore(profileDir string) *LedStore {
	return &LedStore{path: filepath.Join(profileDir, "leds.json")}
}

func (s *LedStore) File() string { return s.path }

func cleanLedsMap(input map[string]any) Leds {
	out := DefaultLeds
	if input == nil {
		return out
	}
	if raw, ok := input["colour"].(string); ok {
		colour := strings.ToLower(raw)
		if hexColourPattern.MatchString(colour) {
			out.Colour = colour
		}
	}
	if value, ok := input["pattern"]; ok {
		if number, isNumber := floatValue(value); isNumber && number == math.Trunc(number) && number >= 0 && number <= 0x1f {
			out.Pattern = int(number)
		}
	}
	return out
}

func ledToMap(leds Leds) map[string]any {
	return map[string]any{"colour": leds.Colour, "pattern": leds.Pattern}
}

func cleanLedStore(raw map[string]any) ledFile {
	store := ledFile{Leds: cleanLedsMap(raw), Profiles: map[string]Leds{}}
	if raw == nil {
		return store
	}
	profiles, ok := raw["profiles"].(map[string]any)
	if !ok {
		return store
	}
	for key, value := range profiles {
		if key == "" {
			continue
		}
		entry, _ := value.(map[string]any)
		store.Profiles[key] = cleanLedsMap(entry)
	}
	return store
}

func canonicalKey(key string) string {
	lower := strings.ToLower(key)
	var b strings.Builder
	for _, r := range lower {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func modelOfKey(key string) string {
	parts := strings.Split(key, ":")
	if len(parts) < 2 || parts[0] == "" || parts[1] == "" {
		return ""
	}
	return strings.ToLower(parts[0]) + ":" + strings.ToLower(parts[1])
}

var addressChars = regexp.MustCompile(`^[0-9a-f:.\- ]+$`)

func isAddressKey(key string) bool {
	parts := strings.Split(key, ":")
	if len(parts) <= 2 {
		return false
	}
	identity := strings.Join(parts[2:], ":")
	if identity == "" || !addressChars.MatchString(strings.ToLower(identity)) {
		return false
	}
	hex := 0
	for _, r := range strings.ToLower(identity) {
		if (r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') {
			hex++
		}
	}
	return hex >= 12
}

func profileKeyFor(store ledFile, key string) string {
	id := key
	if id == "" {
		return ""
	}
	if _, exists := store.Profiles[id]; exists {
		return id
	}
	wanted := canonicalKey(id)
	if wanted == "" {
		return ""
	}
	for candidate := range store.Profiles {
		if canonicalKey(candidate) == wanted {
			return candidate
		}
	}
	model := modelOfKey(id)
	if model == "" {
		return ""
	}
	var sameModel []string
	for candidate := range store.Profiles {
		if modelOfKey(candidate) == model {
			sameModel = append(sameModel, candidate)
		}
	}
	if len(sameModel) != 1 {
		return ""
	}
	if isAddressKey(sameModel[0]) == isAddressKey(id) {
		return ""
	}
	return sameModel[0]
}

func (s *LedStore) loadLocked() ledFile {
	raw, _ := storefile.ReadJSON(s.path, nil).(map[string]any)
	return cleanLedStore(raw)
}

func (s *LedStore) saveLocked(store ledFile) {
	out := make(map[string]any)
	for key, value := range ledToMap(store.Leds) {
		out[key] = value
	}
	profiles := make(map[string]any, len(store.Profiles))
	for key, value := range store.Profiles {
		profiles[key] = ledToMap(value)
	}
	out["profiles"] = profiles
	_ = storefile.WriteJSON(s.path, out, true)
}

// Get returns the saved lights for a controller key, or the global fallback.
func (s *LedStore) Get(key string) Leds {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.loadLocked()
	saved := profileKeyFor(store, key)
	if saved != "" {
		return store.Profiles[saved]
	}
	return store.Leds
}

// Set merges input into the controller's existing profile (or the global
// fallback when key is empty), cleaned and clamped.
func (s *LedStore) Set(input map[string]any, key string) Leds {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.loadLocked()
	id := key
	target := ""
	if id != "" {
		target = profileKeyFor(store, id)
		if target == "" {
			target = id
		}
	}
	base := store.Leds
	if target != "" {
		base = store.Profiles[target]
	}
	merged := ledToMap(base)
	for k, v := range input {
		merged[k] = v
	}
	next := cleanLedsMap(merged)
	if target != "" {
		store.Profiles[target] = next
	} else {
		store.Leds = next
	}
	s.saveLocked(store)
	return next
}

// TriggerStore owns triggers.json.
type TriggerStore struct {
	path string
	mu   sync.Mutex
}

func NewTriggerStore(profileDir string) *TriggerStore {
	return &TriggerStore{path: filepath.Join(profileDir, "triggers.json")}
}

func (s *TriggerStore) File() string { return s.path }

func (s *TriggerStore) loadLocked() Triggers {
	raw, _ := storefile.ReadJSON(s.path, nil).(map[string]any)
	return CleanTriggers(raw)
}

// Get returns the saved trigger presets.
func (s *TriggerStore) Get() Triggers {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLocked()
}

// Set merges input into each saved side and writes the cleaned result.
func (s *TriggerStore) Set(input map[string]any) Triggers {
	s.mu.Lock()
	defer s.mu.Unlock()
	store := s.loadLocked()
	legacy := map[string]any(nil)
	if input != nil {
		if _, has := input["mode"]; has {
			legacy = input
		}
		if _, has := input["strength"]; has {
			legacy = input
		}
	}
	merge := func(name string, current TriggerSide) TriggerSide {
		var patch map[string]any
		if input != nil {
			if nested, ok := input[name].(map[string]any); ok {
				patch = nested
			}
		}
		if patch == nil {
			patch = legacy
		}
		merged := triggerSideMap(current)
		for key, value := range patch {
			merged[key] = value
		}
		return cleanTriggerSideMap(merged)
	}
	next := Triggers{
		Left:  merge("left", store.Left),
		Right: merge("right", store.Right),
	}
	_ = storefile.WriteJSON(s.path, triggersToMap(next), true)
	return next
}
