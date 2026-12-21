// Package media holds the Media Center library and the state of the film
// player. It is the Go port of electron/media.js and the film side of
// electron/player.js: the folders the user picked, the films found inside
// them, and the one film the player has open.
//
// The scan walks each folder three levels down and stops at a few thousand
// files, so a folder that holds a whole drive cannot hold the launcher for
// minutes. The result is kept in memory until the user asks for another scan
// or changes the folders.
package media

import (
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"unicode"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// FileName is the library store inside the profile folder.
const FileName = "media.json"

const (
	// Deep enough for Films/2024/Title.mkv and Shows/Season 1/Episode.mkv,
	// and no deeper.
	maxDepth = 3
	maxItems = 3000
	// Anything under this is a test clip or a trailer, not a film.
	minBytes = 5 * 1024 * 1024
)

// videoExt is the set of file extensions the Media Center lists.
var videoExt = map[string]bool{
	".mp4": true, ".mkv": true, ".webm": true, ".mov": true, ".m4v": true,
	".avi": true, ".wmv": true, ".mpg": true, ".mpeg": true, ".ts": true,
	".m2ts": true, ".flv": true, ".ogv": true,
}

// skipDirs are never entered, even at the top level.
var skipDirs = map[string]bool{
	"node_modules":              true,
	"$RECYCLE.BIN":              true,
	"System Volume Information": true,
}

// wsChars is the whitespace set the JavaScript rule in
// src/shared/media-title.js calls \s: ASCII whitespace, the Unicode space
// separators and BOM. Go's \s is ASCII only, so the rule spells it out.
const wsChars = `\t\n\v\f\r\p{Z}\x{FEFF}`

var (
	// titleTag is the one rule for a film's name, shared with
	// src/shared/media-title.js.
	titleTag = regexp.MustCompile(`(?i)(?:^|[._` + wsChars + `-])(?:2160p|1080p|1080i|720p|576p|480p|4k|uhd|x264|x265|h264|h265|hevc|av1|webrip|web[- ]?dl|web|bluray|blu[- ]?ray|brrip|bdrip|dvdrip|hdtv|remux|proper|repack|extended|aac|ac3|dts|ddp?5|truehd|atmos)(?:$|[._` + wsChars + `-])`)
	fileExt  = regexp.MustCompile(`\.[^.]+$`)
	dots     = regexp.MustCompile(`[._]+`)
	spaces   = regexp.MustCompile(`[` + wsChars + `]+`)
)

// Item is one film on the Media tab.
type Item struct {
	ID     string `json:"id"`
	Path   string `json:"path"`
	Title  string `json:"title"`
	Folder string `json:"folder"`
	Ext    string `json:"ext"`
	Size   int64  `json:"size"`
	Mtime  int64  `json:"mtime"`
}

// Library is the library as the launcher and the phone draw it: the folders
// the user picked, and the films found in them.
type Library struct {
	Folders []string `json:"folders"`
	Items   []Item   `json:"items"`
}

// Service owns media.json and the in-memory scan result.
type Service struct {
	d     *deps.Deps
	mu    sync.Mutex
	cache *Library
}

// New returns the media library service for the given platform dependencies.
func New(d *deps.Deps) *Service {
	if d == nil {
		d = &deps.Deps{}
	}
	return &Service{d: d}
}

// File returns the path of media.json in the profile folder.
func (s *Service) File() string {
	if s.d == nil || s.d.ProfileDir == "" {
		return FileName
	}
	return filepath.Join(s.d.ProfileDir, FileName)
}

// Read returns the library, scanning the saved folders on the first call.
func (s *Service) Read() Library {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readLocked()
}

func (s *Service) readLocked() Library {
	if s.cache != nil {
		return cloneLibrary(*s.cache)
	}
	folders := s.savedFolders()
	lib := Library{Folders: folders, Items: s.scan(folders)}
	s.cache = &lib
	return cloneLibrary(lib)
}

// Rescan reads the folders again without changing media.json.
func (s *Service) Rescan() Library {
	s.mu.Lock()
	defer s.mu.Unlock()
	var folders []string
	if s.cache != nil {
		folders = append([]string{}, s.cache.Folders...)
	} else {
		folders = s.savedFolders()
	}
	items := s.scan(folders)
	s.cache = &Library{Folders: folders, Items: items}
	return cloneLibrary(*s.cache)
}

// Add resolves the folders, adds any that are new, saves media.json and scans.
func (s *Service) Add(folders []string) Library {
	s.mu.Lock()
	defer s.mu.Unlock()
	current := s.readLocked()
	next := append([]string{}, current.Folders...)
	for _, raw := range folders {
		resolved := resolveFolder(raw)
		if resolved == "" || containsPath(next, resolved) {
			continue
		}
		next = append(next, resolved)
	}
	return s.saveLocked(next)
}

// AddPicked shows the Media folders picker and adds the chosen folders. When
// the user cancels, the current library is returned unchanged.
func (s *Service) AddPicked() Library {
	var picked []string
	if s.d != nil {
		if s.d.PickFolders != nil {
			folders, ok := s.d.PickFolders("Media folders", "Add", "")
			if ok {
				picked = folders
			}
		} else if s.d.PickFolder != nil {
			folder, ok := s.d.PickFolder("Media folders", "Add", "")
			if ok && folder != "" {
				picked = []string{folder}
			}
		}
	}
	filtered := make([]string, 0, len(picked))
	for _, folder := range picked {
		if strings.TrimSpace(folder) != "" {
			filtered = append(filtered, folder)
		}
	}
	if len(filtered) == 0 {
		return s.Read()
	}
	return s.Add(filtered)
}

// Remove drops one folder, saves media.json and scans the remaining folders.
func (s *Service) Remove(folder string) Library {
	s.mu.Lock()
	defer s.mu.Unlock()
	current := s.readLocked()
	resolved := resolveFolder(folder)
	next := make([]string, 0, len(current.Folders))
	for _, known := range current.Folders {
		if resolved != "" && samePath(known, resolved) {
			continue
		}
		next = append(next, known)
	}
	return s.saveLocked(next)
}

// Find returns the library item for a film path.
func (s *Service) Find(file string) (Item, bool) {
	resolved := resolveFolder(file)
	if resolved == "" {
		return Item{}, false
	}
	lib := s.Read()
	for _, item := range lib.Items {
		if samePath(item.Path, resolved) {
			return item, true
		}
	}
	return Item{}, false
}

func (s *Service) saveLocked(folders []string) Library {
	if folders == nil {
		folders = []string{}
	}
	_ = storefile.WriteJSON(s.File(), map[string]any{"folders": folders}, true)
	items := s.scan(folders)
	s.cache = &Library{Folders: folders, Items: items}
	return cloneLibrary(*s.cache)
}

func (s *Service) savedFolders() []string {
	raw := storefile.ReadJSON(s.File(), map[string]any{})
	out := []string{}
	payload, ok := raw.(map[string]any)
	if !ok {
		return out
	}
	rows, ok := payload["folders"].([]any)
	if !ok {
		return out
	}
	for _, row := range rows {
		folder, ok := row.(string)
		if ok && folder != "" {
			out = append(out, folder)
		}
	}
	return out
}

func (s *Service) scan(folders []string) []Item {
	items := make([]Item, 0)
	for _, folder := range folders {
		if len(items) >= maxItems {
			break
		}
		s.walk(folder, 0, &items)
	}
	sort.SliceStable(items, func(i, j int) bool {
		return compareTitles(items[i].Title, items[j].Title) < 0
	})
	return items
}

func (s *Service) walk(root string, depth int, out *[]Item) {
	if len(*out) >= maxItems || depth > maxDepth {
		return
	}
	entries, err := os.ReadDir(root)
	if err != nil {
		// a folder that cannot be read is skipped, not fatal
		return
	}
	for _, entry := range entries {
		if len(*out) >= maxItems {
			return
		}
		full := filepath.Join(root, entry.Name())
		if entry.IsDir() {
			if strings.HasPrefix(entry.Name(), ".") || skipDirs[entry.Name()] {
				continue
			}
			s.walk(full, depth+1, out)
			continue
		}
		if !entry.Type().IsRegular() {
			continue
		}
		ext := strings.ToLower(filepath.Ext(entry.Name()))
		if !videoExt[ext] {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		if info.Size() < minBytes {
			continue
		}
		*out = append(*out, Item{
			ID:     full,
			Path:   full,
			Title:  TitleOf(full),
			Folder: root,
			Ext:    strings.TrimPrefix(ext, "."),
			Size:   info.Size(),
			Mtime:  info.ModTime().UnixMilli(),
		})
	}
}

// TitleOf is the title of a film from its path: its own words, without the
// quality tags after them. It matches src/shared/media-title.js, including
// the whitespace it trims.
func TitleOf(file string) string {
	cut := file
	if index := strings.LastIndexAny(cut, `/\`); index >= 0 {
		cut = cut[index+1:]
	}
	base := fileExt.ReplaceAllString(cut, "")
	words := strings.TrimFunc(spaces.ReplaceAllString(dots.ReplaceAllString(base, " "), " "), isTitleSpace)
	title := words
	if loc := titleTag.FindStringIndex(words); loc != nil && loc[0] > 0 {
		title = strings.TrimFunc(words[:loc[0]], isTitleSpace)
	}
	title = strings.TrimRightFunc(title, func(r rune) bool {
		return isTitleSpace(r) || r == '-' || r == '–'
	})
	if title == "" {
		title = base
	}
	if title == "" {
		title = "Film"
	}
	return title
}

// isTitleSpace matches the whitespace set the JavaScript rule calls \s: ASCII
// whitespace, the Unicode space separators, the line and paragraph separators
// and BOM. Go's unicode.IsSpace also counts NEL, which JavaScript does not.
func isTitleSpace(r rune) bool {
	if r >= 0x09 && r <= 0x0d {
		return true
	}
	if r == ' ' || r == '\uFEFF' || r == '\u2028' || r == '\u2029' {
		return true
	}
	return unicode.Is(unicode.Zs, r)
}

func resolveFolder(folder string) string {
	folder = strings.TrimSpace(folder)
	if folder == "" {
		return ""
	}
	abs, err := filepath.Abs(folder)
	if err != nil {
		return filepath.Clean(folder)
	}
	return filepath.Clean(abs)
}

func samePath(a, b string) bool {
	a, b = filepath.Clean(a), filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

func containsPath(folders []string, want string) bool {
	for _, known := range folders {
		if samePath(known, want) {
			return true
		}
	}
	return false
}

func cloneLibrary(lib Library) Library {
	return Library{
		Folders: append([]string{}, lib.Folders...),
		Items:   append([]Item{}, lib.Items...),
	}
}

// accentBase maps a lower-case Latin letter with a diacritic to its base, so
// titles sort as localeCompare with sensitivity "base" does.
var accentBase = func() map[rune]rune {
	groups := map[rune]string{
		'a': "àáâãäåāăąạảấầẩẫậắằẳẵặ",
		'c': "çćĉċč",
		'd': "ď",
		'e': "èéêëēĕėęěẹẻẽếềểễệ",
		'g': "ğĝġģ",
		'h': "ĥħ",
		'i': "ìíîïĩīĭįıịỉ",
		'j': "ĵ",
		'k': "ķ",
		'l': "ĺļľŀł",
		'n': "ñńņňŉ",
		'o': "òóôõöøōŏőọỏốồổỗộơớờởỡợ",
		'r': "ŕŗř",
		's': "śŝşš",
		't': "ţťŧ",
		'u': "ùúûüũūŭůűųụủứừửữự",
		'w': "ŵ",
		'y': "ýÿŷỵỷỹ",
		'z': "źżž",
	}
	out := make(map[rune]rune)
	for base, letters := range groups {
		for _, r := range letters {
			out[r] = base
		}
	}
	return out
}()

// foldTitle prepares a title for comparison: lower case, accents folded to
// their base letter, combining marks dropped and ligatures expanded.
func foldTitle(s string) []rune {
	out := make([]rune, 0, len(s))
	for _, r := range s {
		if unicode.Is(unicode.Mn, r) {
			continue
		}
		r = unicode.ToLower(r)
		switch r {
		case 'æ':
			out = append(out, 'a', 'e')
			continue
		case 'œ':
			out = append(out, 'o', 'e')
			continue
		case 'ß':
			out = append(out, 's', 's')
			continue
		case 'ð', 'đ':
			r = 'd'
		case 'þ':
			out = append(out, 't', 'h')
			continue
		}
		if base, ok := accentBase[r]; ok {
			r = base
		}
		out = append(out, r)
	}
	return out
}

// compareTitles orders titles A to Z, ignoring case and accents, with digit
// runs compared as numbers so 2 reads before 10, as localeCompare with
// numeric and base sensitivity does.
func compareTitles(a, b string) int {
	left, right := foldTitle(a), foldTitle(b)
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
