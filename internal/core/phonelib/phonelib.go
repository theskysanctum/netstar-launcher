// Package phonelib builds the NetStar Remote phone's shelves, tiles and
// launches from the same Go services the launcher page uses.
//
// It is the Go port of electron/phone-library.js: Applications, Extensions,
// Games, Hubs, Media and Shopping in the order the launcher draws them, with
// the same chips, groups, counts and launch rules. Nothing here keeps a list
// of its own; every answer is built from the sites, programs, extensions,
// gaming, games and emulation services.
package phonelib

import (
	"fmt"
	"net/url"
	"sort"
	"strings"
	"unicode"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/emulation"
	"github.com/theskysanctum/netstar-launcher/internal/core/extensions"
	"github.com/theskysanctum/netstar-launcher/internal/core/games"
	"github.com/theskysanctum/netstar-launcher/internal/core/gaming"
	"github.com/theskysanctum/netstar-launcher/internal/core/media"
	"github.com/theskysanctum/netstar-launcher/internal/core/programs"
	"github.com/theskysanctum/netstar-launcher/internal/core/settings"
	"github.com/theskysanctum/netstar-launcher/internal/core/sites"
)

// Library answers the phone's library.* calls.
type Library struct {
	d            *deps.Deps
	parentalOpen func() bool

	// ConsoleView reports whether the launcher is in the console view, which
	// turns the desktop-only shelves off. A nil callback reads the saved
	// menuStyle setting (consoleui).
	ConsoleView func() bool

	// The services the library reads. New fills them from d; tests may swap
	// them before calling the API.
	Sites      *sites.Service
	Programs   *programs.Service
	Extensions *extensions.Service
	Gaming     *gaming.Service
	Games      *games.Service
	Emulation  *emulation.Service
	Media      *media.Service

	// PlayMedia opens a film on the computer's own player. A nil callback makes
	// a film tile say the player is not available.
	PlayMedia func(path string) map[string]any
}

type chipDef struct {
	ID    string
	Label string
}

type shelfDef struct {
	ID          string
	Label       string
	DesktopOnly bool
	Chips       []chipDef
}

var hubChips = []chipDef{
	{"video", "Video"},
	{"music", "Music"},
	{"social", "Social"},
	{"cloud", "Cloud"},
	{"books", "Books"},
}

var appCategories = []chipDef{
	{"work", "Work"},
	{"communication", "Communication"},
	{"media", "Media"},
	{"creative", "Creative"},
	{"development", "Development"},
	{"ai", "AI"},
	{"learning", "Learning"},
	{"utilities", "Utilities"},
	{"internet", "Internet"},
	{"other", "Other"},
}

func appCategoryLabel() map[string]string {
	out := make(map[string]string, len(appCategories))
	for _, row := range appCategories {
		out[row.ID] = row.Label
	}
	return out
}

func appCategoryRank() map[string]int {
	out := make(map[string]int, len(appCategories))
	for index, row := range appCategories {
		out[row.ID] = index
	}
	return out
}

// New returns the phone library for the given platform dependencies.
// parentalOpen reports whether the Adult section is open in this session.
func New(d *deps.Deps, parentalOpen func() bool) *Library {
	if d == nil {
		d = &deps.Deps{}
	}
	l := &Library{d: d, parentalOpen: parentalOpen}
	l.Sites = sites.New(d)
	l.Programs = programs.New(d)
	l.Extensions = extensions.New(d)
	l.Gaming = gaming.New(d)
	l.Games = games.New(d)
	l.Emulation = emulation.New(d)
	l.Media = media.New(d)
	l.Games.ParentalOpen = l.open
	return l
}

func (l *Library) open() bool {
	return l.parentalOpen != nil && l.parentalOpen()
}

// API returns the handlers to pass to phone.Service.SetAPI.
func (l *Library) API() map[string]func(args ...any) any {
	return map[string]func(args ...any) any{
		"library.shelves": func(args ...any) any {
			return l.Shelves()
		},
		"library.tiles": func(args ...any) any {
			return l.Tiles(argString(args, 0), argString(args, 1), argString(args, 2), argString(args, 3))
		},
		"library.launch": func(args ...any) any {
			return l.launchArgs(args)
		},
	}
}

func (l *Library) launchArgs(args []any) map[string]any {
	shelf := argString(args, 0)
	chipOrID := argString(args, 1)
	// The phone sends library.launch(shelf, chip, tile.id). Older builds send
	// only the tile; then every sort of the shelf is searched.
	if len(args) > 2 {
		if maybe, ok := args[2].(string); ok {
			return l.Launch(shelf, chipOrID, maybe)
		}
	}
	return l.Launch(shelf, chipOrID)
}

func argString(args []any, index int) string {
	if index >= len(args) {
		return ""
	}
	return str(args[index])
}

// consoleView reads the launcher's saved view style, as phone-library.js did.
func (l *Library) consoleView() bool {
	if l.ConsoleView != nil {
		return l.ConsoleView()
	}
	if l.d == nil || l.d.ProfileDir == "" {
		return false
	}
	saved := settings.New(l.d.ProfileDir).Load()
	style, _ := saved["menuStyle"].(string)
	return style == "consoleui"
}

// shopChips are the kinds of shop that ship with the launcher, in catalog
// order, with a capitalised label.
func (l *Library) shopChips() []chipDef {
	result := l.Sites.GetSites(false)
	defaults := asMaps(result["defaults"])
	seen := map[string]bool{}
	out := make([]chipDef, 0)
	for _, site := range defaults {
		if str(site["kind"]) != "shopping" {
			continue
		}
		typ := text(site, []string{"type"}, "other")
		if seen[typ] {
			continue
		}
		seen[typ] = true
		out = append(out, chipDef{ID: typ, Label: capitalise(typ)})
	}
	return out
}

func (l *Library) shelvesDefs() []shelfDef {
	return []shelfDef{
		{
			ID:          "apps",
			Label:       "Applications",
			DesktopOnly: true,
			Chips:       []chipDef{{"native", "Native"}, {"web", "Web"}},
		},
		{ID: "extensions", Label: "Extensions"},
		{
			ID:    "games",
			Label: "Games",
			Chips: []chipDef{{"stores", "Stores"}, {"titles", "Titles"}},
		},
		{ID: "hubs", Label: "Hubs", Chips: hubChips},
		{ID: "media", Label: "Media"},
		{
			ID:          "shopping",
			Label:       "Shopping",
			DesktopOnly: true,
			Chips:       l.shopChips(),
		},
	}
}

func (l *Library) findShelf(id string) (shelfDef, bool) {
	for _, shelf := range l.shelvesDefs() {
		if shelf.ID == id {
			return shelf, true
		}
	}
	return shelfDef{}, false
}

// Shelves returns the six top levels with their counts, chips and whether the
// console view leaves them to the desktop view.
func (l *Library) Shelves() []map[string]any {
	console := l.consoleView()
	defs := l.shelvesDefs()
	out := make([]map[string]any, 0, len(defs))
	for _, shelf := range defs {
		seen := map[string]bool{}
		sorts := []string{""}
		if len(shelf.Chips) > 0 {
			sorts = make([]string, 0, len(shelf.Chips))
			for _, chip := range shelf.Chips {
				sorts = append(sorts, chip.ID)
			}
		}
		for _, sortID := range sorts {
			for _, tile := range l.safeShelfTiles(shelf.ID, sortID) {
				seen[str(tile["id"])] = true
			}
		}
		chips := make([]map[string]any, 0, len(shelf.Chips))
		for _, chip := range shelf.Chips {
			chips = append(chips, map[string]any{"id": chip.ID, "label": chip.Label})
		}
		out = append(out, map[string]any{
			"id":          shelf.ID,
			"label":       shelf.Label,
			"count":       len(seen),
			"chips":       chips,
			"desktopOnly": shelf.DesktopOnly && console,
		})
	}
	return out
}

func (l *Library) safeShelfTiles(shelfID, chip string) []map[string]any {
	shelf, ok := l.findShelf(shelfID)
	if !ok {
		return []map[string]any{}
	}
	return l.safeShelfTilesFor(shelf, chip)
}

// safeShelfTilesFor runs one shelf read and turns a panic into an empty list,
// so one failing service never breaks the rest of the phone's answer.
func (l *Library) safeShelfTilesFor(entry shelfDef, chip string) (tiles []map[string]any) {
	defer func() {
		if recover() != nil {
			tiles = []map[string]any{}
		}
	}()
	tiles = l.shelfTilesFor(entry, chip)
	if tiles == nil {
		tiles = []map[string]any{}
	}
	return tiles
}

// shelfTilesFor returns every tile of one shelf and sort. An empty or unknown
// chip reads the shelf's first chip.
func (l *Library) shelfTilesFor(entry shelfDef, chip string) []map[string]any {
	wanted := ""
	if len(entry.Chips) > 0 {
		found := false
		for _, row := range entry.Chips {
			if row.ID == chip {
				wanted = chip
				found = true
				break
			}
		}
		if !found {
			wanted = entry.Chips[0].ID
		}
	}
	switch entry.ID {
	case "apps":
		if wanted == "web" {
			return l.webAppTiles()
		}
		return l.programTiles()
	case "extensions":
		return l.extensionTiles()
	case "games":
		if wanted == "titles" {
			return l.titleTiles()
		}
		return l.storeTiles()
	case "hubs":
		return l.hubTiles(wanted)
	case "media":
		return l.mediaTiles()
	case "shopping":
		return l.shopTiles()
	}
	return []map[string]any{}
}

// --- shelf readers ---------------------------------------------------------

func (l *Library) siteGroups() (all, webApps []map[string]any, sorts map[string]any) {
	result := l.Sites.GetSites(l.open())
	return asMaps(result["sites"]), asMaps(result["webApps"]), asMap(result["sorts"])
}

// programTiles are the Applications shelf's Native chip.
func (l *Library) programTiles() []map[string]any {
	result := l.Programs.List(false)
	rows := asMaps(result["programs"])
	labels := appCategoryLabel()
	rank := appCategoryRank()
	tiles := make([]map[string]any, 0, len(rows))
	for _, row := range rows {
		if row == nil {
			continue
		}
		id := text(row, []string{"id", "path"}, "")
		if id == "" {
			continue
		}
		category := str(row["category"])
		label, known := labels[category]
		if !known {
			category = "other"
			label = labels[category]
		}
		tiles = append(tiles, map[string]any{
			"id":         id,
			"name":       text(row, []string{"name", "title", "label"}, "Untitled"),
			"detail":     "Program",
			"kind":       "program",
			"group":      category,
			"groupLabel": label,
		})
	}
	sortByGroup(tiles, rank)
	return tiles
}

// webAppTiles are the Applications shelf's Web chip: the shipped web apps and
// the applications added by hand, filed by category.
func (l *Library) webAppTiles() []map[string]any {
	_, webApps, _ := l.siteGroups()
	labels := appCategoryLabel()
	rank := appCategoryRank()
	tiles := make([]map[string]any, 0, len(webApps))
	for _, site := range webApps {
		if site == nil {
			continue
		}
		category := str(site["category"])
		label, known := labels[category]
		if !known {
			category = "other"
			label = labels[category]
		}
		tiles = append(tiles, siteTile(site, "site", category, label))
	}
	sortByGroup(tiles, rank)
	return tiles
}

func (l *Library) extensionTiles() []map[string]any {
	rows := l.Extensions.List()
	tiles := make([]map[string]any, 0, len(rows))
	for _, row := range rows {
		if row == nil {
			continue
		}
		detail := "Tool"
		if str(row["kind"]) == "app" {
			detail = "App"
		}
		tiles = append(tiles, map[string]any{
			"id":     str(row["id"]),
			"name":   text(row, []string{"name", "title"}, "Untitled"),
			"detail": detail,
			"kind":   "extension",
		})
	}
	return tiles
}

// storeTiles are the Games shelf's Stores chip: the launchers and web games of
// the gaming service, plus the games added on this computer.
func (l *Library) storeTiles() []map[string]any {
	tiles := make([]map[string]any, 0)
	snapshot := l.Gaming.List(l.open())
	for _, row := range asMaps(snapshot["games"]) {
		if row == nil {
			continue
		}
		tiles = append(tiles, map[string]any{
			"id":     str(row["id"]),
			"name":   text(row, []string{"name", "title", "label"}, "Untitled"),
			"detail": text(row, []string{"category", "kind"}, "Game"),
			"kind":   "game",
		})
	}
	for _, row := range asMaps(snapshot["webGames"]) {
		if row == nil {
			continue
		}
		tiles = append(tiles, map[string]any{
			"id":     str(row["id"]),
			"name":   text(row, []string{"name", "title", "label"}, "Untitled"),
			"detail": text(row, []string{"category", "kind"}, "Game"),
			"kind":   "game",
		})
	}
	store := l.Games.List()
	for _, row := range asMaps(store["entries"]) {
		if row == nil {
			continue
		}
		tiles = append(tiles, map[string]any{
			"id":     text(row, []string{"id"}, ""),
			"name":   text(row, []string{"name", "title", "label"}, "Untitled"),
			"detail": text(row, []string{"platform", "category"}, "Game"),
			"kind":   "added-game",
		})
	}
	return tiles
}

// shopTiles are the Shopping shelf's shops, filed by the kind of shop. The
// rows come from the same shipped catalog the launcher's sites list holds.
func (l *Library) shopTiles() []map[string]any {
	result := l.Sites.GetSites(l.open())
	defaults := asMaps(result["defaults"])
	chips := l.shopChips()
	labels := make(map[string]string, len(chips))
	rank := make(map[string]int, len(chips))
	for index, chip := range chips {
		labels[chip.ID] = chip.Label
		rank[chip.ID] = index
	}
	tiles := make([]map[string]any, 0)
	for _, site := range defaults {
		if site == nil || str(site["kind"]) != "shopping" {
			continue
		}
		typ := text(site, []string{"type"}, "other")
		label, known := labels[typ]
		if !known {
			label = typ
		}
		detail := siteHost(str(site["url"]))
		if detail == "" {
			detail = "Shop"
		}
		tiles = append(tiles, map[string]any{
			"id":         str(site["id"]),
			"name":       text(site, []string{"name", "title", "label"}, "Untitled"),
			"detail":     detail,
			"kind":       "shop",
			"group":      typ,
			"groupLabel": label,
		})
	}
	sortByGroup(tiles, rank)
	return tiles
}

// mediaTiles are the Media Center's films, built from the same media service
// the launcher's Media tab reads.
func (l *Library) mediaTiles() []map[string]any {
	if l.Media == nil {
		return []map[string]any{}
	}
	lib := l.Media.Read()
	tiles := make([]map[string]any, 0, len(lib.Items))
	for _, item := range lib.Items {
		detail := item.Folder
		if strings.TrimSpace(detail) == "" {
			detail = "Film"
		}
		tiles = append(tiles, map[string]any{
			"id":     item.Path,
			"name":   item.Title,
			"detail": detail,
			"kind":   "film",
		})
	}
	return tiles
}

// titleTiles are the Games shelf's Titles chip: the PC games added here, the
// web games, then the emulated platforms A to Z.
func (l *Library) titleTiles() []map[string]any {
	type group struct {
		id    string
		label string
		tiles []map[string]any
	}
	groups := make([]*group, 0)
	groupOf := func(id, label string) *group {
		for _, row := range groups {
			if row.id == id {
				return row
			}
		}
		fresh := &group{id: id, label: label}
		groups = append(groups, fresh)
		return fresh
	}

	// The PC games added on this computer, grouped under This PC.
	store := l.Games.List()
	for _, row := range asMaps(store["entries"]) {
		if row == nil || str(row["kind"]) == "web" {
			continue
		}
		g := groupOf("pc", "This PC")
		g.tiles = append(g.tiles, map[string]any{
			"id":     text(row, []string{"id"}, ""),
			"name":   text(row, []string{"name", "title", "label"}, "Untitled"),
			"detail": text(row, []string{"platform"}, ""),
			"kind":   "added-game",
		})
	}

	// The web games that are not adult, grouped under Web Games.
	snapshot := l.Gaming.List(l.open())
	for _, row := range asMaps(snapshot["webGames"]) {
		if row == nil || truthy(row["adult"]) {
			continue
		}
		g := groupOf("web", "Web Games")
		g.tiles = append(g.tiles, map[string]any{
			"id":     str(row["id"]),
			"name":   text(row, []string{"name", "title", "label"}, "Untitled"),
			"detail": "",
			"kind":   "game",
		})
	}

	// The emulated platforms, sorted by name; each platform is its own group.
	scan := l.Emulation.Scan()
	platforms := asMaps(scan["platforms"])
	sort.SliceStable(platforms, func(i, j int) bool {
		return compareBase(str(platforms[i]["name"]), str(platforms[j]["name"])) < 0
	})
	for _, platform := range platforms {
		if platform == nil {
			continue
		}
		slug := str(platform["slug"])
		label := text(platform, []string{"name", "title"}, firstNonEmpty(slug, "Games"))
		for _, game := range asMaps(platform["games"]) {
			if game == nil {
				continue
			}
			file := text(game, []string{"path", "file", "rom"}, "")
			name := text(game, []string{"name", "title", "label"}, "Untitled")
			id := slug + ":" + firstNonEmpty(file, name)
			g := groupOf(firstNonEmpty(slug, label), label)
			g.tiles = append(g.tiles, map[string]any{
				"id":     id,
				"name":   name,
				"detail": label,
				"kind":   "emulation",
			})
		}
	}

	tiles := make([]map[string]any, 0)
	for _, g := range groups {
		sort.SliceStable(g.tiles, func(i, j int) bool {
			return compareNames(str(g.tiles[i]["name"]), str(g.tiles[j]["name"])) < 0
		})
		for _, tile := range g.tiles {
			tile["group"] = g.id
			tile["groupLabel"] = g.label
			tiles = append(tiles, tile)
		}
	}
	return tiles
}

// hubTiles are the Hubs shelf's sites of one kind, filed by their section.
func (l *Library) hubTiles(chip string) []map[string]any {
	all, webApps, sorts := l.siteGroups()
	webAppIDs := make(map[string]bool, len(webApps))
	for _, app := range webApps {
		if app != nil {
			webAppIDs[str(app["id"])] = true
		}
	}
	sections := asMaps(sorts[chip])
	labels := make(map[string]string, len(sections))
	rank := make(map[string]int, len(sections))
	for index, row := range sections {
		typ := str(row["type"])
		if _, exists := labels[typ]; !exists {
			labels[typ] = str(row["label"])
			rank[typ] = index
		}
	}
	wanted := str(chip)
	tiles := make([]map[string]any, 0)
	for _, site := range all {
		if site == nil || str(site["kind"]) != wanted || webAppIDs[str(site["id"])] {
			continue
		}
		typ := text(site, []string{"type"}, "services")
		label, known := labels[typ]
		if !known || label == "" {
			label = "Services"
		}
		tiles = append(tiles, siteTile(site, "site", typ, label))
	}
	sortByGroup(tiles, rank)
	return tiles
}

func siteTile(site map[string]any, kind, group, groupLabel string) map[string]any {
	detail := siteHost(str(site["url"]))
	if detail == "" {
		detail = text(site, []string{"section", "category"}, "")
	}
	id := ""
	if value, ok := site["id"]; ok && value != nil {
		id = str(value)
	} else if value, ok := site["key"]; ok && value != nil {
		id = str(value)
	}
	return map[string]any{
		"id":         id,
		"name":       text(site, []string{"name", "title", "label"}, "Untitled"),
		"detail":     detail,
		"kind":       kind,
		"group":      group,
		"groupLabel": groupLabel,
	}
}

// --- the phone's tiles call -------------------------------------------------

// Tiles returns one shelf and chip narrowed to one group or one search. The
// answer carries the groups the shelf holds, the tiles in view, and the group
// that was answered with.
func (l *Library) Tiles(shelf, chip, group, query string) map[string]any {
	entry, ok := l.findShelf(shelf)
	if !ok {
		return map[string]any{"groups": []map[string]any{}, "tiles": []map[string]any{}, "group": ""}
	}
	chosen := ""
	if len(entry.Chips) > 0 {
		found := false
		for _, row := range entry.Chips {
			if row.ID == chip {
				chosen = chip
				found = true
				break
			}
		}
		if !found {
			chosen = entry.Chips[0].ID
		}
	}
	list := l.safeShelfTilesFor(entry, chosen)
	groups := groupsOf(list)

	asked := ""
	for _, row := range groups {
		if str(row["id"]) == group {
			asked = group
			break
		}
	}
	chosenGroup := asked
	if chosenGroup == "" {
		for _, row := range groups {
			if str(row["id"]) == chosen {
				chosenGroup = chosen
				break
			}
		}
	}
	if chosenGroup == "" && len(groups) > 0 {
		chosenGroup = str(groups[0]["id"])
	}

	needle := strings.ToLower(strings.TrimSpace(query))
	rows := make([]map[string]any, 0)
	if needle != "" {
		for _, tile := range list {
			if strings.Contains(strings.ToLower(str(tile["name"])), needle) {
				rows = append(rows, tile)
			}
		}
		sort.SliceStable(rows, func(i, j int) bool {
			return compareNames(str(rows[i]["name"]), str(rows[j]["name"])) < 0
		})
	} else {
		for _, tile := range list {
			tileGroup := str(tile["group"])
			if chosenGroup == "" || tileGroup == "" || tileGroup == chosenGroup {
				rows = append(rows, tile)
			}
		}
	}
	return map[string]any{"groups": groups, "tiles": rows, "group": chosenGroup}
}

func groupsOf(list []map[string]any) []map[string]any {
	order := make([]string, 0)
	counts := make(map[string]int)
	labels := make(map[string]string)
	for _, tile := range list {
		id := str(tile["group"])
		if id == "" {
			continue
		}
		if _, seen := counts[id]; !seen {
			order = append(order, id)
			label := str(tile["groupLabel"])
			if label == "" {
				label = id
			}
			labels[id] = label
		}
		counts[id]++
	}
	groups := make([]map[string]any, 0, len(order))
	for _, id := range order {
		groups = append(groups, map[string]any{"id": id, "label": labels[id], "count": counts[id]})
	}
	return groups
}

// Launch starts the tile a phone tapped, by the same rules phone-library.js
// used. With maybeID the chip names the sort the tap came from.
func (l *Library) Launch(shelf, chipOrID string, maybeID ...string) map[string]any {
	entry, ok := l.findShelf(shelf)
	if !ok {
		return map[string]any{"ok": false, "error": "That shelf is not offered."}
	}
	if entry.DesktopOnly && l.consoleView() {
		return map[string]any{
			"ok":    false,
			"error": fmt.Sprintf("The computer is in the console view, which leaves %s to the desktop view. Open the desktop view on the computer first.", entry.Label),
		}
	}
	fromSort := len(maybeID) > 0
	id := chipOrID
	if fromSort {
		id = maybeID[0]
	}
	sorts := []string{""}
	if len(entry.Chips) > 0 {
		sorts = make([]string, 0, len(entry.Chips))
		for _, row := range entry.Chips {
			sorts = append(sorts, row.ID)
		}
	}
	tapped := ""
	if fromSort {
		for _, row := range entry.Chips {
			if row.ID == chipOrID {
				tapped = chipOrID
				break
			}
		}
	}
	order := sorts
	if tapped != "" {
		order = make([]string, 0, len(sorts))
		order = append(order, tapped)
		for _, sortID := range sorts {
			if sortID != tapped {
				order = append(order, sortID)
			}
		}
	}
	var tile map[string]any
	for _, sortID := range order {
		for _, row := range l.safeShelfTilesFor(entry, sortID) {
			if str(row["id"]) == id {
				tile = row
				break
			}
		}
		if tile != nil {
			break
		}
	}
	if tile == nil {
		return map[string]any{"ok": false, "error": "That tile is no longer on the computer."}
	}

	kind := str(tile["kind"])
	tileID := str(tile["id"])
	switch kind {
	case "program":
		return orOK(l.Programs.Launch(tileID))
	case "extension":
		return orOK(l.Extensions.Launch(tileID))
	case "game":
		return orOK(l.Gaming.Launch(tileID))
	case "added-game":
		return orOK(l.Games.Launch(tileID))
	case "film":
		if l.PlayMedia == nil {
			return map[string]any{"ok": false, "error": "The film player is not available."}
		}
		return orOK(l.PlayMedia(tileID))
	case "emulation":
		slug, romPath := "", ""
		if split := strings.Index(tileID, ":"); split > 0 {
			slug = tileID[:split]
			romPath = tileID[split+1:]
		}
		return orOK(l.Emulation.Launch(slug, romPath))
	default:
		// A site, a web application or a shop opens in the site window.
		return orOK(l.Sites.LaunchSite(tileID))
	}
}

func orOK(result map[string]any) map[string]any {
	if result == nil {
		return map[string]any{"ok": true}
	}
	return result
}

// --- small helpers ---------------------------------------------------------

func asMaps(value any) []map[string]any {
	switch rows := value.(type) {
	case []map[string]any:
		return rows
	case []any:
		out := make([]map[string]any, 0, len(rows))
		for _, row := range rows {
			if item, ok := row.(map[string]any); ok {
				out = append(out, item)
			}
		}
		return out
	}
	return nil
}

func asMap(value any) map[string]any {
	if m, ok := value.(map[string]any); ok {
		return m
	}
	return nil
}

func str(value any) string {
	switch v := value.(type) {
	case nil:
		return ""
	case string:
		return v
	default:
		return fmt.Sprint(v)
	}
}

func truthy(value any) bool {
	switch v := value.(type) {
	case bool:
		return v
	case string:
		return v != ""
	case float64:
		return v != 0
	case int:
		return v != 0
	case nil:
		return false
	default:
		return true
	}
}

// text returns the first named field that holds a non-blank string.
func text(row map[string]any, fields []string, fallback string) string {
	for _, field := range fields {
		if value, ok := row[field]; ok {
			if item, ok := value.(string); ok && strings.TrimSpace(item) != "" {
				return strings.TrimSpace(item)
			}
		}
	}
	return fallback
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func capitalise(value string) string {
	if value == "" {
		return value
	}
	runes := []rune(value)
	runes[0] = unicode.ToUpper(runes[0])
	return string(runes)
}

func siteHost(raw string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Hostname() == "" {
		return ""
	}
	return strings.TrimPrefix(strings.ToLower(parsed.Hostname()), "www.")
}

// sortByGroup orders tiles by the group ranking, then by name inside a group.
// A group missing from rank reads after every ranked group.
func sortByGroup(tiles []map[string]any, rank map[string]int) {
	place := func(tile map[string]any) int {
		if index, ok := rank[str(tile["group"])]; ok {
			return index
		}
		return len(rank)
	}
	sort.SliceStable(tiles, func(i, j int) bool {
		left, right := place(tiles[i]), place(tiles[j])
		if left != right {
			return left < right
		}
		return compareNames(str(tiles[i]["name"]), str(tiles[j]["name"])) < 0
	})
}

// compareNames compares A to Z, ignoring case, with digit runs compared as
// numbers so 2 reads before 10.
func compareNames(a, b string) int {
	left, right := []rune(a), []rune(b)
	i, j := 0, 0
	for i < len(left) && j < len(right) {
		if unicode.IsDigit(left[i]) && unicode.IsDigit(right[j]) {
			si, sj := i, j
			for i < len(left) && unicode.IsDigit(left[i]) {
				i++
			}
			for j < len(right) && unicode.IsDigit(right[j]) {
				j++
			}
			na := strings.TrimLeft(string(left[si:i]), "0")
			nb := strings.TrimLeft(string(right[sj:j]), "0")
			if na == "" {
				na = "0"
			}
			if nb == "" {
				nb = "0"
			}
			if len(na) != len(nb) {
				if len(na) < len(nb) {
					return -1
				}
				return 1
			}
			if na != nb {
				if na < nb {
					return -1
				}
				return 1
			}
			continue
		}
		la, lb := unicode.ToLower(left[i]), unicode.ToLower(right[j])
		if la != lb {
			if la < lb {
				return -1
			}
			return 1
		}
		i++
		j++
	}
	if i < len(left) {
		return 1
	}
	if j < len(right) {
		return -1
	}
	return 0
}

// compareBase compares two names A to Z ignoring case, without number handling.
func compareBase(a, b string) int {
	la, lb := strings.ToLower(a), strings.ToLower(b)
	if la < lb {
		return -1
	}
	if la > lb {
		return 1
	}
	return 0
}
