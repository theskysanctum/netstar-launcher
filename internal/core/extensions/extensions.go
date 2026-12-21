// Package extensions lists the launcher's community extensions: folders with
// an extension.json manifest. It ports electron/extensions.js.
//
// Two places hold extension folders: <AppData>/NetStar Shell/Extensions/<id>/
// for the user's own extensions, and the NetStar Shell program folders beside
// the running executable (netstar-* with their own manifest). The launcher
// never loads an extension's code. A python extension starts as its own
// process; an app extension needs the Electron runtime.
package extensions

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

var (
	idPattern          = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
	programFolderMatch = regexp.MustCompile(`^netstar-[a-z0-9][a-z0-9_-]{0,63}$`)
)

// pythonCandidate is one way to find Python on this PC.
type pythonCandidate struct {
	command string
	args    []string
}

// Service is the extensions service behind the shell.
type Service struct {
	d          *deps.Deps
	findPython func() *pythonCandidate

	// bases overrides the program folders scanned beside the launcher in tests.
	bases []string
}

// New returns the extensions service.
func New(d *deps.Deps) *Service {
	if d == nil {
		d = &deps.Deps{}
	}
	s := &Service{d: d}
	s.findPython = detectPython
	return s
}

func (s *Service) appDataDir() string {
	if s.d.AppDataDir != "" {
		return s.d.AppDataDir
	}
	if s.d.ProfileDir != "" {
		return filepath.Dir(s.d.ProfileDir)
	}
	return ""
}

// folder is the folder the user's own extensions live in. It is created when
// missing so a first drop has somewhere to go; errors are ignored.
func (s *Service) folder() string {
	base := s.appDataDir()
	if base == "" {
		return ""
	}
	root := filepath.Join(base, "NetStar Shell", "Extensions")
	_ = os.MkdirAll(root, 0o755)
	return root
}

func isId(name string) bool {
	return idPattern.MatchString(name)
}

func isProgramFolder(name string) bool {
	return programFolderMatch.MatchString(name)
}

func isFile(target string) bool {
	info, err := os.Stat(target)
	return err == nil && !info.IsDir()
}

func readDirectory(target string) []os.DirEntry {
	entries, err := os.ReadDir(target)
	if err != nil {
		return nil
	}
	return entries
}

// programBases lists the folders where the family's own programs may live:
// the executable's folder, then the folder beside it. Inside a macOS .app
// bundle the executable lives in Contents/MacOS, so the folder holding the
// bundle and its parent are included too.
func programBases() []string {
	exe, err := os.Executable()
	if err != nil || exe == "" {
		return nil
	}
	return programBasesFor(exe)
}

func programBasesFor(exe string) []string {
	if strings.TrimSpace(exe) == "" {
		return nil
	}
	base := filepath.Dir(exe)
	bases := []string{base, filepath.Dir(base)}
	for _, dir := range []string{base, filepath.Dir(base), filepath.Dir(filepath.Dir(base))} {
		if !strings.EqualFold(filepath.Ext(dir), ".app") {
			continue
		}
		bundleParent := filepath.Dir(dir)
		bases = append(bases, bundleParent)
		if grand := filepath.Dir(bundleParent); grand != bundleParent {
			bases = append(bases, grand)
		}
		break
	}
	seen := map[string]bool{}
	out := []string{}
	for _, dir := range bases {
		if dir == "" || seen[dir] {
			continue
		}
		seen[dir] = true
		out = append(out, dir)
	}
	return out
}

// directories returns every extension folder by id. The user's own folder
// comes first, so it wins over a program checkout with the same name; beside
// the launcher only the family's netstar-* folders are read.
func (s *Service) directories() map[string]string {
	found := map[string]string{}
	userFolder := s.folder()
	if userFolder != "" {
		for _, entry := range readDirectory(userFolder) {
			if entry.IsDir() && isId(entry.Name()) {
				found[entry.Name()] = filepath.Join(userFolder, entry.Name())
			}
		}
	}
	bases := s.bases
	if bases == nil {
		bases = programBases()
	}
	for _, base := range bases {
		for _, entry := range readDirectory(base) {
			name := entry.Name()
			if !entry.IsDir() || !isProgramFolder(name) {
				continue
			}
			if _, seen := found[name]; seen {
				continue
			}
			directory := filepath.Join(base, name)
			if !isFile(filepath.Join(directory, "extension.json")) {
				continue
			}
			found[name] = directory
		}
	}
	return found
}

// describe reads one extension's manifest with the defaults its folder
// implies, or returns nil when the folder is not a usable extension.
func describe(id, directory string) map[string]any {
	if !isId(id) || directory == "" {
		return nil
	}
	data, err := os.ReadFile(filepath.Join(directory, "extension.json"))
	if err != nil {
		return nil
	}
	var parsed any
	if json.Unmarshal(data, &parsed) != nil {
		return nil
	}
	manifest, ok := parsed.(map[string]any)
	if !ok {
		return nil
	}
	name, _ := manifest["name"].(string)
	name = strings.TrimSpace(name)
	if name == "" {
		return nil
	}

	hasPython := isFile(filepath.Join(directory, "main.py"))
	hasPackage := isFile(filepath.Join(directory, "package.json"))
	kind, _ := manifest["kind"].(string)
	if kind != "app" && kind != "python" {
		if hasPackage {
			kind = "app"
		} else {
			kind = "python"
		}
	}
	if kind == "python" && !hasPython {
		return nil
	}
	if kind == "app" && !hasPackage {
		return nil
	}

	description, _ := manifest["description"].(string)
	version, _ := manifest["version"].(string)
	entry, _ := manifest["entry"].(string)
	entry = strings.TrimSpace(entry)
	if entry == "" {
		entry = "main.py"
	}
	glyph, _ := manifest["glyph"].(string)
	out := map[string]any{
		"id":          id,
		"name":        name,
		"description": strings.TrimSpace(description),
		"version":     strings.TrimSpace(version),
		"kind":        kind,
		"entry":       entry,
		"glyph":       strings.TrimSpace(glyph),
		"folder":      directory,
	}
	if tint, ok := manifest["tint"]; ok {
		switch value := tint.(type) {
		case float64:
			out["tint"] = value
		case int:
			out["tint"] = value
		}
	}
	return out
}

// List returns every extension on this PC, A to Z by name.
func (s *Service) List() []map[string]any {
	found := s.directories()
	out := make([]map[string]any, 0, len(found))
	for id, directory := range found {
		if row := describe(id, directory); row != nil {
			out = append(out, row)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		left, _ := out[i]["name"].(string)
		right, _ := out[j]["name"].(string)
		return compareNames(left, right) < 0
	})
	return out
}

// Read returns one extension or nil.
func (s *Service) Read(id string) map[string]any {
	if !isId(id) {
		return nil
	}
	return describe(id, s.directories()[id])
}

// Launch starts one extension by id.
func (s *Service) Launch(id string) map[string]any {
	extension := s.Read(id)
	if extension == nil {
		return map[string]any{"ok": false, "error": "That extension is not installed."}
	}
	kind, _ := extension["kind"].(string)
	if kind == "app" {
		name, _ := extension["name"].(string)
		return map[string]any{
			"ok":    false,
			"error": name + " cannot start: the Wails shell has no Electron runtime to start app extensions with.",
		}
	}
	return s.launchPython(extension)
}

// detectPython finds Python on this PC: the Windows launcher first, then the
// plain names on the PATH. Each candidate is probed with --version.
func detectPython() *pythonCandidate {
	candidates := []pythonCandidate{
		{command: "py", args: []string{"-3"}},
		{command: "python"},
		{command: "python3"},
	}
	for _, candidate := range candidates {
		path, err := exec.LookPath(candidate.command)
		if err != nil {
			continue
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		probeArgs := append(append([]string{}, candidate.args...), "--version")
		cmd := exec.CommandContext(ctx, path, probeArgs...)
		err = cmd.Run()
		cancel()
		if err == nil {
			return &pythonCandidate{command: path, args: candidate.args}
		}
	}
	return nil
}

func (s *Service) launchPython(extension map[string]any) map[string]any {
	name, _ := extension["name"].(string)
	interpreter := s.findPython()
	if interpreter == nil {
		return map[string]any{"ok": false, "error": "Python is not on this PC, so " + name + " cannot start."}
	}
	if s.d.LaunchFile == nil {
		return map[string]any{"ok": false, "error": "Starting extensions is not available in the Wails shell yet."}
	}
	folder, _ := extension["folder"].(string)
	entry, _ := extension["entry"].(string)
	entryPath := filepath.Join(folder, entry)
	args := append(append([]string{}, interpreter.args...), entryPath)
	if err := s.d.LaunchFile(interpreter.command, args); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{"ok": true}
}

// compareNames orders extension names case-insensitively, A to Z.
func compareNames(a, b string) int {
	left := strings.ToLower(a)
	right := strings.ToLower(b)
	switch {
	case left < right:
		return -1
	case left > right:
		return 1
	}
	return 0
}
