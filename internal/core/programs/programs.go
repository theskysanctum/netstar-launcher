// Package programs keeps the launcher's Native applications: the installer's
// permanent tiles, the NetStar family tiles and the programs the user adds by
// hand (programs.json in the profile folder). It ports electron/programs.js,
// electron/netstar-programs.js and electron/required-apps.js.
//
// Icons come from a mark shipped with the launcher (assets/apps, embedded
// here), the PNG cache in <profile>/program-icons/, and Windows' own file
// icon reader for a program whose icon is not cached yet.
package programs

import (
	"crypto/rand"
	"embed"
	"encoding/base64"
	"encoding/hex"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"unicode"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/extensions"
	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

//go:embed data/git.svg
var appIcons embed.FS

// Service is the programs service behind the shell.
type Service struct {
	d *deps.Deps

	// baseDir overrides the launcher's own app folder in tests. Empty means
	// the folder that holds the running executable.
	baseDir string

	mu        sync.Mutex
	iconCache map[string]string
}

// New returns the programs service.
func New(d *deps.Deps) *Service {
	if d == nil {
		d = &deps.Deps{}
	}
	return &Service{d: d, iconCache: map[string]string{}}
}

// storedProgram is one user-added program in programs.json.
type storedProgram struct {
	ID       string
	Name     string
	Target   string
	Icon     string
	Category string
}

var appCategories = map[string]bool{
	"work": true, "communication": true, "media": true, "creative": true,
	"development": true, "ai": true, "learning": true, "utilities": true,
	"internet": true, "other": true,
}

func cleanAppCategory(value any) string {
	text := strings.ToLower(strings.TrimSpace(asString(value)))
	if appCategories[text] {
		return text
	}
	return "other"
}

func asString(value any) string {
	if s, ok := value.(string); ok {
		return s
	}
	return ""
}

func cleanIcon(value any) string {
	icon := asString(value)
	if icon == "" || len(icon) > 500000 {
		return ""
	}
	lower := strings.ToLower(icon)
	for _, prefix := range []string{
		"data:image/png;base64,",
		"data:image/jpeg;base64,",
		"data:image/jpg;base64,",
		"data:image/webp;base64,",
		"data:image/gif;base64,",
		"data:image/bmp;base64,",
		"data:image/x-icon;base64,",
		"data:image/vnd.microsoft.icon;base64,",
	} {
		if strings.HasPrefix(lower, prefix) {
			return icon
		}
	}
	return ""
}

func (s *Service) storePath() string {
	return filepath.Join(s.d.ProfileDir, "programs.json")
}

func (s *Service) iconDir() string {
	return filepath.Join(s.d.ProfileDir, "program-icons")
}

func (s *Service) iconFile(id string) string {
	return filepath.Join(s.iconDir(), id+".png")
}

// bundledIcon returns the mark shipped with the launcher for a program id, as
// a data URL. Only git ships a mark in assets/apps.
func bundledIcon(id string) string {
	switch id {
	case "git":
		data, err := appIcons.ReadFile("data/git.svg")
		if err == nil && len(data) > 0 {
			return "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString(data)
		}
	}
	return ""
}

// iconBase64 reads the cached PNG icon as a base64 string, or "". A program
// with no cached icon gets one from its file through the Windows shell icon
// reader, then keeps that PNG in program-icons/ for the next start.
func (s *Service) iconBase64(id, target string) string {
	if known, ok := s.iconCache[id]; ok {
		return known
	}
	data, err := os.ReadFile(s.iconFile(id))
	if (err != nil || len(data) == 0) && target != "" && s.d.ExtractIcon != nil {
		if png, extractErr := s.d.ExtractIcon(target); extractErr == nil && len(png) > 0 {
			if os.MkdirAll(s.iconDir(), 0o755) == nil {
				_ = os.WriteFile(s.iconFile(id), png, 0o644)
			}
			data = png
		}
	}
	base64Text := ""
	if len(data) > 0 {
		base64Text = base64.StdEncoding.EncodeToString(data)
	}
	s.iconCache[id] = base64Text
	return base64Text
}

func (s *Service) clearIconCache(id string) {
	delete(s.iconCache, id)
	_ = os.Remove(s.iconFile(id))
}

func sameTarget(a, b string) bool {
	if a == "" || b == "" {
		return false
	}
	left := filepath.Clean(a)
	right := filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(left, right)
	}
	return left == right
}

func targetExists(target string) bool {
	if target == "" {
		return false
	}
	_, err := os.Stat(target)
	return err == nil
}

// executableFor returns the program a .lnk shortcut points at when the
// platform can read shortcuts; otherwise the shortcut file itself is used.
func (s *Service) executableFor(target string) string {
	if s.d.ResolveShortcut != nil {
		if resolved := s.d.ResolveShortcut(target); resolved != "" {
			return resolved
		}
	}
	return target
}

// compareNames orders names the way localeCompare does in the Electron build:
// case-insensitive, A to Z, with runs of digits compared as numbers.
func compareNames(a, b string) int {
	ar := []rune(strings.ToLower(a))
	br := []rune(strings.ToLower(b))
	i, j := 0, 0
	for i < len(ar) && j < len(br) {
		if unicode.IsDigit(ar[i]) && unicode.IsDigit(br[j]) {
			si, sj := i, j
			for i < len(ar) && unicode.IsDigit(ar[i]) {
				i++
			}
			for j < len(br) && unicode.IsDigit(br[j]) {
				j++
			}
			na := strings.TrimLeft(string(ar[si:i]), "0")
			nb := strings.TrimLeft(string(br[sj:j]), "0")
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
		if ar[i] != br[j] {
			if ar[i] < br[j] {
				return -1
			}
			return 1
		}
		i++
		j++
	}
	switch {
	case i < len(ar):
		return 1
	case j < len(br):
		return -1
	}
	return 0
}

func sortStored(list []storedProgram) {
	sort.SliceStable(list, func(i, j int) bool {
		return compareNames(list[i].Name, list[j].Name) < 0
	})
}

// loadStore reads programs.json. It accepts both the current object
// ({programs:[...]}) and an older plain array, and keeps only complete entries.
func (s *Service) loadStore() []storedProgram {
	raw := storefile.ReadJSON(s.storePath(), nil)
	var items []any
	switch value := raw.(type) {
	case []any:
		items = value
	case map[string]any:
		if list, ok := value["programs"].([]any); ok {
			items = list
		}
	}
	out := make([]storedProgram, 0, len(items))
	for _, item := range items {
		entry, ok := item.(map[string]any)
		if !ok {
			continue
		}
		id, okID := entry["id"].(string)
		name, okName := entry["name"].(string)
		target, okTarget := entry["target"].(string)
		if !okID || !okName || !okTarget || target == "" {
			continue
		}
		out = append(out, storedProgram{
			ID:       id,
			Name:     name,
			Target:   target,
			Icon:     cleanIcon(entry["icon"]),
			Category: cleanAppCategory(entry["category"]),
		})
	}
	sortStored(out)
	return out
}

func (s *Service) saveStore(list []storedProgram) error {
	items := make([]map[string]any, 0, len(list))
	for _, program := range list {
		entry := map[string]any{
			"id":       program.ID,
			"name":     program.Name,
			"target":   program.Target,
			"category": program.Category,
		}
		if program.Icon != "" {
			entry["icon"] = program.Icon
		}
		items = append(items, entry)
	}
	return storefile.WriteJSON(s.storePath(), map[string]any{"programs": items}, true)
}

// List returns {programs: [...]}: the NetStar program tiles, the permanent
// apps, then the user's programs. check adds the missing flag for every entry
// that has a file of its own.
func (s *Service) List(check bool) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.listLocked(check)
}

func (s *Service) listLocked(check bool) map[string]any {
	programs := make([]map[string]any, 0)

	for _, entry := range s.availableShipped() {
		programs = append(programs, entry)
	}

	permanent := permanentApps()
	for _, program := range permanent {
		icon := bundledIcon(program.ID)
		if icon == "" {
			if data := s.iconBase64(program.ID, program.Target); data != "" {
				icon = "data:image/png;base64," + data
			}
		}
		programs = append(programs, map[string]any{
			"id":        program.ID,
			"name":      program.Name,
			"target":    program.Target,
			"exe":       s.executableFor(program.Target),
			"icon":      icon,
			"category":  cleanAppCategory(permanentCategories[program.ID]),
			"permanent": true,
		})
	}

	for _, program := range s.loadStore() {
		duplicate := false
		for _, entry := range permanent {
			if sameTarget(entry.Target, program.Target) {
				duplicate = true
				break
			}
		}
		if duplicate {
			continue
		}
		icon := program.Icon
		if icon == "" {
			if data := s.iconBase64(program.ID, program.Target); data != "" {
				icon = "data:image/png;base64," + data
			}
		}
		programs = append(programs, map[string]any{
			"id":       program.ID,
			"name":     program.Name,
			"target":   program.Target,
			"exe":      s.executableFor(program.Target),
			"icon":     icon,
			"category": cleanAppCategory(program.Category),
		})
	}

	if check {
		for _, entry := range programs {
			if shipped, _ := entry["shipped"].(bool); shipped {
				continue
			}
			target, _ := entry["target"].(string)
			entry["missing"] = !targetExists(target)
		}
	}
	return map[string]any{"programs": programs}
}

// startFolderFor is where the picker opens: /Applications on macOS, the
// Start Menu's Programs folder on Windows, and the home folder elsewhere.
func startFolderFor(goos string, home func() (string, error), getenv func(string) string) string {
	switch goos {
	case "darwin":
		return "/Applications"
	case "windows":
		if getenv != nil {
			if appData := strings.TrimSpace(getenv("APPDATA")); appData != "" {
				return filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs")
			}
		}
		programData := ""
		if getenv != nil {
			programData = strings.TrimSpace(getenv("ProgramData"))
		}
		if programData == "" {
			programData = `C:\ProgramData`
		}
		return filepath.Join(programData, "Microsoft", "Windows", "Start Menu", "Programs")
	default:
		if home != nil {
			if dir, err := home(); err == nil {
				return dir
			}
		}
		return ""
	}
}

func startFolder() string {
	return startFolderFor(runtime.GOOS, os.UserHomeDir, os.Getenv)
}

func newID() string {
	buf := make([]byte, 16)
	_, _ = rand.Read(buf)
	buf[6] = (buf[6] & 0x0f) | 0x40
	buf[8] = (buf[8] & 0x3f) | 0x80
	text := hex.EncodeToString(buf)
	return text[0:8] + "-" + text[8:12] + "-" + text[12:16] + "-" + text[16:20] + "-" + text[20:32]
}

func baseWithoutExt(target string) string {
	base := filepath.Base(target)
	ext := filepath.Ext(base)
	return strings.TrimSuffix(base, ext)
}

// isAppBundlePath reports whether target names a macOS .app bundle folder.
func isAppBundlePath(target string) bool {
	clean := strings.TrimRight(strings.TrimSpace(target), `/\`)
	if clean == "" {
		return false
	}
	return strings.EqualFold(filepath.Ext(clean), ".app")
}

// Add picks a program file and saves it to programs.json.
func (s *Service) Add(name, category string) map[string]any {
	if s.d.PickFile == nil {
		return map[string]any{"ok": false, "error": "The file picker is not available."}
	}
	target, ok := s.d.PickFile("Add a program", "Add", startFolder())
	if !ok || target == "" {
		return mergeResult(map[string]any{"ok": false, "cancelled": true}, s.List(false))
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	stored := s.loadStore()
	for _, program := range stored {
		if sameTarget(program.Target, target) {
			return map[string]any{"ok": false, "error": "That program is already here."}
		}
	}
	for _, program := range permanentApps() {
		if sameTarget(program.Target, target) {
			return map[string]any{"ok": false, "error": "That program is already here."}
		}
	}
	chosen := strings.TrimSpace(name)
	if chosen == "" {
		chosen = baseWithoutExt(target)
	}
	program := storedProgram{
		ID:       newID(),
		Name:     chosen,
		Target:   target,
		Category: cleanAppCategory(category),
	}
	stored = append(stored, program)
	sortStored(stored)
	_ = s.saveStore(stored)
	s.iconBase64(program.ID, program.Target)
	return mergeResult(map[string]any{"ok": true}, s.listLocked(false))
}

// PickTarget shows the file picker for the edit form.
func (s *Service) PickTarget() map[string]any {
	if s.d.PickFile == nil {
		return map[string]any{"ok": false, "error": "The file picker is not available."}
	}
	target, ok := s.d.PickFile("Choose a program", "Use program", startFolder())
	if !ok || target == "" {
		return map[string]any{"ok": false, "cancelled": true}
	}
	return map[string]any{"ok": true, "target": target}
}

// Update changes a user-added program and returns the fresh list.
func (s *Service) Update(id string, input map[string]any) map[string]any {
	if input == nil {
		input = map[string]any{}
	}
	for _, program := range permanentApps() {
		if program.ID == id {
			return map[string]any{"ok": false, "error": "That app is permanent."}
		}
	}
	if shippedByID(id) != nil {
		return map[string]any{"ok": false, "error": "That app is permanent."}
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	stored := s.loadStore()
	index := -1
	for i, program := range stored {
		if program.ID == id {
			index = i
			break
		}
	}
	if index < 0 {
		return map[string]any{"ok": false, "error": "That program is not here."}
	}
	program := &stored[index]

	rawTarget := strings.TrimSpace(asString(input["target"]))
	if len(rawTarget) >= 2 && strings.HasPrefix(rawTarget, `"`) && strings.HasSuffix(rawTarget, `"`) {
		rawTarget = rawTarget[1 : len(rawTarget)-1]
	}
	if rawTarget == "" {
		return map[string]any{"ok": false, "error": "Choose a program file."}
	}
	targetChanged := !sameTarget(program.Target, rawTarget)
	if targetChanged {
		info, err := os.Stat(rawTarget)
		if err != nil {
			return map[string]any{"ok": false, "error": "That program could not be found."}
		}
		if info.IsDir() && !isAppBundlePath(rawTarget) {
			return map[string]any{"ok": false, "error": "Choose a program file, not a folder."}
		}
		if abs, err := filepath.Abs(rawTarget); err == nil {
			program.Target = abs
		} else {
			program.Target = rawTarget
		}
	}

	chosen := strings.TrimSpace(asString(input["name"]))
	if chosen != "" {
		program.Name = chosen
	} else {
		program.Name = baseWithoutExt(program.Target)
	}
	if _, ok := input["category"]; ok {
		program.Category = cleanAppCategory(input["category"])
	}
	iconKey := false
	if _, ok := input["icon"]; ok {
		program.Icon = cleanIcon(input["icon"])
		iconKey = true
	}
	if targetChanged || iconKey {
		s.clearIconCache(id)
	}
	needsIcon := program.Icon == ""
	sortStored(stored)
	_ = s.saveStore(stored)
	if needsIcon {
		s.iconBase64(id, program.Target)
	}
	return mergeResult(map[string]any{"ok": true}, s.listLocked(false))
}

// Remove deletes a user-added program and returns the fresh list.
func (s *Service) Remove(id string) map[string]any {
	for _, program := range permanentApps() {
		if program.ID == id {
			return map[string]any{"ok": false, "error": "That app is permanent."}
		}
	}
	if shippedByID(id) != nil {
		return map[string]any{"ok": false, "error": "That app is permanent."}
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	stored := s.loadStore()
	kept := make([]storedProgram, 0, len(stored))
	for _, program := range stored {
		if program.ID != id {
			kept = append(kept, program)
		}
	}
	if len(kept) == len(stored) {
		return map[string]any{"ok": false, "error": "That program is not here."}
	}
	s.sortAndSaveLocked(kept)
	s.clearIconCache(id)
	return mergeResult(map[string]any{"ok": true}, s.listLocked(false))
}

func (s *Service) sortAndSaveLocked(list []storedProgram) {
	sortStored(list)
	_ = s.saveStore(list)
}

// Launch starts a program by id. Extension tiles (id "extension:<id>") go to
// the extensions service.
func (s *Service) Launch(id string) map[string]any {
	if strings.HasPrefix(id, "extension:") {
		return extensions.New(s.d).Launch(strings.TrimPrefix(id, "extension:"))
	}
	if program := shippedByID(id); program != nil {
		return s.launchShipped(program)
	}
	found := permanentApps()
	target := ""
	ok := false
	for _, program := range found {
		if program.ID == id {
			target = program.Target
			ok = true
			break
		}
	}
	if !ok {
		for _, program := range s.loadStore() {
			if program.ID == id {
				target = program.Target
				ok = true
				break
			}
		}
	}
	if !ok {
		return map[string]any{"ok": false, "error": "Program not found"}
	}
	if s.d.LaunchFile == nil {
		return map[string]any{"ok": false, "error": "Starting programs is not available in the Wails shell yet."}
	}
	if err := s.d.LaunchFile(target, nil); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{"ok": true}
}

// launchShipped starts one of the family's own programs. The Electron build
// lends them its Electron runtime; the Wails shell has no Electron runtime, so
// the tile reports that plainly instead of starting the wrong thing.
func (s *Service) launchShipped(program *shippedProgram) map[string]any {
	bases := []string{s.baseDir, siblingBase()}
	if s.baseDir == "" {
		bases = []string{executableBase(), siblingBase()}
	}
	directory := locate(program, bases)
	if directory == "" {
		return map[string]any{"ok": false, "error": program.Name + " is not installed beside the launcher."}
	}
	return map[string]any{
		"ok":    false,
		"error": program.Name + " cannot start: the Wails shell has no Electron runtime for NetStar programs yet.",
	}
}

func mergeResult(head map[string]any, list map[string]any) map[string]any {
	for key, value := range list {
		head[key] = value
	}
	return head
}
