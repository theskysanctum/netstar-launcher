package media

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

func writeSparse(t *testing.T, path string, size int64) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", path, err)
	}
	f, err := os.Create(path)
	if err != nil {
		t.Fatalf("create %s: %v", path, err)
	}
	if err := f.Truncate(size); err != nil {
		f.Close()
		t.Fatalf("truncate %s: %v", path, err)
	}
	if err := f.Close(); err != nil {
		t.Fatalf("close %s: %v", path, err)
	}
}

func TestTitleOfMatchesSharedRule(t *testing.T) {
	cases := map[string]string{
		`C:\Films\Sintel.2010.720p.BluRay.x264.mkv`: "Sintel 2010",
		`/films/My_Movie.1080p.WEB-DL.mp4`:          "My Movie",
		`The_Last.Starfighter.2160p.UHD.mkv`:        "The Last Starfighter",
		`Shows/Show.Name.S01E01.720p.HDTV.mkv`:      "Show Name S01E01",
		`Dune–Part.Two.2024.1080p.mkv`:              "Dune–Part Two 2024",
		`Some-Film-1080p.mkv`:                       "Some-Film",
		`Arrival.mkv`:                               "Arrival",
		`720p.mkv`:                                  "720p",
		`Movie.2020.1080p.WEB-DL.DDP5.1.H.264.mkv`:  "Movie 2020",
		`Film.1080p.mkv`:                            "Film",
		`Trailing.1080p.mkv`:                        "Trailing",
		`/`:                                         "Film",
		``:                                          "Film",
		`C:\Films\A   B..C.mkv`:                     "A B C",
		`C:\Films\No.Tags.Here.mov`:                 "No Tags Here",
		`C:\Films\Title – 1080p.mkv`:                "Title",
		`C:\Films\Title.1080p.Extended.REPACK.x265-GRP.mkv`: "Title",
		`C:\Films\Something.BluRay.mkv`:                     "Something",
		`C:\Films\The_Show_4K_HDR.mkv`:                      "The Show",
		"C:\\Films\\Title\u00a01080p.mkv":                   "Title",
		"C:\\Films\\Film\u20031080p.mkv":                    "Film",
		"C:\\Films\\Title\u30001080p.mkv":                   "Title",
		"C:\\Films\\A\u00a0\u00a0B.mkv":                     "A B",
		"C:\\Films\\Title\ufeff.mkv":                        "Title",
		"C:\\Films\\Title\u0085.mkv":                        "Title\u0085",
		"C:\\Films\\A\u2028B.mkv":                           "A B",
		"C:\\Films\\Amélie.2001.1080p.mkv":                  "Amélie 2001",
		"C:\\Films\\Ångström.720p.mkv":                      "Ångström",
		"C:\\Films\\L'Été.1080p.mkv":                        "L'Été",
		"C:\\Films\\Café\u00a01080p.mkv":                    "Café",
		"C:\\Films\\Über\u20031080p.mkv":                    "Über",
		"C:\\Films\\Cafe\u0301.1080p.mkv":                   "Cafe\u0301",
	}
	for input, want := range cases {
		if got := TitleOf(input); got != want {
			t.Errorf("TitleOf(%q) = %q, want %q", input, got, want)
		}
	}
}

func newTestService(t *testing.T) (*Service, *deps.Deps, string) {
	t.Helper()
	profile := filepath.Join(t.TempDir(), "netstar-shell")
	if err := os.MkdirAll(profile, 0o755); err != nil {
		t.Fatal(err)
	}
	d := &deps.Deps{ProfileDir: profile}
	return New(d), d, profile
}

func TestScanFiltersDepthAndOrder(t *testing.T) {
	s, _, _ := newTestService(t)
	root := filepath.Join(t.TempDir(), "Films")
	big := int64(minBytes + 1)
	writeSparse(t, filepath.Join(root, "Good.2010.720p.mkv"), big)
	writeSparse(t, filepath.Join(root, "upper.MKV"), big)
	writeSparse(t, filepath.Join(root, "Season 1", "Ep2.mp4"), big)
	writeSparse(t, filepath.Join(root, "Season 1", "Ep10.mp4"), big)
	writeSparse(t, filepath.Join(root, "A", "B", "C", "Deep.mkv"), big)
	writeSparse(t, filepath.Join(root, "A", "B", "C", "D", "TooDeep.mkv"), big)
	writeSparse(t, filepath.Join(root, ".hidden", "Secret.mkv"), big)
	writeSparse(t, filepath.Join(root, "node_modules", "Mod.mp4"), big)
	writeSparse(t, filepath.Join(root, "Tiny.mp4"), 1024*1024)
	writeSparse(t, filepath.Join(root, "Notes.txt"), big)

	lib := s.Add([]string{root, root})
	if len(lib.Folders) != 1 || !samePath(lib.Folders[0], root) {
		t.Fatalf("folders = %v, want [%s]", lib.Folders, root)
	}
	titles := make([]string, 0, len(lib.Items))
	for _, item := range lib.Items {
		titles = append(titles, item.Title)
	}
	want := []string{"Deep", "Ep2", "Ep10", "Good 2010", "upper"}
	if strings.Join(titles, "|") != strings.Join(want, "|") {
		t.Fatalf("titles = %v, want %v", titles, want)
	}
	for _, item := range lib.Items {
		if item.ID != item.Path || item.Title == "" || item.Folder == "" || item.Size < minBytes || item.Mtime <= 0 {
			t.Fatalf("bad item: %#v", item)
		}
		if item.Ext != strings.ToLower(item.Ext) || item.Ext == "" {
			t.Fatalf("bad ext: %#v", item)
		}
	}
}

func TestStoreAddRemoveRescanAndPicker(t *testing.T) {
	s, d, profile := newTestService(t)
	root := filepath.Join(t.TempDir(), "Films")
	writeSparse(t, filepath.Join(root, "First.mkv"), minBytes)
	other := filepath.Join(t.TempDir(), "Shows")
	writeSparse(t, filepath.Join(other, "Second.mp4"), minBytes)

	// An empty profile reads as empty lists, not null.
	empty := s.Read()
	if empty.Folders == nil || empty.Items == nil || len(empty.Folders) != 0 || len(empty.Items) != 0 {
		t.Fatalf("empty library = %#v", empty)
	}

	lib := s.Add([]string{root, root})
	if len(lib.Folders) != 1 || len(lib.Items) != 1 || lib.Items[0].Title != "First" {
		t.Fatalf("after add = %#v", lib)
	}
	raw, err := os.ReadFile(filepath.Join(profile, FileName))
	if err != nil {
		t.Fatalf("read media.json: %v", err)
	}
	var saved struct {
		Folders []string `json:"folders"`
	}
	if err := json.Unmarshal(raw, &saved); err != nil || len(saved.Folders) != 1 || !samePath(saved.Folders[0], root) {
		t.Fatalf("media.json = %s (%v)", raw, err)
	}

	// A new file shows on Rescan, not on the cached Read.
	writeSparse(t, filepath.Join(root, "Later.mkv"), minBytes)
	if cached := s.Read(); len(cached.Items) != 1 {
		t.Fatalf("cached read changed without rescan: %#v", cached)
	}
	if rescanned := s.Rescan(); len(rescanned.Items) != 2 {
		t.Fatalf("rescan = %#v", rescanned)
	}

	// The picker adds the chosen folders; cancelling keeps the library.
	d.PickFolders = func(title, button, start string) ([]string, bool) {
		if title != "Media folders" || button != "Add" {
			t.Fatalf("picker labels = %q / %q", title, button)
		}
		return []string{other}, true
	}
	added := s.AddPicked()
	if len(added.Folders) != 2 || len(added.Items) != 3 {
		t.Fatalf("AddPicked = %#v", added)
	}
	d.PickFolders = func(string, string, string) ([]string, bool) { return nil, false }
	cancelled := s.AddPicked()
	if len(cancelled.Folders) != 2 || len(cancelled.Items) != 3 {
		t.Fatalf("cancelled AddPicked = %#v", cancelled)
	}
	// The single-folder picker is the fallback when no multi-folder picker is set.
	d.PickFolders = nil
	d.PickFolder = func(string, string, string) (string, bool) { return other, true }
	if single := s.AddPicked(); len(single.Folders) != 2 {
		t.Fatalf("fallback AddPicked = %#v", single)
	}

	// Find uses the clean absolute path.
	if item, ok := s.Find(filepath.Join(root, "First.mkv")); !ok || item.Title != "First" {
		t.Fatalf("Find = %#v, %v", item, ok)
	}
	if _, ok := s.Find(filepath.Join(root, "Missing.mkv")); ok {
		t.Fatal("Find found a missing file")
	}

	removed := s.Remove(root)
	if len(removed.Folders) != 1 || !samePath(removed.Folders[0], other) || len(removed.Items) != 1 || removed.Items[0].Title != "Second" {
		t.Fatalf("after remove = %#v", removed)
	}

	// A service made with no picker still returns the library when Add is pressed.
	noPicker, _, _ := newTestService(t)
	if got := noPicker.AddPicked(); len(got.Folders) != 0 || got.Folders == nil {
		t.Fatalf("no-picker AddPicked = %#v", got)
	}
}

func TestPlayerStateAndTokens(t *testing.T) {
	p := NewPlayer()
	if current := p.Current(); current != (Film{}) {
		t.Fatalf("empty current = %#v", current)
	}
	if now := p.NowPlaying(); now["idle"] != true || now["title"] != "" {
		t.Fatalf("empty now playing = %#v", now)
	}
	if _, ok := p.File(""); ok {
		t.Fatal("empty token must not resolve")
	}
	first := p.Open(`C:\Films\First.mkv`, "First")
	if !strings.HasPrefix(first.Src, "/media/film/") || first.File == "" || first.Title != "First" {
		t.Fatalf("first film = %#v", first)
	}
	token := strings.TrimPrefix(first.Src, "/media/film/")
	if got, ok := p.File(token); !ok || got != first.File {
		t.Fatalf("File(token) = %q, %v", got, ok)
	}
	if _, ok := p.File(token + "x"); ok {
		t.Fatal("wrong token must not resolve")
	}
	if current := p.Current(); current != first {
		t.Fatalf("Current = %#v, want %#v", current, first)
	}

	p.SetState(true, false)
	now := p.NowPlaying()
	if now["idle"] != false || now["status"] != "Playing" || now["title"] != "First" {
		t.Fatalf("playing now playing = %#v", now)
	}

	second := p.Open(`C:\Films\Second.mkv`, "Second")
	if second.Src == first.Src {
		t.Fatal("a new film must get a new token")
	}
	if _, ok := p.File(token); ok {
		t.Fatal("old token must stop working after a new open")
	}
	if current := p.Current(); current != second {
		t.Fatalf("Current after second open = %#v, want %#v", current, second)
	}

	p.Close()
	if p.Current() != (Film{}) {
		t.Fatalf("after close: current=%#v", p.Current())
	}
	if _, ok := p.File(strings.TrimPrefix(second.Src, "/media/film/")); ok {
		t.Fatal("token must stop working after close")
	}
	p.Close()
}

func TestCompareTitlesFoldsAccentsAndNumbers(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"Élite", "Elite", 0},
		{"Ångström", "Angstrom", 0},
		{"Český", "Cesky", 0},
		{"Über", "Uber", 0},
		{"Ñandú", "Nandu", 0},
		{"Cafe\u0301", "Cafe", 0},
		{"Łódź", "Lodz", 0},
		{"Æon", "Aeon", 0},
		{"Straße", "Strasse", 0},
		{"Élite 2", "Elite 10", -1},
		{"Élite 10", "Elite 2", 1},
	}
	for _, tc := range cases {
		if got := compareTitles(tc.a, tc.b); got != tc.want {
			t.Errorf("compareTitles(%q, %q) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
		if got := compareTitles(tc.b, tc.a); got != -tc.want {
			t.Errorf("compareTitles(%q, %q) = %d, want %d", tc.b, tc.a, got, -tc.want)
		}
	}
}

func TestPlayerNowPlayingAndFrame(t *testing.T) {
	p := NewPlayer()
	if idle := p.NowPlaying(); idle["idle"] != true || idle["title"] != "" || idle["app"] != "" {
		t.Fatalf("idle now playing = %#v", idle)
	}
	if kind, data := p.Artwork(); kind != "" || len(data) != 0 {
		t.Fatalf("empty artwork = %q %v", kind, data)
	}

	p.Open(`C:\Films\First.mkv`, "First")
	now := p.NowPlaying()
	if now["idle"] != false || now["title"] != "First" || now["app"] != "NetStar Launcher" || now["status"] != "Paused" || now["artKey"] != "" {
		t.Fatalf("paused now playing = %#v", now)
	}
	p.SetState(true, false)
	if got := p.NowPlaying(); got["status"] != "Playing" {
		t.Fatalf("playing now playing = %#v", got)
	}

	frame := []byte{0xff, 0xd8, 0xff, 0xd9}
	p.SetFrame(frame)
	kind, data := p.Artwork()
	if kind != "image/jpeg" || string(data) != string(frame) {
		t.Fatalf("artwork = %q %v", kind, data)
	}
	key, _ := p.NowPlaying()["artKey"].(string)
	if len(key) != 12 {
		t.Fatalf("artKey = %q, want 12 hex chars", key)
	}
	p.SetFrame([]byte{0xff, 0xd8, 0x00, 0xd9})
	if got := p.NowPlaying(); got["artKey"] == key || got["artKey"] == "" {
		t.Fatalf("artKey did not change with the picture: %#v", got)
	}

	p.SetState(false, true)
	if got := p.NowPlaying(); got["status"] != "Ended" {
		t.Fatalf("ended now playing = %#v", got)
	}
	p.Close()
	if got := p.NowPlaying(); got["idle"] != true {
		t.Fatalf("after close now playing = %#v", got)
	}
	if _, data := p.Artwork(); len(data) != 0 {
		t.Fatal("frame must be cleared on close")
	}
	p.SetFrame(frame)
	if _, data := p.Artwork(); len(data) != 0 {
		t.Fatal("a closed player must not take a frame")
	}
	p.Open(`C:\Films\Second.mkv`, "Second")
	if _, data := p.Artwork(); len(data) != 0 {
		t.Fatal("a new film must not show the old frame")
	}
}

func TestPlayerOpenFailsWithoutEntropy(t *testing.T) {
	original := readRandom
	readRandom = func([]byte) (int, error) { return 0, errors.New("no entropy") }
	defer func() { readRandom = original }()

	p := NewPlayer()
	p.Open(`C:\Films\First.mkv`, "First")
	if film := p.Open(`C:\Films\Second.mkv`, "Second"); film != (Film{}) {
		t.Fatalf("Open without entropy = %#v, want empty film", film)
	}
	if p.Current() != (Film{}) || p.NowPlaying()["idle"] != true {
		t.Fatalf("player must stay empty without a token: current=%#v now=%#v", p.Current(), p.NowPlaying())
	}
	if got := p.NowPlaying(); got["idle"] != true {
		t.Fatalf("now playing after failed open = %#v", got)
	}
}
