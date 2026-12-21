// Package recents keeps the last few things opened from the launcher, newest
// first: twelve entries at most, deduplicated by kind and id, clearable from
// the launcher.
package recents

import (
	"path/filepath"
	"sync"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// FileName is the recents file inside the profile folder.
const FileName = "recents.json"

// Max is the number of entries kept.
const Max = 12

var kinds = map[string]bool{
	"program":  true,
	"site":     true,
	"launcher": true,
	"game":     true,
	"webgame":  true,
	"mygame":   true,
}

// Store is the recents.json file. All access goes through its mutex.
type Store struct {
	mu    sync.Mutex
	dir   string
	cache []map[string]any
	ready bool
}

// New returns the recents store in the given profile folder.
func New(dir string) *Store {
	return &Store{dir: dir}
}

// File returns the path of recents.json.
func (s *Store) File() string { return filepath.Join(s.dir, FileName) }

// List returns the saved entries, newest first.
func (s *Store) List() []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadLocked()
	return cloneList(s.cache)
}

// Add puts one entry first, removes an older copy of the same kind and id,
// and saves the list. An entry without a known kind, id or name is ignored.
func (s *Store) Add(entry map[string]any) []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadLocked()
	stamped := clone(entry)
	stamped["at"] = time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
	fresh := clean([]map[string]any{stamped})
	if len(fresh) == 0 {
		return cloneList(s.cache)
	}
	next := []map[string]any{fresh[0]}
	for _, old := range s.cache {
		if old["kind"] == fresh[0]["kind"] && old["id"] == fresh[0]["id"] {
			continue
		}
		next = append(next, old)
	}
	s.cache = clean(next)
	_ = storefile.WriteJSON(s.File(), map[string]any{"version": 1, "items": s.cache}, true)
	return cloneList(s.cache)
}

// Clear empties the list and saves it.
func (s *Store) Clear() []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cache = []map[string]any{}
	s.ready = true
	_ = storefile.WriteJSON(s.File(), map[string]any{"version": 1, "items": []any{}}, true)
	return cloneList(s.cache)
}

func (s *Store) loadLocked() {
	if s.ready {
		return
	}
	s.ready = true
	s.cache = []map[string]any{}
	if saved, ok := storefile.ReadJSON(s.File(), nil).(map[string]any); ok {
		if items, ok := saved["items"].([]any); ok {
			raw := make([]map[string]any, 0, len(items))
			for _, item := range items {
				if entry, ok := item.(map[string]any); ok {
					raw = append(raw, entry)
				}
			}
			s.cache = clean(raw)
		}
	}
}

func clean(items []map[string]any) []map[string]any {
	out := make([]map[string]any, 0, len(items))
	seen := map[string]bool{}
	for _, entry := range items {
		kind, _ := entry["kind"].(string)
		id := asText(entry["id"])
		name := asText(entry["name"])
		if !kinds[kind] || id == "" || name == "" {
			continue
		}
		key := kind + ":" + id
		if seen[key] {
			continue
		}
		seen[key] = true
		at := asText(entry["at"])
		if at == "" {
			at = time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
		}
		adult, _ := entry["adult"].(bool)
		out = append(out, map[string]any{
			"kind":  kind,
			"id":    id,
			"name":  name,
			"at":    at,
			"adult": adult,
		})
		if len(out) >= Max {
			break
		}
	}
	return out
}

func asText(value any) string {
	switch typed := value.(type) {
	case string:
		return typed
	case float64:
		if typed == float64(int64(typed)) {
			return intToString(int64(typed))
		}
	case int:
		return intToString(int64(typed))
	case int64:
		return intToString(typed)
	}
	return ""
}

func intToString(n int64) string {
	if n == 0 {
		return "0"
	}
	negative := n < 0
	if negative {
		n = -n
	}
	var digits []byte
	for n > 0 {
		digits = append([]byte{byte('0' + n%10)}, digits...)
		n /= 10
	}
	if negative {
		return "-" + string(digits)
	}
	return string(digits)
}

func clone(entry map[string]any) map[string]any {
	out := make(map[string]any, len(entry))
	for key, value := range entry {
		out[key] = value
	}
	return out
}

func cloneList(items []map[string]any) []map[string]any {
	out := make([]map[string]any, 0, len(items))
	for _, item := range items {
		out = append(out, clone(item))
	}
	return out
}
