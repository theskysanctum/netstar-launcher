// Package launcherplace remembers where the launcher was left: the open tab
// and the chip pressed on it. It is not a setting, and the page checks each
// value against the chips it draws before using one.
package launcherplace

import (
	"path/filepath"
	"reflect"
	"sync"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// FileName is the place file inside the profile folder.
const FileName = "launcher-place.json"

const maxChars = 40

var tabs = map[string]bool{
	"apps":       true,
	"extensions": true,
	"gaming":     true,
	"web":        true,
	"media":      true,
	"shop":       true,
	"emulation":  true,
}

// Store is the launcher-place.json file. All access goes through its mutex.
type Store struct {
	mu    sync.Mutex
	dir   string
	cache map[string]any
}

// New returns the place store in the given profile folder.
func New(dir string) *Store {
	return &Store{dir: dir}
}

// File returns the path of launcher-place.json.
func (s *Store) File() string { return filepath.Join(s.dir, FileName) }

// Front is the place used before the page has saved one.
func Front() map[string]any {
	return map[string]any{
		"version": 1,
		"tab":     "gaming",
		"filters": map[string]any{"apps": "", "gaming": "", "web": "", "shop": ""},
	}
}

// Clean keeps a known tab and short text filters.
func Clean(input map[string]any) map[string]any {
	out := Front()
	if input == nil {
		return out
	}
	if tab, ok := input["tab"].(string); ok && tabs[tab] {
		out["tab"] = tab
	}
	filters, _ := input["filters"].(map[string]any)
	outFilters := map[string]any{}
	for _, key := range []string{"apps", "gaming", "web", "shop"} {
		text, _ := filters[key].(string)
		outFilters[key] = truncate(text, maxChars)
	}
	out["filters"] = outFilters
	return out
}

// Get returns the saved place.
func (s *Store) Get() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cache == nil {
		saved, _ := storefile.ReadJSON(s.File(), nil).(map[string]any)
		s.cache = Clean(saved)
	}
	return clone(s.cache)
}

// Set cleans and saves the place, unless it is the same as the saved one.
func (s *Store) Set(input map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cache == nil {
		saved, _ := storefile.ReadJSON(s.File(), nil).(map[string]any)
		s.cache = Clean(saved)
	}
	next := Clean(input)
	if reflect.DeepEqual(s.cache, next) {
		return clone(s.cache)
	}
	s.cache = next
	_ = storefile.WriteJSON(s.File(), next, true)
	return clone(s.cache)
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
