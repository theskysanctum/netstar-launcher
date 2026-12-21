// Package gaming serves the Gaming tab's launchers and shipped web games.
//
// The catalog mirrors electron/gaming.js: every launcher storefront is listed
// whether or not it is installed, a live one uses the executable found at its
// usual install place, in programs.json or through a Start Menu shortcut, and
// an adult store or web game is left out unless the Adult section is open.
package gaming

import (
	_ "embed"
	"encoding/json"
)

//go:embed data/stores.json
var storesJSON []byte

//go:embed data/webgames.json
var webGamesJSON []byte

// storeEntry is one launcher or shop from the catalog.
type storeEntry struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Names    []string `json:"names"`
	URL      string   `json:"url"`
	Category string   `json:"category"`
	Adult    bool     `json:"adult"`
	Icon     string   `json:"icon"`
	Paths    []string `json:"paths"`
}

// webGameEntry is one shipped browser game or adult site tile.
type webGameEntry struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	URL      string `json:"url"`
	Category string `json:"category"`
	Adult    bool   `json:"adult"`
}

var (
	catalogStores   = loadStores()
	catalogWebGames = loadWebGames()
)

func loadStores() []storeEntry {
	var list []storeEntry
	if err := json.Unmarshal(storesJSON, &list); err != nil {
		return []storeEntry{}
	}
	return list
}

func loadWebGames() []webGameEntry {
	var list []webGameEntry
	if err := json.Unmarshal(webGamesJSON, &list); err != nil {
		return []webGameEntry{}
	}
	return list
}
