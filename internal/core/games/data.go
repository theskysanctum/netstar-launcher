// Package games serves the Games tab's hand-added games: the games.json store,
// its cleaning rules, the PC/web game add/edit/remove flows and the platform
// table used by the add and edit dialogs.
package games

import (
	_ "embed"
	"encoding/json"
	"strings"
)

//go:embed data/platforms.json
var platformsJSON []byte

// Platform is one row of the shared platform table.
type Platform struct {
	Slug     string `json:"slug"`
	Name     string `json:"name"`
	Category string `json:"category"`
}

var platformTable = loadPlatforms()

func loadPlatforms() []Platform {
	var list []Platform
	if err := json.Unmarshal(platformsJSON, &list); err != nil {
		return []Platform{}
	}
	return list
}

// findPlatform looks a platform up by slug, ignoring case, as
// core.platforms.find() does. It returns nil when the slug is unknown.
func findPlatform(slug string) *Platform {
	want := strings.ToLower(slug)
	for i := range platformTable {
		if strings.ToLower(platformTable[i].Slug) == want {
			return &platformTable[i]
		}
	}
	return nil
}
