package sites

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
	"path/filepath"
)

// fmhySource is the wiki's markdown folder on GitHub, as in
// electron/fmhy-source.js.
const fmhySource = "https://raw.githubusercontent.com/fmhy/edit/main/docs/"

// liveMaxAge is the time between wiki reads. The wiki moves by the day.
const liveMaxAge = 24 * time.Hour

type fmhyPage struct {
	kind     string
	sections []string
}

// fmhyPages lists the wiki pages read, and on each the sections that point at
// a site to watch, listen to or read rather than at a tool.
var fmhyPages = []struct {
	page   string
	config fmhyPage
}{
	{"video", fmhyPage{kind: "video", sections: []string{
		"Stream Aggregators", "P-Stream Forks", "Dedicated-Server", "Multi-Server",
		"Stream Lounges", "Free w/ Ads", "Video Streaming", "Anime Streaming",
		"Cartoon Streaming", "TV Streaming", "Drama Streaming", "Classics / Public Domain",
		"Film Archives", "Live TV", "Live Sports", "Sports Replays",
	}}},
	{"audio", fmhyPage{kind: "music", sections: []string{
		"Streaming Sites", "Genre Specific Streaming", "Concerts / Live Performances",
		"DJ Mixes / Livesets", "Podcast Streaming", "Ambient / Relaxation",
		"Internet Radio", "Radio Directories", "Genre Specific Radio", "Lofi Radio",
		"Royalty Free Music", "Media Soundtracks", "Game Soundtracks", "Download Sites",
		"Genre Specific Ripping",
	}}},
	{"reading", fmhyPage{kind: "books", sections: []string{
		"Public Domain", "PDF Search", "Calibre Libraries", "Light Novels",
		"Fanfiction / Stories", "Newspapers", "Downloading", "Streaming", "Comics",
		"Manga", "Magazines", "Textbooks", "STEM Resources", "History Books",
		"Quotes / Poetry", "Programming Books", "Academic Papers", "Manuals",
		"Declassified / Leaked Documents",
	}}},
}

var blockedHosts = map[string]bool{
	"reddit.com": true, "github.com": true, "gitlab.com": true,
	"discord.gg": true, "discord.com": true, "t.me": true,
	"telegram.dog": true, "telegram.me": true, "wikipedia.org": true,
	"archive.ph": true, "archive.is": true, "rentry.co": true,
	"rentry.org": true, "pastebin.com": true, "greasyfork.org": true,
	"chrome.google.com": true, "addons.mozilla.org": true, "apps.apple.com": true,
	"play.google.com": true, "f-droid.org": true, "sourceforge.net": true,
	"youtube.com": true, "youtu.be": true, "twitch.tv": true,
	"fmhy.net": true, "fmhy.pages.dev": true, "twitter.com": true,
	"x.com": true, "instagram.com": true, "facebook.com": true,
	"patreon.com": true, "ko-fi.com": true,
}

var (
	notASitePattern = regexp.MustCompile(`(?i)(^|\.)(google\.com|googleusercontent\.com|notion\.site|notion\.so|airtable\.com|trello\.com|forms\.gle|bit\.ly|tinyurl\.com)$`)
	refusedPattern  = regexp.MustCompile(`(?i)(loli|shota|child|underage|preteen)`)
	notANamePattern = regexp.MustCompile(`(?i)^(discord|telegram|subreddit|status|github|gitlab|mirrors?|guide|wiki|note|feedback)$`)
	digitsPattern   = regexp.MustCompile(`^\d+$`)
	markdownLink    = regexp.MustCompile(`\[([^\]]+)\]\([^)]*\)`)
	headingLine     = regexp.MustCompile(`^##\s+(.+)$`)
	linkLine        = regexp.MustCompile(`\[([^\]]+)\]\((https?://[^)\s]+)\)`)
	starredMark     = regexp.MustCompile(`[⭐🌟]`)
	notNameChars    = regexp.MustCompile(`[^a-z0-9]+`)
	paidWords       = regexp.MustCompile(`(?i)\b(paid|premium|subscription|paywall)\b`)
	spaceRuns       = regexp.MustCompile(`\s+`)
	leadingMarks    = regexp.MustCompile(`^[▷►◄▶\s]+`)
	widthMarks      = regexp.MustCompile("[\u200b-\u200f\u2060\ufeff]")
	unsafeSymbols   = regexp.MustCompile(`\*\*|__`)
	starSymbols     = regexp.MustCompile(`[⭐🌟🔥]`)
)

type fmhyRow struct {
	Page    string
	Kind    string
	Section string
	Type    string
	Name    string
	URL     string
	Host    string
	Starred bool
	Tier    string
}

func fmhyClean(text string) string {
	text = widthMarks.ReplaceAllString(text, "")
	text = unsafeSymbols.ReplaceAllString(text, "")
	text = starSymbols.ReplaceAllString(text, "")
	return strings.TrimSpace(spaceRuns.ReplaceAllString(text, " "))
}

func fmhyCleanHeading(text string) string {
	text = markdownLink.ReplaceAllString(text, "$1")
	text = fmhyClean(text)
	text = leadingMarks.ReplaceAllString(text, "")
	return strings.TrimSpace(text)
}

// fmhySlug turns a host or section name into an id part: lower case, runs of
// anything else as one dash.
func fmhySlug(text string) string {
	slug := notNameChars.ReplaceAllString(strings.ToLower(text), "-")
	return strings.Trim(slug, "-")
}

// fmhySectionRows reads every entry in the chosen sections of one page, in
// the order the wiki lists it.
func fmhySectionRows(page, text string, config fmhyPage) []fmhyRow {
	wanted := make(map[string]bool, len(config.sections))
	for _, section := range config.sections {
		wanted[section] = true
	}
	rows := make([]fmhyRow, 0)
	section := ""
	for _, line := range strings.Split(text, "\n") {
		if heading := headingLine.FindStringSubmatch(line); heading != nil {
			name := fmhyCleanHeading(heading[1])
			if wanted[name] {
				section = name
			} else {
				section = ""
			}
			continue
		}
		if section == "" || !strings.HasPrefix(line, "*") {
			continue
		}
		link := linkLine.FindStringSubmatch(line)
		if link == nil {
			continue
		}
		name := fmhyClean(link[1])
		rawURL := link[2]
		host := fmhyHostOf(rawURL)
		if host == "" || blockedHosts[host] || notASitePattern.MatchString(host) {
			continue
		}
		if name == "" || notANamePattern.MatchString(name) || digitsPattern.MatchString(name) {
			continue
		}
		bracket := strings.Index(line, "[")
		starred := bracket >= 0 && starredMark.MatchString(line[:bracket])
		tier := "free"
		if notesAt := strings.Index(line, "]("); notesAt >= 0 && paidWords.MatchString(line[notesAt+2:]) {
			tier = "freemium"
		}
		rows = append(rows, fmhyRow{
			Page: page, Kind: config.kind, Section: section, Type: fmhySlug(section),
			Name: name, URL: rawURL, Host: host, Starred: starred, Tier: tier,
		})
	}
	return rows
}

// fmhyPerHost keeps one row per host: the first mention wins, and a later
// starred mention promotes it.
func fmhyPerHost(rows []fmhyRow) []fmhyRow {
	byHost := map[string]int{}
	out := make([]fmhyRow, 0, len(rows))
	for _, row := range rows {
		index, seen := byHost[row.Host]
		if !seen {
			byHost[row.Host] = len(out)
			out = append(out, row)
			continue
		}
		if row.Starred && !out[index].Starred {
			out[index].Starred = true
		}
	}
	return out
}

// fmhyWithIDs gives every row its stable tile id: fmhy- and the host, numbered
// where two hosts come out the same. Rows refused by the adult filter are
// dropped.
func fmhyWithIDs(rows []fmhyRow) ([]Site, int) {
	ids := map[string]bool{}
	out := make([]Site, 0, len(rows))
	refused := 0
	for _, row := range rows {
		if refusedPattern.MatchString(row.Name) || refusedPattern.MatchString(row.Host) {
			refused++
			continue
		}
		base := "fmhy-" + fmhySlug(row.Host)
		id := base
		n := 2
		for ids[id] {
			id = fmt.Sprintf("%s-%d", base, n)
			n++
		}
		ids[id] = true
		out = append(out, Site{
			ID: id, Name: row.Name, URL: row.URL, Kind: row.Kind,
			Type: row.Type, Tier: row.Tier, Section: row.Section,
		})
	}
	return out, refused
}

type fmhyHarvest struct {
	rows    []Site
	sorts   map[string][]Sort
	refused int
}

func (s *Service) fmhyHTTPClient() *http.Client {
	if s.httpClient != nil {
		return s.httpClient
	}
	return &http.Client{Timeout: 20 * time.Second}
}

func (s *Service) fmhyReadPage(ctx context.Context, page string) (string, error) {
	source := s.fmhySource
	if source == "" {
		source = fmhySource
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, source+page+".md", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("user-agent", "NetStar Launcher FMHY harvest")
	resp, err := s.fmhyHTTPClient().Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 32<<10))
		return "", fmt.Errorf("%s.md: HTTP %d", page, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return "", err
	}
	return string(body), nil
}

// fmhyHarvestAll reads the three wiki pages one after the other and returns
// the rows the Hubs tab can draw. A page that fails fails the whole read, so
// the caller keeps the list it already has.
func (s *Service) fmhyHarvestAll(ctx context.Context) (fmhyHarvest, error) {
	rows := make([]fmhyRow, 0)
	for _, entry := range fmhyPages {
		text, err := s.fmhyReadPage(ctx, entry.page)
		if err != nil {
			return fmhyHarvest{}, err
		}
		rows = append(rows, fmhySectionRows(entry.page, text, entry.config)...)
	}
	withIDs, refused := fmhyWithIDs(fmhyPerHost(rows))
	return fmhyHarvest{rows: withIDs, sorts: sortsOf(withIDs), refused: refused}, nil
}

func liveSignature(rows []Site) string {
	parts := make([]string, 0, len(rows))
	for _, row := range rows {
		parts = append(parts, row.ID+"|"+row.Name+"|"+row.URL+"|"+row.Type+"|"+row.Tier)
	}
	return strings.Join(parts, "\n")
}

func liveFilePath(profileDir string) string {
	return filepath.Join(profileDir, liveFileName)
}

// RefreshLive reads the wiki and keeps the answer when it is whole. Only a
// real change is reported, so a start that finds the same list does not
// redraw the tab for nothing.
func (s *Service) RefreshLive(parentalOpen bool) map[string]any {
	s.refreshMu.Lock()
	defer s.refreshMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	harvest, err := s.fmhyHarvestAll(ctx)
	if err != nil {
		return map[string]any{"ok": false, "changed": false, "error": err.Error()}
	}
	if len(harvest.rows) < liveMinimum {
		return map[string]any{"ok": false, "changed": false, "error": fmt.Sprintf("only %d sites came back", len(harvest.rows))}
	}
	at := time.Now().UTC().Format("2006-01-02T15:04:05.000Z")

	s.mu.Lock()
	s.ensureLiveLocked()
	changed := s.live == nil || liveSignature(s.live.rows) != liveSignature(harvest.rows)
	s.live = &liveCache{rows: harvest.rows, sorts: harvest.sorts, at: at}
	_ = storefile.WriteJSON(liveFilePath(s.d.ProfileDir), map[string]any{
		"version": 1,
		"at":      at,
		"rows":    harvest.rows,
		"sorts":   harvest.sorts,
	}, true)
	var payload map[string]any
	if changed {
		payload = s.buildLocked(parentalOpen)
	}
	s.mu.Unlock()

	if changed && s.OnSitesReload != nil && payload != nil {
		s.OnSitesReload(payload)
	}
	return map[string]any{"ok": true, "changed": changed, "count": len(harvest.rows), "at": at}
}

// RefreshLiveIfStale reads the wiki only when the stored copy is a day old,
// or when no copy has been written yet.
func (s *Service) RefreshLiveIfStale(maxAge time.Duration, parentalOpen bool) map[string]any {
	if maxAge <= 0 {
		maxAge = liveMaxAge
	}
	s.mu.Lock()
	s.ensureLiveLocked()
	fresh := false
	count := 0
	at := ""
	if s.live != nil {
		at = s.live.at
		count = len(s.live.rows)
		parsed, err := time.Parse(time.RFC3339Nano, at)
		if err == nil && time.Since(parsed) < maxAge {
			fresh = true
		}
	}
	s.mu.Unlock()
	if fresh {
		return map[string]any{"ok": true, "changed": false, "fresh": true, "count": count, "at": at}
	}
	return s.RefreshLive(parentalOpen)
}

// Stamp returns the live FMHY harvest's time and row count, or nil while the
// shipped harvest is the one to draw.
func (s *Service) Stamp() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLiveLocked()
	if s.live == nil {
		return nil
	}
	return map[string]any{"at": s.live.at, "count": len(s.live.rows)}
}
