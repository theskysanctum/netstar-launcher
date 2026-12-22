// Package metadata finds a game's box art, year and page. It is the Go port
// of vendor/netstar-core/src/metadata.js: ArcadeItalia for MAME romsets,
// DLsite for a title that holds a work id, and IGDB for everything else.
package metadata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultArcadeEndpoint = "https://adb.arcadeitalia.net/service_scraper.php"
	defaultIGDBToken      = "https://id.twitch.tv/oauth2/token"
	defaultIGDBGames      = "https://api.igdb.com/v4/games"
	defaultIGDBPlatforms  = "https://api.igdb.com/v4/platforms"
	defaultDLsiteEndpoint = "https://www.dlsite.com/maniax/api/=/product.json"
	defaultTimeout        = 10 * time.Second
)

// Platform is the part of a platform row a lookup needs.
type Platform struct {
	Slug     string `json:"slug"`
	Name     string `json:"name"`
	Category string `json:"category"`
}

// Game is one game to look up.
type Game struct {
	ID    string
	File  string
	Title string
}

// Credentials is the IGDB client pair from Settings → API.
type Credentials struct {
	ClientID     string
	ClientSecret string
}

// Result is the metadata found for one game.
type Result struct {
	Source  string `json:"source"`
	Title   string `json:"title"`
	Year    string `json:"year"`
	Maker   string `json:"maker"`
	Genre   string `json:"genre"`
	Players int    `json:"players"`
	Image   string `json:"image"`
	Page    string `json:"page"`
}

// Candidate is one cover row shown by the manual scrape window.
type Candidate struct {
	Source string `json:"source"`
	Ref    string `json:"ref"`
	Title  string `json:"title"`
	Year   string `json:"year"`
	Maker  string `json:"maker"`
	Genre  string `json:"genre,omitempty"`
	Image  string `json:"image"`
	Page   string `json:"page"`
}

type cachedToken struct {
	key     string
	value   string
	expires time.Time
}

// Client talks to the three metadata sources. An unset endpoint uses the
// public one; HTTPClient nil uses a client with a ten second timeout.
type Client struct {
	HTTPClient        *http.Client
	ArcadeEndpoint    string
	IGDBTokenEndpoint string
	IGDBGamesEndpoint string
	IGDBPlatforms     string
	DLsiteEndpoint    string
	Timeout           time.Duration

	mu          sync.Mutex
	cache       map[string]*Result
	platformIDs map[string]*int
	token       *cachedToken
}

// New returns a metadata client pointed at the public services.
func New() *Client {
	return &Client{
		ArcadeEndpoint:    defaultArcadeEndpoint,
		IGDBTokenEndpoint: defaultIGDBToken,
		IGDBGamesEndpoint: defaultIGDBGames,
		IGDBPlatforms:     defaultIGDBPlatforms,
		DLsiteEndpoint:    defaultDLsiteEndpoint,
		Timeout:           defaultTimeout,
		cache:             map[string]*Result{},
		platformIDs:       map[string]*int{},
	}
}

func (c *Client) client() *http.Client {
	if c.HTTPClient != nil {
		return c.HTTPClient
	}
	return &http.Client{Timeout: c.timeout()}
}

func (c *Client) timeout() time.Duration {
	if c.Timeout > 0 {
		return c.Timeout
	}
	return defaultTimeout
}

func (c *Client) context() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), c.timeout())
}

// ClearCache forgets the lookup answers, platform ids and IGDB token.
func (c *Client) ClearCache() {
	c.mu.Lock()
	c.cache = map[string]*Result{}
	c.platformIDs = map[string]*int{}
	c.token = nil
	c.mu.Unlock()
}

func (c *Client) endpoint(value, fallback string) string {
	if value != "" {
		return value
	}
	return fallback
}

// DLsiteWorkID returns the work id in a title, file name or link, such as
// RJ150726, or "".
var dlsiteIDPattern = regexp.MustCompile(`(?i)(?:RJ|VJ|BJ|RE)\s?\d{5,9}`)

func DLsiteWorkID(text string) string {
	match := dlsiteIDPattern.FindString(text)
	if match == "" {
		return ""
	}
	return strings.ToUpper(strings.ReplaceAll(match, " ", ""))
}

// RomsetName is the file stem ArcadeItalia knows, or the title when there is
// no file.
func RomsetName(game Game) string {
	name := ""
	if game.File != "" {
		base := path.Base(strings.ReplaceAll(game.File, `\`, "/"))
		name = strings.TrimSuffix(base, path.Ext(base))
	}
	if name == "" {
		name = game.Title
	}
	return strings.ToLower(strings.TrimSpace(name))
}

func igdbCover(imageID string) string {
	return "https://images.igdb.com/igdb/image/upload/t_cover_big/" + imageID + ".jpg"
}

func igdbThumb(imageID string) string {
	return "https://images.igdb.com/igdb/image/upload/t_cover_small/" + imageID + ".jpg"
}

func fetchJSON(ctx context.Context, client *http.Client, method, target string, headers map[string]string, body io.Reader, out any) (int, error) {
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return 0, err
	}
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))
		return resp.StatusCode, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(out); err != nil {
		return resp.StatusCode, err
	}
	return resp.StatusCode, nil
}

func textOf(value any) string {
	switch v := value.(type) {
	case nil:
		return ""
	case string:
		return v
	case float64:
		return fmt.Sprintf("%g", v)
	case bool:
		if v {
			return "true"
		}
		return "false"
	default:
		return fmt.Sprintf("%v", v)
	}
}

func intOf(value any) int {
	switch v := value.(type) {
	case float64:
		return int(v)
	case int:
		return v
	case string:
		var n int
		_, _ = fmt.Sscanf(strings.TrimSpace(v), "%d", &n)
		return n
	default:
		return 0
	}
}

func yearOf(value any) string {
	y := strings.TrimSpace(textOf(value))
	if len(y) > 4 {
		y = y[:4]
	}
	return y
}

// queryArcadeItalia asks for one MAME romset's title snapshot.
func (c *Client) queryArcadeItalia(ctx context.Context, gameName, lang string) (*Result, error) {
	name := strings.TrimSpace(gameName)
	if name == "" {
		return nil, nil
	}
	if lang == "" {
		lang = "en"
	}
	target := c.endpoint(c.ArcadeEndpoint, defaultArcadeEndpoint) +
		"?ajax=query_mame&lang=" + url.QueryEscape(lang) + "&game_name=" + url.QueryEscape(name)
	var doc map[string]any
	status, err := fetchJSON(ctx, c.client(), http.MethodGet, target, map[string]string{"accept": "application/json"}, nil, &doc)
	if err != nil {
		return nil, fmt.Errorf("ArcadeItalia answered %d.", status)
	}
	rows, _ := doc["result"].([]any)
	if len(rows) == 0 {
		return nil, nil
	}
	entry, _ := rows[0].(map[string]any)
	if entry == nil {
		return nil, nil
	}
	pick := func(keys ...string) string {
		for _, key := range keys {
			if text := textOf(entry[key]); text != "" {
				return text
			}
		}
		return ""
	}
	return &Result{
		Source:  "arcadeitalia",
		Title:   pick("short_title", "title"),
		Year:    yearOf(entry["year"]),
		Maker:   textOf(entry["manufacturer"]),
		Genre:   textOf(entry["genre"]),
		Players: intOf(entry["players"]),
		Image: pick("url_image_title", "url_image_ingame", "url_image_marquee",
			"url_image_flyer", "url_icon"),
		Page: textOf(entry["url"]),
	}, nil
}

func lastRunes(text string, count int) string {
	r := []rune(text)
	if len(r) <= count {
		return text
	}
	return string(r[len(r)-count:])
}

func (c *Client) igdbToken(ctx context.Context, creds Credentials) (string, error) {
	if creds.ClientID == "" || creds.ClientSecret == "" {
		return "", errors.New("IGDB needs a Twitch client id and client secret.")
	}
	key := creds.ClientID + ":" + lastRunes(creds.ClientSecret, 4)
	now := time.Now()
	c.mu.Lock()
	if c.token != nil && c.token.key == key && c.token.expires.After(now) {
		value := c.token.value
		c.mu.Unlock()
		return value, nil
	}
	c.mu.Unlock()

	target := c.endpoint(c.IGDBTokenEndpoint, defaultIGDBToken) +
		"?client_id=" + url.QueryEscape(creds.ClientID) +
		"&client_secret=" + url.QueryEscape(creds.ClientSecret) + "&grant_type=client_credentials"
	var doc map[string]any
	status, err := fetchJSON(ctx, c.client(), http.MethodPost, target, nil, nil, &doc)
	if err != nil {
		return "", fmt.Errorf("Twitch answered %d for the IGDB token.", status)
	}
	access, _ := doc["access_token"].(string)
	if access == "" {
		return "", errors.New("Twitch returned no IGDB access token.")
	}
	lifetime := intOf(doc["expires_in"]) - 60
	if intOf(doc["expires_in"]) == 0 {
		lifetime = 3600 - 60
	}
	if lifetime < 60 {
		lifetime = 60
	}
	c.mu.Lock()
	c.token = &cachedToken{key: key, value: access, expires: now.Add(time.Duration(lifetime) * time.Second)}
	c.mu.Unlock()
	return access, nil
}

func (c *Client) igdbRequest(ctx context.Context, endpoint, body string, creds Credentials, out any) error {
	token, err := c.igdbToken(ctx, creds)
	if err != nil {
		return err
	}
	headers := map[string]string{
		"accept":        "application/json",
		"content-type":  "text/plain",
		"client-id":     creds.ClientID,
		"authorization": "Bearer " + token,
	}
	status, err := fetchJSON(ctx, c.client(), http.MethodPost, endpoint, headers, strings.NewReader(body), out)
	if err != nil {
		return fmt.Errorf("IGDB answered %d.", status)
	}
	return nil
}

type igdbCoverRow struct {
	ImageID string `json:"image_id"`
}

type igdbGenre struct {
	Name string `json:"name"`
}

type igdbGame struct {
	ID               any           `json:"id"`
	Name             string        `json:"name"`
	FirstReleaseDate any           `json:"first_release_date"`
	Cover            *igdbCoverRow `json:"cover"`
	Genres           []igdbGenre   `json:"genres"`
	URL              string        `json:"url"`
	RatingCount      any           `json:"rating_count"`
}

func sanitizeQuery(text string) string {
	text = strings.NewReplacer(`"`, " ", `\`, " ").Replace(text)
	return strings.Join(strings.Fields(text), " ")
}

// resolvePlatformID looks a platform's IGDB id up by name once. A nil answer
// means the search is not narrowed by platform.
func (c *Client) resolvePlatformID(ctx context.Context, platformName string, creds Credentials) *int {
	name := strings.TrimSpace(platformName)
	if name == "" || creds.ClientID == "" || creds.ClientSecret == "" {
		return nil
	}
	c.mu.Lock()
	if cached, ok := c.platformIDs[name]; ok {
		c.mu.Unlock()
		return cached
	}
	c.mu.Unlock()

	var rows []struct {
		ID any `json:"id"`
	}
	body := fmt.Sprintf(`search "%s"; fields name; limit 1;`, sanitizeQuery(name))
	var resolved *int
	if err := c.igdbRequest(ctx, c.endpoint(c.IGDBPlatforms, defaultIGDBPlatforms), body, creds, &rows); err == nil && len(rows) > 0 {
		if id := intOf(rows[0].ID); id > 0 {
			resolved = &id
		}
	}
	c.mu.Lock()
	c.platformIDs[name] = resolved
	c.mu.Unlock()
	return resolved
}

func igdbRowToResult(row igdbGame) *Result {
	cover := ""
	if row.Cover != nil && row.Cover.ImageID != "" {
		cover = igdbCover(row.Cover.ImageID)
	}
	year := ""
	if ts := int64Of(row.FirstReleaseDate); ts > 0 {
		// first_release_date is Unix seconds.
		year = fmt.Sprintf("%d", time.Unix(ts, 0).UTC().Year())
	}
	genres := make([]string, 0, len(row.Genres))
	for _, genre := range row.Genres {
		if genre.Name != "" {
			genres = append(genres, genre.Name)
		}
	}
	return &Result{
		Source: "igdb",
		Title:  row.Name,
		Year:   year,
		Genre:  strings.Join(genres, ", "),
		Image:  cover,
		Page:   row.URL,
	}
}

func int64Of(value any) int64 {
	switch v := value.(type) {
	case float64:
		return int64(v)
	case int64:
		return v
	case int:
		return int64(v)
	case json.Number:
		n, _ := v.Int64()
		return n
	case string:
		var n int64
		_, _ = fmt.Sscanf(strings.TrimSpace(v), "%d", &n)
		return n
	default:
		return 0
	}
}

// queryIGDB returns the best-rated covered match for a title.
func (c *Client) queryIGDB(ctx context.Context, name, platformName string, creds Credentials) (*Result, error) {
	platformID := c.resolvePlatformID(ctx, platformName, creds)
	where := ""
	if platformID != nil {
		where = fmt.Sprintf(" where platforms = (%d);", *platformID)
	}
	query := sanitizeQuery(name)
	body := fmt.Sprintf(`search "%s";%s fields name,cover.image_id,first_release_date,rating_count; limit 10;`, query, where)
	var rows []igdbGame
	if err := c.igdbRequest(ctx, c.endpoint(c.IGDBGamesEndpoint, defaultIGDBGames), body, creds, &rows); err != nil {
		return nil, err
	}
	var best *igdbGame
	bestRating := int64(-1)
	for i := range rows {
		row := &rows[i]
		if row.Cover == nil || row.Cover.ImageID == "" {
			continue
		}
		rating := int64Of(row.RatingCount)
		if rating > bestRating {
			bestRating = rating
			best = row
		}
	}
	if best == nil {
		return nil, nil
	}
	return igdbRowToResult(*best), nil
}

// queryDLsite looks one work up by its id.
func (c *Client) queryDLsite(ctx context.Context, workID string) (*Result, error) {
	id := DLsiteWorkID(workID)
	if id == "" {
		return nil, nil
	}
	target := c.endpoint(c.DLsiteEndpoint, defaultDLsiteEndpoint) + "?workno=" + url.QueryEscape(id)
	var doc []any
	status, err := fetchJSON(ctx, c.client(), http.MethodGet, target, map[string]string{"accept": "application/json"}, nil, &doc)
	if err != nil {
		return nil, fmt.Errorf("DLsite answered %d.", status)
	}
	if len(doc) == 0 {
		return nil, nil
	}
	entry, _ := doc[0].(map[string]any)
	if entry == nil || textOf(entry["workno"]) == "" {
		return nil, nil
	}
	genres := make([]string, 0)
	if list, ok := entry["genres"].([]any); ok {
		for _, item := range list {
			if genre, ok := item.(map[string]any); ok {
				if name := textOf(genre["name"]); name != "" {
					genres = append(genres, name)
				}
			}
		}
	}
	site := textOf(entry["site_id"])
	if site == "" {
		site = "maniax"
	}
	title := textOf(entry["work_name"])
	if title == "" {
		title = textOf(entry["product_name"])
	}
	if title == "" {
		title = id
	}
	maker := textOf(entry["maker_name"])
	if maker == "" {
		maker = textOf(entry["brand_name"])
	}
	image := ""
	if main, ok := entry["image_main"].(map[string]any); ok {
		image = textOf(main["url"])
	}
	if image == "" {
		image = textOf(entry["image_thumb"])
	}
	if strings.HasPrefix(image, "//") {
		image = "https:" + image
	}
	return &Result{
		Source: "dlsite",
		Title:  title,
		Year:   yearOf(entry["regist_date"]),
		Maker:  maker,
		Genre:  strings.Join(genres, ", "),
		Image:  image,
		Page:   "https://www.dlsite.com/" + site + "/work/=/product_id/" + textOf(entry["workno"]) + ".html",
	}, nil
}

// Lookup returns the metadata for one game, or nil when there is no match or
// no source to ask. dlsite false leaves a work id unread, as the launcher
// does while the Adult section is shut.
func (c *Client) Lookup(game Game, platform *Platform, creds Credentials, dlsite bool) (*Result, error) {
	if game == (Game{}) {
		return nil, nil
	}
	arcade := platform != nil && platform.Category == "Arcade"
	workID := ""
	if !arcade && dlsite {
		workID = DLsiteWorkID(game.Title + " " + game.File)
	}
	kind := "igdb"
	if arcade {
		kind = "arcade"
	} else if workID != "" {
		kind = "dlsite"
	}
	keyPart := game.ID
	if keyPart == "" {
		keyPart = game.Title
	}
	key := kind + ":" + keyPart
	c.mu.Lock()
	if cached, ok := c.cache[key]; ok {
		c.mu.Unlock()
		return cached, nil
	}
	c.mu.Unlock()

	ctx, cancel := c.context()
	defer cancel()
	var found *Result
	var err error
	if arcade {
		found, err = c.queryArcadeItalia(ctx, RomsetName(game), "en")
	} else if workID != "" {
		found, err = c.queryDLsite(ctx, workID)
	}
	if err != nil {
		return nil, err
	}
	if found == nil && !arcade && creds.ClientID != "" && creds.ClientSecret != "" {
		platformName := ""
		if platform != nil {
			platformName = platform.Name
		}
		found, err = c.queryIGDB(ctx, game.Title, platformName, creds)
		if err != nil {
			return nil, err
		}
	}
	c.mu.Lock()
	c.cache[key] = found
	c.mu.Unlock()
	return found, nil
}

// Search returns the cover candidates the manual scrape window shows.
func (c *Client) Search(name string, platform *Platform, creds Credentials, dlsite bool, limit int) ([]Candidate, error) {
	query := strings.TrimSpace(name)
	if query == "" {
		return []Candidate{}, nil
	}
	if limit <= 0 {
		limit = 20
	}
	ctx, cancel := c.context()
	defer cancel()

	if platform != nil && platform.Category == "Arcade" {
		compact := strings.ToLower(strings.Join(strings.Fields(query), ""))
		target := c.endpoint(c.ArcadeEndpoint, defaultArcadeEndpoint) +
			"?ajax=query_mame_like&lang=en&game_name=" + url.QueryEscape(compact)
		var doc map[string]any
		status, err := fetchJSON(ctx, c.client(), http.MethodGet, target, map[string]string{"accept": "application/json"}, nil, &doc)
		if err != nil {
			return nil, fmt.Errorf("ArcadeItalia answered %d.", status)
		}
		rows, _ := doc["result"].([]any)
		out := make([]Candidate, 0, len(rows))
		for _, item := range rows {
			if len(out) >= limit {
				break
			}
			entry, ok := item.(map[string]any)
			if !ok {
				continue
			}
			title := textOf(entry["short_title"])
			if title == "" {
				title = textOf(entry["title"])
			}
			if title == "" {
				title = textOf(entry["game_name"])
			}
			out = append(out, Candidate{
				Source: "arcadeitalia",
				Ref:    textOf(entry["game_name"]),
				Title:  title,
				Year:   yearOf(entry["year"]),
				Maker:  textOf(entry["manufacturer"]),
				Page:   textOf(entry["url"]),
			})
		}
		return out, nil
	}

	if dlsite {
		if workID := DLsiteWorkID(query); workID != "" {
			work, err := c.queryDLsite(ctx, workID)
			if err != nil {
				return nil, err
			}
			if work == nil {
				return []Candidate{}, nil
			}
			return []Candidate{{
				Source: "dlsite", Ref: workID, Title: work.Title, Year: work.Year,
				Maker: work.Maker, Genre: work.Genre, Image: work.Image, Page: work.Page,
			}}, nil
		}
	}

	if creds.ClientID == "" || creds.ClientSecret == "" {
		return nil, errors.New("Enter your IGDB Client ID and Secret first.")
	}
	body := fmt.Sprintf(`search "%s"; fields name,cover.image_id,first_release_date,rating_count; limit %d;`, sanitizeQuery(query), limit)
	var rows []igdbGame
	if err := c.igdbRequest(ctx, c.endpoint(c.IGDBGamesEndpoint, defaultIGDBGames), body, creds, &rows); err != nil {
		if status := httpStatusOf(err); status != 0 {
			return nil, fmt.Errorf("IGDB rejected the request (HTTP %d). Check the Client ID and Secret.", status)
		}
		if isTimeout(err) {
			return nil, errors.New("The IGDB lookup timed out. Please try again.")
		}
		return nil, errors.New("Couldn't connect to IGDB. Check your internet connection and try again.")
	}
	out := make([]Candidate, 0, len(rows))
	for _, row := range rows {
		if len(out) >= limit {
			break
		}
		if row.Cover == nil || row.Cover.ImageID == "" {
			continue
		}
		meta := igdbRowToResult(row)
		out = append(out, Candidate{
			Source: "igdb", Ref: row.Cover.ImageID, Title: meta.Title, Year: meta.Year,
			Image: igdbThumb(row.Cover.ImageID), Page: meta.Page,
		})
	}
	return out, nil
}

var answeredStatus = regexp.MustCompile(`answered (\d{3})`)

func httpStatusOf(err error) int {
	if err == nil {
		return 0
	}
	match := answeredStatus.FindStringSubmatch(err.Error())
	if match == nil {
		return 0
	}
	code, scanErr := strconv.Atoi(match[1])
	if scanErr != nil {
		return 0
	}
	return code
}

func isTimeout(err error) bool {
	if errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	var netErr interface{ Timeout() bool }
	return errors.As(err, &netErr) && netErr.Timeout()
}

// ResolveCandidate turns one picked scrape row into the full metadata to
// store on the game.
func (c *Client) ResolveCandidate(candidate map[string]any) (*Result, error) {
	if candidate == nil {
		return nil, errors.New("No candidate was chosen.")
	}
	source := textOf(candidate["source"])
	ref := textOf(candidate["ref"])
	title := textOf(candidate["title"])
	year := yearOf(candidate["year"])
	maker := textOf(candidate["maker"])
	genre := textOf(candidate["genre"])
	image := textOf(candidate["image"])
	page := textOf(candidate["page"])

	switch source {
	case "arcadeitalia":
		if ref == "" {
			return nil, errors.New("That arcade candidate has no romset name.")
		}
		ctx, cancel := c.context()
		defer cancel()
		found, err := c.queryArcadeItalia(ctx, ref, "en")
		if err != nil {
			return nil, err
		}
		if found != nil {
			return found, nil
		}
		if title == "" {
			title = ref
		}
		return &Result{Source: "arcadeitalia", Title: title, Year: year, Maker: maker, Image: image, Page: page}, nil
	case "dlsite":
		return &Result{Source: "dlsite", Title: title, Year: year, Maker: maker, Genre: genre, Image: image, Page: page}, nil
	case "igdb":
		if ref != "" {
			image = igdbCover(ref)
		}
		return &Result{Source: "igdb", Title: title, Year: year, Maker: maker, Genre: genre, Image: image, Page: page}, nil
	}
	return nil, fmt.Errorf("%q is not a scrape source.", source)
}
