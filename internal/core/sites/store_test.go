package sites

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

func testDeps(t *testing.T) (*deps.Deps, *[]string) {
	t.Helper()
	profile := filepath.Join(t.TempDir(), "netstar-shell")
	if err := os.MkdirAll(profile, 0o755); err != nil {
		t.Fatal(err)
	}
	launched := []string{}
	return &deps.Deps{
		ProfileDir: profile,
		AppDataDir: filepath.Dir(profile),
		LaunchURL: func(target string) error {
			launched = append(launched, target)
			return nil
		},
	}, &launched
}

func writeFile(t *testing.T, path string, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func readApps(t *testing.T, profile string) map[string]any {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(profile, "apps.json"))
	if err != nil {
		t.Fatalf("apps.json: %v", err)
	}
	var saved map[string]any
	if err := json.Unmarshal(data, &saved); err != nil {
		t.Fatalf("apps.json is not an object: %v\n%s", err, data)
	}
	return saved
}

func findItem(items []any, id string) map[string]any {
	for _, raw := range items {
		if item, ok := raw.(map[string]any); ok && item["id"] == id {
			return item
		}
	}
	return nil
}

func namesOf(t *testing.T, items []map[string]any) []string {
	t.Helper()
	names := make([]string, 0, len(items))
	for _, item := range items {
		name, _ := item["name"].(string)
		names = append(names, name)
	}
	return names
}

func TestDefaultSitesAndParentalGate(t *testing.T) {
	d, _ := testDeps(t)
	service := New(d)

	closed := service.GetSites(false)
	if closed["gate"] != false {
		t.Fatalf("closed gate = %v", closed["gate"])
	}
	defaults, _ := closed["defaults"].([]map[string]any)
	added, _ := closed["added"].([]map[string]any)
	webApps, _ := closed["webApps"].([]map[string]any)
	sites, _ := closed["sites"].([]map[string]any)
	if len(added) != 0 {
		t.Fatalf("fresh profile has %d added sites", len(added))
	}
	if len(sites) != len(defaults)+len(added)+len(webApps) {
		t.Fatalf("sites %d != defaults %d + added %d + webApps %d", len(sites), len(defaults), len(added), len(webApps))
	}
	expectedClosed := 0
	for _, entry := range service.defaultList {
		if cleanKind(entry.Kind) != "xrated" {
			expectedClosed++
		}
	}
	if len(defaults) != expectedClosed {
		t.Fatalf("closed defaults = %d, want %d", len(defaults), expectedClosed)
	}
	for _, item := range defaults {
		if item["kind"] == "xrated" {
			t.Fatalf("closed list contains an Adult site: %v", item["id"])
		}
		if item["builtin"] != true {
			t.Fatalf("default %v has no builtin flag", item["id"])
		}
		if icon, _ := item["icon"].(string); !strings.HasPrefix(icon, "data:") {
			t.Fatalf("default %v has icon %q", item["id"], icon)
		}
	}
	defaultsAny := toAnySlice(closed["defaults"].([]map[string]any))
	if findItem(defaultsAny, "builtin:youtube") == nil {
		t.Fatal("builtin:youtube missing")
	}
	yt := findItem(defaultsAny, "builtin:youtube")
	if yt == nil || yt["url"] != "https://www.youtube.com/" || yt["kind"] != "video" || yt["tier"] != "freemium" {
		t.Fatalf("youtube entry = %v", yt)
	}
	// The shipped MUBI mark wins over the initial.
	mubi := findItem(defaultsAny, "builtin:mubi")
	if mubi == nil || !strings.HasPrefix(mubi["icon"].(string), "data:image/svg+xml;base64,") {
		t.Fatalf("mubi mark missing: %v", mubi)
	}
	if len(webApps) != len(service.catalog.WebApps) {
		t.Fatalf("webApps = %d, want %d", len(webApps), len(service.catalog.WebApps))
	}
	for _, app := range webApps {
		if app["builtin"] != true || app["section"] != "apps" {
			t.Fatalf("web app missing flags: %v", app)
		}
		if category, _ := app["category"].(string); category == "" {
			t.Fatalf("web app %v has no category", app["id"])
		}
	}
	gmail := findItem(toAnySlice(webApps), "builtin:gmail")
	if gmail == nil || gmail["category"] != "communication" {
		t.Fatalf("gmail entry = %v", gmail)
	}
	sorts, _ := closed["sorts"].(map[string]any)
	for _, kind := range []string{"video", "music", "books"} {
		list, _ := sorts[kind].([]map[string]any)
		if len(list) == 0 {
			t.Fatalf("sorts.%s is empty", kind)
		}
	}
	videoSorts, _ := sorts["video"].([]map[string]any)
	if len(videoSorts) == 0 {
		t.Fatal("sorts.video is empty")
	}
	if first, _ := videoSorts[0]["type"].(string); first != "stream-aggregators" {
		t.Fatalf("first video sort = %q", first)
	}

	open := service.GetSites(true)
	if open["gate"] != true {
		t.Fatalf("open gate = %v", open["gate"])
	}
	openDefaults, _ := open["defaults"].([]map[string]any)
	if len(openDefaults) != len(service.defaultList) {
		t.Fatalf("open defaults = %d, want %d", len(openDefaults), len(service.defaultList))
	}
	xrated := findItem(toAnySlice(openDefaults), "builtin:xr-3movs-com")
	if xrated == nil || xrated["kind"] != "xrated" || xrated["type"] != "tube" {
		t.Fatalf("adult site missing when open: %v", xrated)
	}
	if findItem(toAnySlice(defaults), "builtin:xr-3movs-com") != nil {
		t.Fatal("adult site present when closed")
	}
}

func toAnySlice(items []map[string]any) []any {
	out := make([]any, len(items))
	for i, item := range items {
		out[i] = item
	}
	return out
}

func TestAddEditRemoveSite(t *testing.T) {
	d, _ := testDeps(t)
	service := New(d)
	profile := d.ProfileDir

	expectError := func(result map[string]any, want string) {
		t.Helper()
		if result["ok"] != false || result["error"] != want {
			t.Fatalf("result = %v, want error %q", result, want)
		}
	}

	expectError(service.AddSite(map[string]any{}, false), "Enter a web address.")
	expectError(service.AddSite(map[string]any{"url": "exa mple.com"}, false), "That is not a web address.")
	expectError(service.AddSite(map[string]any{"url": "https://example.com:abc"}, false), "That is not a web address.")
	expectError(service.AddSite(map[string]any{"url": "ftp://example.com"}, false), "Only web addresses can be added.")
	expectError(service.AddSite(map[string]any{"url": "https://www.pornhub.com/"}, false),
		"That is an adult site, so it can only be added in the Adult section.")
	expectError(service.AddSite(map[string]any{"url": "https://www.pornhub.com/", "kind": "xrated"}, false),
		"The Adult section is closed on this PC.")
	expectError(service.AddSite(map[string]any{"url": "https://www.youtube.com/"}, false), "That website is already here.")

	added := service.AddSite(map[string]any{"url": "example.com", "name": "Example"}, false)
	if added["ok"] != true {
		t.Fatalf("add failed: %v", added)
	}
	list := added["added"].([]map[string]any)
	if len(list) != 1 {
		t.Fatalf("added = %v", list)
	}
	first := list[0]
	if first["url"] != "https://example.com/" || first["name"] != "Example" || first["kind"] != "video" ||
		first["tier"] != "free" || first["type"] != "" || first["category"] != "" {
		t.Fatalf("added entry = %v", first)
	}
	if id, _ := first["id"].(string); len(id) != 36 || strings.HasPrefix(id, "builtin:") {
		t.Fatalf("added id = %v", first["id"])
	}
	if icon, _ := first["icon"].(string); !strings.HasPrefix(icon, "data:image/svg+xml;charset=utf-8,") {
		t.Fatalf("letter icon = %q", icon)
	}
	firstID := first["id"].(string)

	// Saved to apps.json in the Electron store shape.
	saved := readApps(t, profile)
	entries, _ := saved["entries"].([]any)
	if len(entries) != 1 {
		t.Fatalf("saved entries = %v", saved)
	}
	stored := entries[0].(map[string]any)
	if stored["id"] != firstID || stored["url"] != "https://example.com/" || stored["section"] != "web" ||
		stored["kind"] != "video" || stored["icon"] != "" {
		t.Fatalf("stored entry = %v", stored)
	}
	if _, has := saved["defaultBrowser"]; has {
		t.Fatal("defaultBrowser should not be written")
	}

	expectError(service.AddSite(map[string]any{"url": "https://www.example.com/"}, false), "That website is already here.")

	second := service.AddSite(map[string]any{"url": "alpha.example.org", "name": "Alpha"}, false)
	if second["ok"] != true {
		t.Fatalf("second add failed: %v", second)
	}
	names := namesOf(t, second["added"].([]map[string]any))
	if len(names) != 2 || names[0] != "Alpha" || names[1] != "Example" {
		t.Fatalf("added order = %v", names)
	}

	caps := service.AddSite(map[string]any{"url": "HTTP://EXAMPLE.org:80/a b/"}, false)
	if caps["ok"] != true {
		t.Fatalf("caps add failed: %v", caps)
	}
	foundCaps := false
	for _, item := range caps["added"].([]map[string]any) {
		if item["name"] == "example.org" {
			foundCaps = true
			if item["url"] != "http://example.org/a%20b/" {
				t.Fatalf("normalized url = %v", item["url"])
			}
		}
	}
	if !foundCaps {
		t.Fatalf("caps entry missing: %v", caps["added"])
	}

	notes := service.AddSite(map[string]any{"url": "notes.example.net", "name": "Notes", "section": "apps", "category": "work"}, false)
	if notes["ok"] != true {
		t.Fatalf("web app add failed: %v", notes)
	}
	webApps := notes["webApps"].([]map[string]any)
	if len(webApps) != len(service.catalog.WebApps)+1 {
		t.Fatalf("webApps = %d", len(webApps))
	}
	var noteEntry map[string]any
	for _, item := range webApps {
		if item["name"] == "Notes" {
			noteEntry = item
		}
	}
	if noteEntry == nil {
		t.Fatalf("Notes missing from webApps")
	}
	if noteEntry["section"] != "apps" || noteEntry["category"] != "work" {
		t.Fatalf("web app entry = %v", noteEntry)
	}
	if _, has := noteEntry["builtin"]; has {
		t.Fatalf("user web app must not be marked builtin: %v", noteEntry)
	}

	other := service.AddSite(map[string]any{"url": "other.example.net", "name": "Other App", "section": "apps", "category": "bogus"}, false)
	otherEntry := findByName(other["webApps"].([]map[string]any), "Other App")
	if otherEntry == nil || otherEntry["category"] != "other" {
		t.Fatalf("unknown category = %v", otherEntry)
	}

	expectError(service.EditSite("builtin:youtube", map[string]any{"url": "https://x.example/"}, false), "Default websites are permanent.")
	expectError(service.EditSite("missing", map[string]any{"url": "https://x.example/"}, false), "That website is not here.")
	expectError(service.EditSite(firstID, map[string]any{"url": ""}, false), "Enter a web address.")
	expectError(service.EditSite(firstID, map[string]any{"url": "https://alpha.example.org/"}, false), "That website is already here.")
	expectError(service.EditSite(firstID, map[string]any{"url": "https://www.porn.com/"}, false), "That is an adult site, so it can only be listed in the Adult section.")
	expectError(service.EditSite(firstID, map[string]any{"url": "https://ok.example/", "kind": "xrated"}, false), "The Adult section is closed on this PC.")
	// The failed edits changed nothing on disk.
	if saved := readApps(t, profile); len(saved["entries"].([]any)) != 5 {
		t.Fatalf("failed edit changed the store: %v", saved)
	}

	edited := service.EditSite(firstID, map[string]any{"name": "Zed", "url": "https://zed.example/", "kind": "books"}, false)
	if edited["ok"] != true {
		t.Fatalf("edit failed: %v", edited)
	}
	zed := findByName(edited["added"].([]map[string]any), "Zed")
	if zed == nil || zed["url"] != "https://zed.example/" || zed["kind"] != "books" {
		t.Fatalf("edited entry = %v", zed)
	}
	names = namesOf(t, edited["added"].([]map[string]any))
	if len(names) != 3 || names[0] != "Alpha" || names[1] != "example.org" || names[2] != "Zed" {
		t.Fatalf("added after edit = %v", names)
	}

	expectError(service.RemoveSite("builtin:youtube"), "Default websites are permanent.")
	expectError(service.RemoveSite("missing"), "That website is not here.")
	removed := service.RemoveSite(firstID)
	if removed["ok"] != true {
		t.Fatalf("remove failed: %v", removed)
	}
	if len(removed["added"].([]map[string]any)) != 2 {
		t.Fatalf("added after remove = %v", removed["added"])
	}
	entries = readApps(t, profile)["entries"].([]any)
	if len(entries) != 4 {
		t.Fatalf("stored entries after remove = %v", entries)
	}
	expectError(service.RemoveSite(firstID), "That website is not here.")
}

func findByName(items []map[string]any, name string) map[string]any {
	for _, item := range items {
		if item["name"] == name {
			return item
		}
	}
	return nil
}

func TestAdultSectionAndGateState(t *testing.T) {
	d, _ := testDeps(t)
	service := New(d)
	profile := d.ProfileDir

	ok := service.AddSite(map[string]any{"url": "https://www.porn.com/", "name": "PH", "kind": "xrated", "type": "tube"}, true)
	if ok["ok"] != true {
		t.Fatalf("adult add failed: %v", ok)
	}
	entry := ok["added"].([]map[string]any)[0]
	if entry["kind"] != "xrated" || entry["type"] != "tube" {
		t.Fatalf("adult entry = %v", entry)
	}
	// Closing the gate hides the saved adult site from the lists.
	closed := service.GetSites(false)
	if findByName(closed["added"].([]map[string]any), "PH") != nil {
		t.Fatal("adult site is listed while the gate is closed")
	}
	if len(closed["added"].([]map[string]any)) != 0 {
		t.Fatalf("closed added = %v", closed["added"])
	}
	// An adult site cannot be moved out of the Adult shelf.
	expect := service.EditSite(entry["id"].(string), map[string]any{"url": "https://www.porn.com/", "kind": "video"}, true)
	if expect["ok"] != false || expect["error"] != "That is an adult site, so it can only be listed in the Adult section." {
		t.Fatalf("move out of adult = %v", expect)
	}

	// A normal site moved to Adult needs the gate open, and its save keeps the
	// parental state for RemoveSite without another GetSites call.
	plain := service.AddSite(map[string]any{"url": "https://plain.example/", "name": "Plain"}, false)
	plainID := findByName(plain["added"].([]map[string]any), "Plain")["id"].(string)
	promoted := service.AddSite(map[string]any{"url": "https://to-adult.example/", "name": "To Adult", "kind": "xrated"}, true)
	if promoted["ok"] != true {
		t.Fatalf("adult add 2 failed: %v", promoted)
	}
	promotedID := findByName(promoted["added"].([]map[string]any), "To Adult")["id"].(string)
	split := service.EditSite(promotedID, map[string]any{"url": "https://to-adult.example/", "kind": "xrated"}, true)
	if split["ok"] != true || split["gate"] != true {
		t.Fatalf("edit while open = %v", split["ok"])
	}
	removed := service.RemoveSite(promotedID)
	if removed["ok"] != true || removed["gate"] != true {
		t.Fatalf("remove should keep the open gate: %v", removed["gate"])
	}
	if findByName(removed["added"].([]map[string]any), "PH") == nil {
		t.Fatal("open list after remove lost the adult site")
	}

	// Make sure nothing leaked into disk during the failed edits.
	saved := readApps(t, profile)
	entries := saved["entries"].([]any)
	if len(entries) != 2 {
		t.Fatalf("stored entries = %v", entries)
	}
	if entries[0].(map[string]any)["id"] != entry["id"] && entries[1].(map[string]any)["id"] != entry["id"] {
		t.Fatalf("adult entry not stored: %v", entries)
	}
	_ = plainID
}

func TestLegacyStoreCleaning(t *testing.T) {
	d, _ := testDeps(t)
	profile := d.ProfileDir
	legacy := `[
  {"id":"prog1","name":"Old Program","url":"","path":"C:/x"},
  {"id":"s1","name":"Legacy Youtube","url":"https://www.youtube.com/"},
  {"id":"s2","name":"Mine","url":"https://mine.example/","browser":"chrome","kind":"photos","tier":"BOGUS","type":"bad","icon":"not-a-data-url"}
]`
	writeFile(t, filepath.Join(profile, "apps.json"), legacy)
	service := New(d)
	payload := service.GetSites(false)
	added := payload["added"].([]map[string]any)
	if len(added) != 1 {
		t.Fatalf("added = %v", added)
	}
	mine := added[0]
	if mine["id"] != "s2" || mine["kind"] != "social" || mine["tier"] != "free" || mine["type"] != "" {
		t.Fatalf("cleaned entry = %v", mine)
	}
	if strings.HasPrefix(mine["icon"].(string), "not-a-data-url") {
		t.Fatalf("bad icon kept: %v", mine["icon"])
	}
	saved := readApps(t, profile)
	entries := saved["entries"].([]any)
	if len(entries) != 1 {
		t.Fatalf("rewritten entries = %v", entries)
	}
	stored := entries[0].(map[string]any)
	if stored["id"] != "s2" || stored["section"] != "web" || stored["icon"] != "" {
		t.Fatalf("rewritten entry = %v", stored)
	}
	if _, has := stored["browser"]; has {
		t.Fatal("old browser field kept")
	}
	if _, err := os.Stat(filepath.Join(profile, "apps.json.bak")); err != nil {
		t.Fatalf("backup missing: %v", err)
	}

	// defaultBrowser is dropped on the next read.
	writeFile(t, filepath.Join(profile, "apps.json"), `{"entries":[],"defaultBrowser":"brave"}`)
	clean := New(d)
	clean.GetSites(false)
	data, err := os.ReadFile(filepath.Join(profile, "apps.json"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), "defaultBrowser") {
		t.Fatalf("defaultBrowser kept: %s", data)
	}

	// A broken file falls back to the backup.
	writeFile(t, filepath.Join(profile, "apps.json"), `{"entries": [broken`)
	writeFile(t, filepath.Join(profile, "apps.json.bak"), `{"entries":[{"id":"bak","name":"Backup Site","url":"https://backup.example/","icon":"","section":"web","category":"","kind":"video","tier":"free","type":""}]}`)
	fallback := New(d)
	if findByName(fallback.GetSites(false)["added"].([]map[string]any), "Backup Site") == nil {
		t.Fatal("backup store was not read")
	}
}

func TestLiveFMHYCache(t *testing.T) {
	d, _ := testDeps(t)
	profile := d.ProfileDir
	rows := make([]map[string]any, 0, 500)
	for i := 0; i < 499; i++ {
		rows = append(rows, map[string]any{
			"id":      fmt.Sprintf("live-%d", i),
			"name":    fmt.Sprintf("Live %d", i),
			"url":     fmt.Sprintf("https://live%d.example.org/", i),
			"kind":    "video",
			"type":    "streaming",
			"tier":    "free",
			"section": "Live Streams",
		})
	}
	rows = append(rows, map[string]any{
		"id": "live-youtube", "name": "Live YouTube", "url": "https://www.youtube.com/",
		"kind": "video", "type": "streaming", "tier": "free", "section": "Live Streams",
	})
	cache := map[string]any{
		"version": 1,
		"at":      "2026-12-18T00:00:00Z",
		"rows":    rows,
		"sorts":   map[string]any{"video": []any{map[string]any{"type": "streaming", "label": "Live Streams"}}},
	}
	data, _ := json.Marshal(cache)
	writeFile(t, filepath.Join(profile, "fmhy-sites.json"), string(data))

	service := New(d)
	payload := service.GetSites(false)
	defaults := payload["defaults"].([]map[string]any)
	shippedFMHY := 0
	shippedOther := 0
	for _, entry := range service.defaultList {
		if cleanKind(entry.Kind) == "xrated" {
			continue
		}
		if strings.HasPrefix(entry.ID, "fmhy-") {
			shippedFMHY++
		} else {
			shippedOther++
		}
	}
	if shippedFMHY == 0 {
		t.Fatal("catalog has no fmhy entries")
	}
	// The live row for youtube.com is dropped because the launcher ships YouTube.
	if len(defaults) != shippedOther+499 {
		t.Fatalf("live defaults = %d, want %d", len(defaults), shippedOther+499)
	}
	if findItem(toAnySlice(defaults), "builtin:live-0") == nil {
		t.Fatal("live row missing")
	}
	if findItem(toAnySlice(defaults), "builtin:live-youtube") != nil {
		t.Fatal("live row for a shipped site was not dropped")
	}
	youtube := findItem(toAnySlice(defaults), "builtin:youtube")
	if youtube == nil || youtube["name"] != "YouTube" {
		t.Fatalf("shipped youtube row = %v", youtube)
	}
	sorts, _ := payload["sorts"].(map[string]any)
	if len(sorts) != 1 {
		t.Fatalf("live sorts = %v", sorts)
	}
	video, _ := sorts["video"].([]map[string]any)
	if len(video) != 1 || video[0]["label"] != "Live Streams" {
		t.Fatalf("live video sorts = %v", video)
	}

	// A cache shorter than the minimum is a broken read: the shipped list stays.
	shortD, _ := testDeps(t)
	short := map[string]any{
		"version": 1, "at": "2026-12-18T00:00:00Z",
		"rows": rows[:10],
	}
	shortData, _ := json.Marshal(short)
	writeFile(t, filepath.Join(shortD.ProfileDir, "fmhy-sites.json"), string(shortData))
	shortService := New(shortD)
	shortDefaults := shortService.GetSites(false)["defaults"].([]map[string]any)
	if findItem(toAnySlice(shortDefaults), "builtin:fmhy-7movies-mn") == nil {
		t.Fatal("shipped FMHY rows should be used when the live cache is short")
	}
}

func TestSortsOfRows(t *testing.T) {
	rows := []Site{
		{ID: "a", Kind: "video", Type: "one", Section: "One"},
		{ID: "b", Kind: "video", Type: "one", Section: "One again"},
		{ID: "c", Kind: "video", Type: "two", Section: "Two"},
		{ID: "d", Kind: "music", Type: "radio", Section: "Radio"},
	}
	sorts := sortsOf(rows)
	if len(sorts["video"]) != 2 || sorts["video"][0].Label != "One" || sorts["video"][1].Type != "two" {
		t.Fatalf("video sorts = %v", sorts["video"])
	}
	if len(sorts["music"]) != 1 || sorts["music"][0].Label != "Radio" {
		t.Fatalf("music sorts = %v", sorts["music"])
	}
	if _, has := sorts["books"]; has {
		t.Fatal("books should have no empty sort")
	}
}

func TestIconsAndMarks(t *testing.T) {
	d, _ := testDeps(t)
	profile := d.ProfileDir
	writeFile(t, filepath.Join(profile, "site-icons", "www.youtube.com.png"), "fakepng")
	writeFile(t, filepath.Join(profile, "site-icons", "mubi.com.png"), "siteicon")
	writeFile(t, filepath.Join(profile, "site-icons", "example.org.svg"), "<svg></svg>")
	favicons := `{
  "https://www.youtube.com": {"icon":"data:image/png;base64,RkFW","at":1},
  "https://example.com": "data:image/png;base64,T0xE",
  "https://fav2.example": {"icon":"data:image/png;base64,VFdP","at":10},
  "https://example.org": {"icon":"data:image/png;base64,RkFWQg==","at":10}
}`
	writeFile(t, filepath.Join(profile, "favicon-cache.json"), favicons)

	service := New(d)
	payload := service.GetSites(false)
	defaults := toAnySlice(payload["defaults"].([]map[string]any))
	yt := findItem(defaults, "builtin:youtube")
	wantYT := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("fakepng"))
	if yt["icon"] != wantYT {
		t.Fatalf("site-icons logo should win: %v", yt["icon"])
	}
	mubi := findItem(defaults, "builtin:mubi")
	if !strings.HasPrefix(mubi["icon"].(string), "data:image/svg+xml;base64,") {
		t.Fatalf("shipped mark should win over site-icons: %v", mubi["icon"])
	}

	added := service.AddSite(map[string]any{"url": "example.com", "name": "Example"}, false)
	example := added["added"].([]map[string]any)[0]
	if example["icon"] != "data:image/png;base64,T0xE" {
		t.Fatalf("old string favicon cache = %v", example["icon"])
	}
	added = service.AddSite(map[string]any{"url": "fav2.example", "name": "Fav2"}, false)
	fav2 := findByName(added["added"].([]map[string]any), "Fav2")
	if fav2["icon"] != "data:image/png;base64,VFdP" {
		t.Fatalf("object favicon cache = %v", fav2["icon"])
	}
	added = service.AddSite(map[string]any{"url": "example.org", "name": "Org"}, false)
	org := findByName(added["added"].([]map[string]any), "Org")
	wantOrg := "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte("<svg></svg>"))
	if org["icon"] != wantOrg {
		t.Fatalf("site-icons logo should win over favicon: %v", org["icon"])
	}
	// A stored custom icon wins over everything.
	id := example["id"].(string)
	icon := "data:image/png;base64,Q1VTVE9N"
	edited := service.EditSite(id, map[string]any{"url": "example.com", "icon": icon}, false)
	if edited["ok"] != true {
		t.Fatalf("edit icon failed: %v", edited)
	}
	if findByName(edited["added"].([]map[string]any), "Example")["icon"] != icon {
		t.Fatalf("custom icon = %v", findByName(edited["added"].([]map[string]any), "Example")["icon"])
	}
	if a, b := letterIcon("https://letter.example/", "Letter"), letterIcon("https://letter.example/", "Letter"); a != b {
		t.Fatal("letter icon is not deterministic")
	}
}

func TestLaunchSite(t *testing.T) {
	d, launched := testDeps(t)
	service := New(d)
	res := service.LaunchSite("builtin:youtube")
	if res["ok"] != true || len(*launched) != 1 || (*launched)[0] != "https://www.youtube.com/" {
		t.Fatalf("launch builtin = %v (%v)", res, *launched)
	}
	gmail := service.LaunchSite("builtin:gmail")
	if gmail["ok"] != true || (*launched)[1] != "https://mail.google.com/" {
		t.Fatalf("launch web app = %v (%v)", gmail, *launched)
	}
	added := service.AddSite(map[string]any{"url": "example.com", "name": "Example"}, false)
	id := added["added"].([]map[string]any)[0]["id"].(string)
	user := service.LaunchSite(id)
	if user["ok"] != true || (*launched)[2] != "https://example.com/" {
		t.Fatalf("launch user site = %v (%v)", user, *launched)
	}
	missing := service.LaunchSite("nope")
	if missing["ok"] != false || missing["error"] != "Website not found" {
		t.Fatalf("launch missing = %v", missing)
	}

	noBrowser := &deps.Deps{ProfileDir: d.ProfileDir, LaunchURL: nil}
	res = New(noBrowser).LaunchSite("builtin:youtube")
	if res["ok"] != false || res["error"] != "Brave Browser is required for web apps." {
		t.Fatalf("launch without Brave = %v", res)
	}

	failing := &deps.Deps{ProfileDir: d.ProfileDir, LaunchURL: func(string) error { return errors.New("Brave failed to start") }}
	res = New(failing).LaunchSite("builtin:youtube")
	if res["ok"] != false || res["error"] != "Brave failed to start" {
		t.Fatalf("launch failure = %v", res)
	}
}

func TestCatalogSizes(t *testing.T) {
	cat := parseCatalog()
	if len(cat.Core) < 1400 || len(cat.Xrated) < 200 || len(cat.WebApps) < 60 || len(cat.Shopping) < 100 {
		t.Fatalf("catalog looks incomplete: core %d xrated %d webapps %d shopping %d",
			len(cat.Core), len(cat.Xrated), len(cat.WebApps), len(cat.Shopping))
	}
	if len(cat.AdultHosts) < 50000 {
		t.Fatalf("adult hosts = %d", len(cat.AdultHosts))
	}
	if cat.AdultHosts[0] > cat.AdultHosts[1] {
		t.Fatal("adult hosts are not sorted")
	}
}
