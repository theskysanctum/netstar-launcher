package games

import (
	"strings"
	"sync"

	"github.com/theskysanctum/netstar-launcher/internal/core/metadata"
)

const (
	msgNoBoxArt     = "No box art found. Use Find box art… to pick one."
	msgHasBoxArt    = "That game already has box art."
	msgWebBoxArt    = "Web games take their icon from their site."
	msgPickCover    = "Pick one of the covers in the list."
	msgBadCover     = "That cover could not be read."
	msgIGDBFirst    = "Enter your IGDB Client ID and Secret first."
	msgScrapeFailed = "The lookup failed."
)

func (s *Service) igdbCredentials() metadata.Credentials {
	if s.IGDBCredentials == nil {
		return metadata.Credentials{}
	}
	id, secret := s.IGDBCredentials()
	return metadata.Credentials{ClientID: strings.TrimSpace(id), ClientSecret: strings.TrimSpace(secret)}
}

func metadataPlatform(slug string) *metadata.Platform {
	platform := findPlatform(slug)
	if platform == nil {
		return nil
	}
	return &metadata.Platform{Slug: platform.Slug, Name: platform.Name, Category: platform.Category}
}

// artFor looks up the automatic cover: by romset for an emulated game, by
// title for a PC one. It returns nil for a web game or a failed lookup.
func (s *Service) artFor(entry map[string]any) *metadata.Result {
	kind := asString(entry["kind"])
	if kind == "web" {
		return nil
	}
	var platform *metadata.Platform
	if kind == "rom" {
		platform = metadataPlatform(asString(entry["platform"]))
		if platform == nil {
			return nil
		}
	}
	found, err := s.metadata.Lookup(metadata.Game{
		ID:    asString(entry["target"]),
		File:  asString(entry["target"]),
		Title: asString(entry["name"]),
	}, platform, s.igdbCredentials(), s.unlocked())
	if err != nil || found == nil || found.Image == "" {
		return nil
	}
	return found
}

// namesOnlyWorkID reports whether a name is just its DLsite work id, such as
// "RJ150726".
func namesOnlyWorkID(name string) bool {
	id := metadata.DLsiteWorkID(name)
	if id == "" {
		return false
	}
	compact := strings.ToUpper(strings.Join(strings.Fields(name), ""))
	return compact == id
}

// storeArt looks up one game's cover and keeps it; true when a cover was
// stored. A game removed meanwhile, or one whose cover the user picked by
// hand, is left alone.
func (s *Service) storeArt(entry map[string]any) bool {
	art := s.artFor(entry)
	if art == nil || art.Image == "" {
		return false
	}
	id := asString(entry["id"])
	s.mu.Lock()
	defer s.mu.Unlock()
	entries := s.loadLocked()
	stored := findEntry(entries, id)
	if stored == nil || stored["art"] != nil {
		return false
	}
	stored["art"] = map[string]any{"title": art.Title, "year": art.Year, "image": art.Image}
	// A game named only by its DLsite work id shows that code on its tile;
	// the work's title reads better.
	if art.Source == "dlsite" && namesOnlyWorkID(asString(stored["name"])) && strings.TrimSpace(art.Title) != "" {
		stored["name"] = strings.TrimSpace(art.Title)
		sortEntries(entries)
	}
	s.saveLocked(entries)
	return true
}

// catchUpArt is the cover for a game just added, fetched after the add has
// already answered. It tells the page when a cover lands.
func (s *Service) catchUpArt(entry map[string]any) {
	if s.storeArt(entry) {
		s.notifyArtLanded()
	}
}

func (s *Service) notifyArtLanded() {
	if s.OnGames != nil {
		s.OnGames(s.List())
	}
}

// RefreshArt re-runs the automatic lookup for a game that has none. It never
// replaces a cover, so a manual pick is safe.
func (s *Service) RefreshArt(id string) map[string]any {
	s.mu.Lock()
	entries := s.loadLocked()
	entry := findEntry(entries, id)
	if entry == nil {
		s.mu.Unlock()
		return errResult(msgNotHere)
	}
	hasArt := entry["art"] != nil
	kind := asString(entry["kind"])
	snapshot := cloneEntry(entry)
	s.mu.Unlock()
	if hasArt {
		return errResult(msgHasBoxArt)
	}
	if kind == "web" {
		return errResult(msgWebBoxArt)
	}
	if !s.storeArt(snapshot) {
		return errResult(msgNoBoxArt)
	}
	s.notifyArtLanded()
	return s.okList()
}

// RefreshMissingArt runs the automatic lookup for every game still without a
// cover. Four at a time: enough to be quick, few enough that a large library
// does not arrive at a provider all at once.
func (s *Service) RefreshMissingArt() map[string]any {
	s.mu.Lock()
	entries := s.loadLocked()
	missing := make([]map[string]any, 0, len(entries))
	for _, entry := range entries {
		if entry["kind"] != "web" && entry["art"] == nil {
			missing = append(missing, cloneEntry(entry))
		}
	}
	s.mu.Unlock()

	found := 0
	var countMu sync.Mutex
	for start := 0; start < len(missing); start += 4 {
		end := start + 4
		if end > len(missing) {
			end = len(missing)
		}
		batch := missing[start:end]
		var wg sync.WaitGroup
		for _, entry := range batch {
			wg.Add(1)
			go func(item map[string]any) {
				defer wg.Done()
				if s.storeArt(item) {
					countMu.Lock()
					found++
					countMu.Unlock()
				}
			}(entry)
		}
		wg.Wait()
	}
	if found > 0 {
		s.notifyArtLanded()
	}
	result := s.okList()
	result["found"] = found
	result["remaining"] = len(missing) - found
	return result
}

// Scrape returns the cover candidates the manual cover window shows.
func (s *Service) Scrape(id, query string) map[string]any {
	s.mu.Lock()
	entries := s.loadLocked()
	entry := findEntry(entries, id)
	if entry == nil {
		s.mu.Unlock()
		return errResult(msgNotHere)
	}
	kind := asString(entry["kind"])
	name := strings.TrimSpace(query)
	if name == "" {
		name = asString(entry["name"])
	}
	platformSlug := ""
	if kind == "rom" {
		platformSlug = asString(entry["platform"])
	}
	s.mu.Unlock()

	var platform *metadata.Platform
	if kind == "rom" {
		platform = metadataPlatform(platformSlug)
	}
	candidates, err := s.metadata.Search(name, platform, s.igdbCredentials(), s.unlocked(), 20)
	if err != nil {
		return errResult(err.Error())
	}
	return map[string]any{"ok": true, "candidates": candidates}
}

// ApplyArt applies one picked candidate to the game's own entry.
func (s *Service) ApplyArt(id string, candidate map[string]any) map[string]any {
	s.mu.Lock()
	entries := s.loadLocked()
	entry := findEntry(entries, id)
	if entry == nil {
		s.mu.Unlock()
		return errResult(msgNotHere)
	}
	source, sourceOK := candidate["source"].(string)
	_, refOK := candidate["ref"].(string)
	if !sourceOK || !refOK {
		s.mu.Unlock()
		return errResult(msgPickCover)
	}
	s.mu.Unlock()

	art, err := s.metadata.ResolveCandidate(candidate)
	if err != nil {
		return errResult(err.Error())
	}
	if art == nil || art.Image == "" {
		return errResult(msgBadCover)
	}
	title := strings.TrimSpace(asString(candidate["title"]))
	if title == "" {
		title = strings.TrimSpace(art.Title)
	}

	s.mu.Lock()
	entries = s.loadLocked()
	entry = findEntry(entries, id)
	if entry == nil {
		s.mu.Unlock()
		return errResult(msgNotHere)
	}
	entry["art"] = map[string]any{"title": art.Title, "year": art.Year, "image": art.Image}
	if source == "dlsite" && namesOnlyWorkID(asString(entry["name"])) && title != "" {
		entry["name"] = title
		sortEntries(entries)
	}
	s.saveLocked(entries)
	s.mu.Unlock()
	s.notifyArtLanded()
	return s.okList()
}

func errResult(message string) map[string]any {
	return map[string]any{"ok": false, "error": message}
}
