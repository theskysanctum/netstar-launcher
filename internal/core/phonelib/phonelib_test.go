package phonelib

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

type launchLog struct {
	urls  []string
	files []string
}

type fixture struct {
	t        *testing.T
	lib      *Library
	d        *deps.Deps
	log      *launchLog
	temp     string
	profile  string
	appData  string
	romsRoot string
	exePath  string
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	temp := t.TempDir()
	profile := filepath.Join(temp, "netstar-shell")
	appData := temp
	for _, dir := range []string{profile, appData} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", dir, err)
		}
	}
	romsRoot := filepath.Join(temp, "ROMs")
	emulatorsRoot := filepath.Join(temp, "Emulators")
	for _, dir := range []string{filepath.Join(romsRoot, "snes"), emulatorsRoot} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", dir, err)
		}
	}
	writeFile(t, filepath.Join(romsRoot, "snes", "Super Mario.sfc"), "rom")
	// The shared gaming.json points the emulation scan at the temp ROM root.
	writeJSON(t, filepath.Join(profile, "gaming.json"), map[string]any{
		"romsRoot":      romsRoot,
		"emulatorsRoot": emulatorsRoot,
		"pools":         []string{},
	})

	// One Python extension and one app extension in the user's Extensions folder.
	extRoot := filepath.Join(appData, "NetStar Shell", "Extensions")
	writeJSON(t, filepath.Join(extRoot, "hello", "extension.json"), map[string]any{
		"name": "Hello", "description": "Says hello", "version": "1.0.0", "kind": "python", "entry": "main.py",
	})
	writeFile(t, filepath.Join(extRoot, "hello", "main.py"), "print('hello')\n")
	writeJSON(t, filepath.Join(extRoot, "widget", "extension.json"), map[string]any{
		"name": "Widget", "kind": "app",
	})
	writeFile(t, filepath.Join(extRoot, "widget", "package.json"), "{}\n")

	// One user-added program in the profile's programs.json.
	exePath := filepath.Join(temp, "TestTool.exe")
	writeFile(t, exePath, "exe")
	writeJSON(t, filepath.Join(profile, "programs.json"), map[string]any{
		"programs": []map[string]any{
			{"id": "p1", "name": "Test Tool", "target": exePath, "category": "utilities", "icon": ""},
		},
	})

	log := &launchLog{}
	d := &deps.Deps{
		ProfileDir: profile,
		AppDataDir: appData,
		LaunchURL: func(raw string) error {
			log.urls = append(log.urls, raw)
			return nil
		},
		LaunchFile: func(path string, args []string) error {
			log.files = append(log.files, path)
			return nil
		},
	}
	return &fixture{
		t:        t,
		lib:      New(d, nil),
		d:        d,
		log:      log,
		temp:     temp,
		profile:  profile,
		appData:  appData,
		romsRoot: romsRoot,
		exePath:  exePath,
	}
}

func writeFile(t *testing.T, path, data string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, []byte(data), 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func writeJSON(t *testing.T, path string, value any) {
	t.Helper()
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("marshal %s: %v", path, err)
	}
	writeFile(t, path, string(data))
}

func findShelfRow(t *testing.T, shelves []map[string]any, id string) map[string]any {
	t.Helper()
	for _, row := range shelves {
		if str(row["id"]) == id {
			return row
		}
	}
	t.Fatalf("shelf %q not found in %v", id, shelves)
	return nil
}

func findTile(t *testing.T, rows []map[string]any, id string) map[string]any {
	t.Helper()
	for _, row := range rows {
		if str(row["id"]) == id {
			return row
		}
	}
	t.Fatalf("tile %q not found", id)
	return nil
}

func TestShelvesOrderChipsCountsAndAPI(t *testing.T) {
	f := newFixture(t)
	f.lib.Games.AddWeb(map[string]any{"url": "https://example.com/mygame", "name": "My Web Game", "category": "other"})
	shelves := f.lib.Shelves()
	wantIDs := []string{"apps", "extensions", "games", "hubs", "media", "shopping"}
	if len(shelves) != len(wantIDs) {
		t.Fatalf("shelves = %d, want %d", len(shelves), len(wantIDs))
	}
	for i, id := range wantIDs {
		if str(shelves[i]["id"]) != id {
			t.Fatalf("shelf %d id = %v, want %s", i, shelves[i]["id"], id)
		}
	}
	apps := findShelfRow(t, shelves, "apps")
	if str(apps["label"]) != "Applications" {
		t.Fatalf("apps label = %v", apps["label"])
	}
	appsChips := asMaps(apps["chips"])
	if len(appsChips) != 2 || str(appsChips[0]["id"]) != "native" || str(appsChips[1]["id"]) != "web" {
		t.Fatalf("apps chips = %v", appsChips)
	}
	games := findShelfRow(t, shelves, "games")
	gamesChips := asMaps(games["chips"])
	if len(gamesChips) != 2 || str(gamesChips[0]["id"]) != "stores" || str(gamesChips[1]["id"]) != "titles" {
		t.Fatalf("games chips = %v", gamesChips)
	}
	hubs := findShelfRow(t, shelves, "hubs")
	hubChipsOut := asMaps(hubs["chips"])
	if len(hubChipsOut) != 5 || str(hubChipsOut[0]["id"]) != "video" || str(hubChipsOut[4]["id"]) != "books" {
		t.Fatalf("hubs chips = %v", hubChipsOut)
	}
	shopping := findShelfRow(t, shelves, "shopping")
	shopChipsOut := asMaps(shopping["chips"])
	if len(shopChipsOut) == 0 || str(shopChipsOut[0]["id"]) == "" || str(shopChipsOut[0]["label"]) == "" {
		t.Fatalf("shopping chips = %v", shopChipsOut)
	}
	// The fixed fixture gives every shelf but Media at least one tile; Media has no folder yet.
	for _, row := range shelves {
		id := str(row["id"])
		count := row["count"].(int)
		if id == "media" {
			if count != 0 {
				t.Fatalf("media count = %d, want 0", count)
			}
		} else if count == 0 {
			t.Fatalf("shelf %s count = 0, want tiles", id)
		}
	}
	// Extensions holds the two fixture tiles.
	if count := findShelfRow(t, shelves, "extensions")["count"].(int); count < 2 {
		t.Fatalf("extensions count = %d, want at least 2", count)
	}
	// Apps is Native programs plus Web apps.
	webTiles := f.lib.Tiles("apps", "web", "", "")
	if len(asMaps(webTiles["tiles"])) == 0 {
		t.Fatal("apps web tiles are empty")
	}
	if appsCount := findShelfRow(t, shelves, "apps")["count"].(int); appsCount < len(asMaps(webTiles["tiles"]))+1 {
		t.Fatalf("apps count = %d, want more than web tiles %d", appsCount, len(asMaps(webTiles["tiles"])))
	}

	// Desktop view: no shelf is marked desktop-only.
	for _, row := range shelves {
		if row["desktopOnly"] != false {
			t.Fatalf("shelf %s desktopOnly = %v with desktop view", row["id"], row["desktopOnly"])
		}
	}
	f.lib.ConsoleView = func() bool { return true }
	consoleShelves := f.lib.Shelves()
	if findShelfRow(t, consoleShelves, "apps")["desktopOnly"] != true ||
		findShelfRow(t, consoleShelves, "shopping")["desktopOnly"] != true {
		t.Fatal("console view did not mark apps and shopping desktop-only")
	}
	if findShelfRow(t, consoleShelves, "games")["desktopOnly"] != false {
		t.Fatal("console view marked games desktop-only")
	}
	refused := f.lib.Launch("apps", "web", "builtin:gmail")
	if refused["ok"] != false || !strings.Contains(str(refused["error"]), "console view") {
		t.Fatalf("console view launch = %v", refused)
	}
	if len(f.log.urls) != 0 {
		t.Fatalf("console view launch opened %v", f.log.urls)
	}
	f.lib.ConsoleView = nil

	// The API map exposes the three call keys and takes JSON-decoded arguments.
	api := f.lib.API()
	for _, key := range []string{"library.shelves", "library.tiles", "library.launch"} {
		if api[key] == nil {
			t.Fatalf("API missing %s", key)
		}
	}
	fromAPI, ok := api["library.shelves"]().([]map[string]any)
	if !ok || len(fromAPI) != len(wantIDs) {
		t.Fatalf("API shelves = %#v", api["library.shelves"]())
	}
	tileAnswer, ok := api["library.tiles"]("apps", "web", "", "gmail").(map[string]any)
	if !ok || len(asMaps(tileAnswer["tiles"])) == 0 {
		t.Fatalf("API tiles = %#v", api["library.tiles"]("apps", "web", "", "gmail"))
	}
}

func TestHubsTilesGroupsSearchAndLaunch(t *testing.T) {
	f := newFixture(t)
	all := f.lib.Tiles("hubs", "video", "", "")
	groups := asMaps(all["groups"])
	if len(groups) == 0 {
		t.Fatal("hubs video groups are empty")
	}
	chosen := str(all["group"])
	if chosen == "" || chosen != str(groups[0]["id"]) {
		t.Fatalf("chosen group = %q, want first group %q", chosen, str(groups[0]["id"]))
	}
	rows := asMaps(all["tiles"])
	if len(rows) == 0 {
		t.Fatal("hubs video tiles are empty")
	}
	for _, tile := range rows {
		if str(tile["group"]) != chosen {
			t.Fatalf("tile %v group = %v, want %s", tile["id"], tile["group"], chosen)
		}
		if str(tile["kind"]) != "site" || str(tile["groupLabel"]) == "" || str(tile["detail"]) == "" {
			t.Fatalf("tile shape = %v", tile)
		}
	}
	// Another group is answered for its own tiles.
	if len(groups) > 1 {
		other := f.lib.Tiles("hubs", "video", str(groups[1]["id"]), "")
		if str(other["group"]) != str(groups[1]["id"]) {
			t.Fatalf("asked group = %v, want %v", other["group"], groups[1]["id"])
		}
		for _, tile := range asMaps(other["tiles"]) {
			if str(tile["group"]) != str(groups[1]["id"]) {
				t.Fatalf("asked group leaked tile %v", tile)
			}
		}
	}
	// A search spans every group and sorts by name.
	found := f.lib.Tiles("hubs", "video", "", "netflix")
	foundRows := asMaps(found["tiles"])
	if len(foundRows) == 0 {
		t.Fatal("search for netflix found nothing")
	}
	for _, tile := range foundRows {
		if !strings.Contains(strings.ToLower(str(tile["name"])), "netflix") {
			t.Fatalf("search returned %v", tile["name"])
		}
	}
	if empty := asMaps(f.lib.Tiles("hubs", "video", "", "zzzz-no-such-site")["tiles"]); len(empty) != 0 {
		t.Fatalf("bogus search returned %d tiles", len(empty))
	}
	// An unknown chip reads the first chip instead.
	fallback := f.lib.Tiles("hubs", "not-a-chip", "", "")
	if str(fallback["group"]) != chosen {
		t.Fatalf("unknown chip group = %v, want %s", fallback["group"], chosen)
	}
	// Unknown shelf answers empty lists.
	unknown := f.lib.Tiles("nope", "", "", "")
	if len(asMaps(unknown["groups"])) != 0 || len(asMaps(unknown["tiles"])) != 0 || str(unknown["group"]) != "" {
		t.Fatalf("unknown shelf = %v", unknown)
	}

	// Launching a site tile opens the same URL the sites service holds.
	first := rows[0]
	id := str(first["id"])
	var wantURL string
	defaults := asMaps(f.lib.Sites.GetSites(false)["defaults"])
	for _, site := range defaults {
		if str(site["id"]) == id {
			wantURL = str(site["url"])
			break
		}
	}
	if wantURL == "" {
		t.Fatalf("tile %s not a default site", id)
	}
	res := f.lib.Launch("hubs", "video", id)
	if res["ok"] != true {
		t.Fatalf("launch = %v", res)
	}
	if len(f.log.urls) != 1 || f.log.urls[0] != wantURL {
		t.Fatalf("launched %v, want %s", f.log.urls, wantURL)
	}
	// The old two-argument form searches every sort.
	old := f.lib.Launch("hubs", id)
	if old["ok"] != true || len(f.log.urls) != 2 || f.log.urls[1] != wantURL {
		t.Fatalf("old launch = %v, urls=%v", old, f.log.urls)
	}
	if missing := f.lib.Launch("hubs", "video", "no-such-tile"); missing["ok"] != false || !strings.Contains(str(missing["error"]), "no longer") {
		t.Fatalf("missing launch = %v", missing)
	}
	if bad := f.lib.Launch("nope", "x"); bad["ok"] != false || !strings.Contains(str(bad["error"]), "not offered") {
		t.Fatalf("bad shelf launch = %v", bad)
	}
}

func TestAppsWebAndProgramLaunch(t *testing.T) {
	f := newFixture(t)
	web := f.lib.Tiles("apps", "web", "communication", "")
	if str(web["group"]) != "communication" {
		t.Fatalf("communication group = %v", web["group"])
	}
	webTiles := asMaps(web["tiles"])
	gmail := findTile(t, webTiles, "builtin:gmail")
	if str(gmail["kind"]) != "site" || str(gmail["detail"]) != "mail.google.com" || str(gmail["group"]) != "communication" || str(gmail["groupLabel"]) != "Communication" {
		t.Fatalf("gmail tile = %v", gmail)
	}
	groups := asMaps(web["groups"])
	if len(groups) == 0 || str(groups[0]["id"]) != "work" {
		t.Fatalf("web app groups = %v", groups)
	}
	// The API launch with the chip works.
	api := f.lib.API()
	res, ok := api["library.launch"]("apps", "web", "builtin:gmail").(map[string]any)
	if !ok || res["ok"] != true {
		t.Fatalf("web app launch = %#v", res)
	}
	if len(f.log.urls) != 1 || f.log.urls[0] != "https://mail.google.com/" {
		t.Fatalf("opened %v", f.log.urls)
	}
	// The old two-argument phone call searches the other chips.
	res2, ok := api["library.launch"]("apps", "builtin:gmail").(map[string]any)
	if !ok || res2["ok"] != true || len(f.log.urls) != 2 {
		t.Fatalf("old web app launch = %#v urls=%v", res2, f.log.urls)
	}

	// The Native chip holds the user's program with its category and label.
	// A search spans every category, so the result does not depend on which
	// programs are installed on this PC.
	native := f.lib.Tiles("apps", "native", "", "test tool")
	program := findTile(t, asMaps(native["tiles"]), "p1")
	if str(program["kind"]) != "program" || str(program["detail"]) != "Program" || str(program["group"]) != "utilities" || str(program["groupLabel"]) != "Utilities" {
		t.Fatalf("program tile = %v", program)
	}
	launched := f.lib.Launch("apps", "native", "p1")
	if launched["ok"] != true {
		t.Fatalf("program launch = %v", launched)
	}
	if len(f.log.files) != 1 || f.log.files[0] != f.exePath {
		t.Fatalf("launched files %v, want %s", f.log.files, f.exePath)
	}
	// A search narrows by name.
	searched := asMaps(f.lib.Tiles("apps", "native", "", "no-such-program-zz")["tiles"])
	if len(searched) != 0 {
		t.Fatalf("bogus program search returned %v", searched)
	}
}

func TestShoppingTilesAndLaunch(t *testing.T) {
	f := newFixture(t)
	shelves := f.lib.Shelves()
	shopping := findShelfRow(t, shelves, "shopping")
	chips := asMaps(shopping["chips"])
	first := str(chips[0]["id"])
	if first == "" {
		t.Fatal("shopping has no first chip")
	}
	answer := f.lib.Tiles("shopping", first, "", "")
	rows := asMaps(answer["tiles"])
	if len(rows) == 0 {
		t.Fatalf("shopping chip %s has no tiles", first)
	}
	if str(answer["group"]) != first {
		t.Fatalf("shopping group = %v, want %s", answer["group"], first)
	}
	for _, tile := range rows {
		if str(tile["kind"]) != "shop" || str(tile["group"]) != first {
			t.Fatalf("shop tile = %v", tile)
		}
		if str(tile["detail"]) == "" || !strings.HasPrefix(str(tile["id"]), "builtin:") {
			t.Fatalf("shop tile shape = %v", tile)
		}
	}
	// A shop's group label is the chip label.
	if str(rows[0]["groupLabel"]) != str(chips[0]["label"]) {
		t.Fatalf("shop groupLabel = %v, want %v", rows[0]["groupLabel"], chips[0]["label"])
	}
	res := f.lib.Launch("shopping", first, str(rows[0]["id"]))
	if res["ok"] != true || len(f.log.urls) != 1 || !strings.HasPrefix(f.log.urls[0], "http") {
		t.Fatalf("shop launch = %v urls=%v", res, f.log.urls)
	}
}

func TestExtensionsList(t *testing.T) {
	f := newFixture(t)
	answer := f.lib.Tiles("extensions", "", "", "")
	rows := asMaps(answer["tiles"])
	if len(rows) != 2 {
		t.Fatalf("extension tiles = %d, want 2: %v", len(rows), rows)
	}
	hello := findTile(t, rows, "hello")
	if str(hello["name"]) != "Hello" || str(hello["kind"]) != "extension" || str(hello["detail"]) != "Tool" {
		t.Fatalf("hello tile = %v", hello)
	}
	widget := findTile(t, rows, "widget")
	if str(widget["name"]) != "Widget" || str(widget["detail"]) != "App" {
		t.Fatalf("widget tile = %v", widget)
	}
	if str(answer["group"]) != "" || len(asMaps(answer["groups"])) != 0 {
		t.Fatalf("extensions grouping = %v", answer)
	}
	// The same list comes through the API with the shelf and chip the phone sends.
	res := f.lib.API()["library.tiles"]("extensions", "", "", "")
	if got := len(asMaps(res.(map[string]any)["tiles"])); got != 2 {
		t.Fatalf("API extension tiles = %d", got)
	}
}

func TestGamesStoresAndWebGameLaunch(t *testing.T) {
	f := newFixture(t)
	added := f.lib.Games.AddWeb(map[string]any{"url": "https://example.com/mygame", "name": "My Web Game", "category": "other"})
	if added["ok"] != true {
		t.Fatalf("add web game = %v", added)
	}
	answer := f.lib.Tiles("games", "stores", "", "")
	rows := asMaps(answer["tiles"])
	steam := findTile(t, rows, "steam")
	if str(steam["name"]) != "Steam" || str(steam["kind"]) != "game" || str(steam["detail"]) == "" {
		t.Fatalf("steam tile = %v", steam)
	}
	var addedTile map[string]any
	for _, tile := range rows {
		if str(tile["kind"]) == "added-game" && str(tile["name"]) == "My Web Game" {
			addedTile = tile
		}
	}
	if addedTile == nil {
		t.Fatal("added game tile not in stores shelf")
	}
	// A plain web game launches in the site window.
	snapshot := f.lib.Gaming.List(false)
	var webID, webURL string
	for _, row := range asMaps(snapshot["webGames"]) {
		if row["adult"] == true {
			continue
		}
		webID = str(row["id"])
		webURL = str(row["url"])
		break
	}
	if webID == "" || webURL == "" {
		t.Fatal("no non-adult web game in the catalog")
	}
	findTile(t, rows, webID)
	res := f.lib.Launch("games", "stores", webID)
	if res["ok"] != true {
		t.Fatalf("web game launch = %v", res)
	}
	if len(f.log.urls) != 1 || f.log.urls[0] != webURL {
		t.Fatalf("opened %v, want %s", f.log.urls, webURL)
	}
}

func TestTitlesEmulationGroupsSearchAndLaunchError(t *testing.T) {
	f := newFixture(t)
	answer := f.lib.Tiles("games", "titles", "", "")
	groups := asMaps(answer["groups"])
	if len(groups) < 2 {
		t.Fatalf("titles groups = %v, want web and snes", groups)
	}
	ids := make([]string, 0, len(groups))
	for _, group := range groups {
		ids = append(ids, str(group["id"]))
	}
	if ids[0] != "web" {
		t.Fatalf("first title group = %v, want web (pc is empty)", ids)
	}
	foundSNES := false
	for _, id := range ids {
		if id == "snes" {
			foundSNES = true
		}
	}
	if !foundSNES {
		t.Fatalf("snes group missing from %v", ids)
	}
	if str(answer["group"]) != "web" {
		t.Fatalf("default titles group = %v, want web", answer["group"])
	}
	for _, tile := range asMaps(answer["tiles"]) {
		if str(tile["group"]) != "web" || str(tile["kind"]) != "game" {
			t.Fatalf("web title tile = %v", tile)
		}
	}

	snes := f.lib.Tiles("games", "titles", "snes", "")
	if str(snes["group"]) != "snes" {
		t.Fatalf("snes group = %v", snes["group"])
	}
	snesGroup := groupsOf(asMaps(snes["tiles"]))
	if len(snesGroup) != 1 || str(snesGroup[0]["id"]) != "snes" || str(snesGroup[0]["label"]) == "" {
		t.Fatalf("snes tiles groups = %v", snesGroup)
	}
	romPath := filepath.Join(f.romsRoot, "snes", "Super Mario.sfc")
	emuTile := findTile(t, asMaps(snes["tiles"]), "snes:"+romPath)
	if str(emuTile["kind"]) != "emulation" || !strings.Contains(strings.ToLower(str(emuTile["name"])), "super mario") {
		t.Fatalf("emulation tile = %v", emuTile)
	}
	if str(emuTile["detail"]) == "" || str(emuTile["groupLabel"]) == "" {
		t.Fatalf("emulation tile shape = %v", emuTile)
	}

	// A search spans the whole titles shelf, across platforms.
	searched := f.lib.Tiles("games", "titles", "", "mario")
	match := findTile(t, asMaps(searched["tiles"]), "snes:"+romPath)
	if str(match["group"]) != "snes" {
		t.Fatalf("search tile group = %v", match["group"])
	}
	if none := asMaps(f.lib.Tiles("games", "titles", "", "nothing-here-zz")["tiles"]); len(none) != 0 {
		t.Fatalf("bogus titles search returned %d", len(none))
	}

	// The launch path for an emulated tile reaches the emulation service; with no
	// emulator wired or installed it comes back with the service's error.
	res := f.lib.Launch("games", "titles", "snes:"+romPath)
	if res["ok"] != false || str(res["error"]) == "" {
		t.Fatalf("unwired emulation launch = %v", res)
	}
}

func TestMediaShelfAndFilmLaunch(t *testing.T) {
	f := newFixture(t)
	films := filepath.Join(f.temp, "Films")
	filmPath := filepath.Join(films, "Test.Film.2020.1080p.mkv")
	if err := os.MkdirAll(films, 0o755); err != nil {
		t.Fatal(err)
	}
	file, err := os.Create(filmPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := file.Truncate(6 * 1024 * 1024); err != nil {
		file.Close()
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	if added := f.lib.Media.Add([]string{films}); len(added.Items) != 1 {
		t.Fatalf("media Add = %#v", added)
	}

	shelves := f.lib.Shelves()
	if count := findShelfRow(t, shelves, "media")["count"].(int); count != 1 {
		t.Fatalf("media shelf count = %d, want 1", count)
	}
	answer := f.lib.Tiles("media", "", "", "")
	tiles := asMaps(answer["tiles"])
	tile := findTile(t, tiles, filmPath)
	if str(tile["kind"]) != "film" || str(tile["name"]) != "Test Film 2020" {
		t.Fatalf("film tile = %v", tile)
	}
	if str(tile["detail"]) != films {
		t.Fatalf("film tile detail = %v, want %s", tile["detail"], films)
	}
	searched := asMaps(f.lib.Tiles("media", "", "", "test film")["tiles"])
	if len(searched) != 1 || str(searched[0]["id"]) != filmPath {
		t.Fatalf("film search = %v", searched)
	}

	played := []string{}
	f.lib.PlayMedia = func(path string) map[string]any {
		played = append(played, path)
		return map[string]any{"ok": true, "file": path}
	}
	res := f.lib.Launch("media", filmPath)
	if res["ok"] != true || len(played) != 1 || played[0] != filmPath {
		t.Fatalf("film launch = %v, played %v", res, played)
	}

	f.lib.PlayMedia = nil
	if missing := f.lib.Launch("media", filmPath); missing["ok"] != false || !strings.Contains(str(missing["error"]), "not available") {
		t.Fatalf("film launch without player = %v", missing)
	}
}

func TestCompareNames(t *testing.T) {
	if compareNames("Game 2", "Game 10") >= 0 {
		t.Fatal("2 did not sort before 10")
	}
	if compareNames("apple", "Banana") >= 0 {
		t.Fatal("apple did not sort before Banana")
	}
	if compareNames("Zelda 2", "Zelda 10") >= 0 {
		t.Fatal("Zelda 2 did not sort before Zelda 10")
	}
	if compareNames("Same", "same") != 0 {
		t.Fatal("case difference compared unequal")
	}
	rows := []map[string]any{
		{"name": "Title 10", "group": "g"},
		{"name": "Title 2", "group": "g"},
		{"name": "Alpha", "group": "g"},
	}
	sortByGroup(rows, map[string]int{"g": 0})
	if str(rows[0]["name"]) != "Alpha" || str(rows[1]["name"]) != "Title 2" || str(rows[2]["name"]) != "Title 10" {
		t.Fatalf("sortByGroup order = %v", []any{rows[0]["name"], rows[1]["name"], rows[2]["name"]})
	}
}
