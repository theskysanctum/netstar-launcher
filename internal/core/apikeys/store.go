// Package apikeys keeps the family's API keys in one file, api.json inside
// the NetStar profile. Electron (through NetStar Core) and the Go programs
// read and write the same file, so a key is typed once.
package apikeys

import (
	"path/filepath"
	"strings"
	"sync"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// FileName is the shared key file inside the profile folder.
const FileName = "api.json"

// Services lists the services and the fields each holds. Unknown services
// and fields are dropped on read and write.
var Services = []struct {
	Name   string
	Fields []string
}{
	{"igdb", []string{"clientId", "clientSecret"}},
	{"realdebrid", []string{"token"}},
	{"retroachievements", []string{"username", "key"}},
	{"github", []string{"token"}},
	{"tmdb", []string{"key", "token"}},
	{"tvdb", []string{"key"}},
	{"anilist", []string{"token"}},
	{"stashdb", []string{"key"}},
	{"theporndb", []string{"token"}},
}

// Store is the api.json file. All access goes through its mutex.
type Store struct {
	mu  sync.Mutex
	dir string
}

// New returns the key store in the given profile folder.
func New(dir string) *Store {
	return &Store{dir: dir}
}

// File returns the path of api.json.
func (s *Store) File() string { return filepath.Join(s.dir, FileName) }

// Get returns every service and field, with an empty string when not set.
func (s *Store) Get() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	saved, _ := storefile.ReadJSON(s.File(), nil).(map[string]any)
	return Clean(saved)
}

// Set writes the whole store and returns {ok, keys} or {ok, error}.
func (s *Store) Set(input map[string]any) map[string]any {
	keys := Clean(input)
	s.mu.Lock()
	err := storefile.WriteJSON(s.File(), keys, true)
	s.mu.Unlock()
	if err != nil {
		return map[string]any{"ok": false, "error": "Those keys could not be saved."}
	}
	return map[string]any{"ok": true, "keys": keys}
}

// Clean keeps only the known services and fields, as trimmed strings.
func Clean(input map[string]any) map[string]any {
	keys := map[string]any{}
	for _, service := range Services {
		given, _ := input[service.Name].(map[string]any)
		fields := map[string]any{}
		for _, field := range service.Fields {
			text, _ := given[field].(string)
			fields[field] = strings.TrimSpace(text)
		}
		keys[service.Name] = fields
	}
	return keys
}
