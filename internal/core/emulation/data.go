// Package emulation reads the emulated library: the ROM folders that hold
// something playable, the emulator each platform opens in, the folder and BIOS
// wiring shared with the other NetStar programs, and launching one ROM.
//
// It is the Go port of electron/emulation.js and the parts of
// vendor/netstar-core it uses (library.js, platforms.js, retroarch-cores.js,
// emulator-config.js, emulator-registry.js, emulator-wiring.js detection) and
// electron/core-download.js. The data files under data/ are copies of the
// checked-in JS tables, made by scripts/export-emulation-data.js.
package emulation

import (
	"embed"
	"encoding/json"
	"strings"
)

//go:embed data/platforms.json data/cores.json data/batocera-systems.json
var dataFS embed.FS

type platformInfo struct {
	Slug       string   `json:"slug"`
	Name       string   `json:"name"`
	Category   string   `json:"category"`
	Extensions []string `json:"extensions"`
}

type platformsDoc struct {
	SchemaVersion int            `json:"schemaVersion"`
	CoreVersion   string         `json:"coreVersion"`
	Platforms     []platformInfo `json:"platforms"`
}

type batoceraEntry struct {
	Emulator string   `json:"emulator"`
	Cores    []string `json:"cores"`
}

type batoceraDoc struct {
	Systems map[string][]batoceraEntry `json:"systems"`
}

type coresDoc struct {
	Cores []struct {
		Slug string `json:"slug"`
		Core string `json:"core"`
	} `json:"cores"`
}

// tables holds the embedded emulation tables, loaded once per Service.
type tables struct {
	coreVersion string
	platforms   []platformInfo
	bySlug      map[string]*platformInfo
	cores       map[string]string
	systems     map[string][]batoceraEntry
}

func loadTables() *tables {
	t := &tables{
		bySlug:  map[string]*platformInfo{},
		cores:   map[string]string{},
		systems: map[string][]batoceraEntry{},
	}

	if bytes, err := dataFS.ReadFile("data/platforms.json"); err == nil {
		var doc platformsDoc
		if json.Unmarshal(bytes, &doc) == nil {
			t.coreVersion = doc.CoreVersion
			t.platforms = doc.Platforms
			for i := range t.platforms {
				p := &t.platforms[i]
				t.bySlug[strings.ToLower(p.Slug)] = p
			}
		}
	}

	if bytes, err := dataFS.ReadFile("data/cores.json"); err == nil {
		var doc coresDoc
		if json.Unmarshal(bytes, &doc) == nil {
			for _, entry := range doc.Cores {
				t.cores[strings.ToLower(entry.Slug)] = entry.Core
			}
		}
	}

	if bytes, err := dataFS.ReadFile("data/batocera-systems.json"); err == nil {
		var doc batoceraDoc
		if json.Unmarshal(bytes, &doc) == nil && doc.Systems != nil {
			t.systems = doc.Systems
		}
	}

	return t
}

func (t *tables) all() []platformInfo {
	return t.platforms
}

// find looks up a platform by slug, ignoring case, matching platforms.find().
func (t *tables) find(slug string) *platformInfo {
	if slug == "" {
		return nil
	}
	return t.bySlug[strings.ToLower(slug)]
}

// acceptsExtension tells whether the platform's known dump formats include ext.
func acceptsExtension(p platformInfo, ext string) bool {
	if ext == "" {
		return false
	}
	normalized := strings.ToLower(ext)
	if !strings.HasPrefix(normalized, ".") {
		normalized = "." + normalized
	}
	for _, candidate := range p.Extensions {
		if strings.ToLower(candidate) == normalized {
			return true
		}
	}
	return false
}

// coreFileName returns the RetroArch core file name for a platform slug, or
// "" when the core map has no entry for it.
func (t *tables) coreFileName(slug string) string {
	if slug == "" {
		return ""
	}
	core, ok := t.cores[strings.ToLower(slug)]
	if !ok || core == "" {
		return ""
	}
	return core + coreFileSuffix
}

// systemEntries returns Batocera's emulator rows for a platform slug.
func (t *tables) systemEntries(slug string) []batoceraEntry {
	return t.systems[slug]
}
