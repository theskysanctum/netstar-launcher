package extensions

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", path, err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func newService(t *testing.T, d *deps.Deps) *Service {
	t.Helper()
	if d.ProfileDir == "" {
		d.ProfileDir = filepath.Join(t.TempDir(), "netstar-shell")
	}
	if d.AppDataDir == "" {
		d.AppDataDir = filepath.Dir(d.ProfileDir)
	}
	s := New(d)
	s.bases = []string{}
	return s
}

func TestListReadAndUserFolder(t *testing.T) {
	appData := t.TempDir()
	s := newService(t, &deps.Deps{AppDataDir: appData})
	folder := filepath.Join(appData, "NetStar Shell", "Extensions")

	// List creates the Extensions folder so a first drop has somewhere to go.
	if got := s.List(); len(got) != 0 {
		t.Fatalf("expected no extensions, got %v", got)
	}
	if info, err := os.Stat(folder); err != nil || !info.IsDir() {
		t.Fatalf("extensions folder not created: %v", err)
	}

	writeFile(t, filepath.Join(folder, "python-tool", "extension.json"),
		`{"name":"Python Tool","description":" Does things ","version":"1.2.0","kind":"python","glyph":"terminal","tint":25}`)
	writeFile(t, filepath.Join(folder, "python-tool", "main.py"), "print('hi')")

	// No kind: package.json picks app, otherwise python.
	writeFile(t, filepath.Join(folder, "auto-app", "extension.json"), `{"name":"Auto App"}`)
	writeFile(t, filepath.Join(folder, "auto-app", "package.json"), `{}`)
	writeFile(t, filepath.Join(folder, "auto-py", "extension.json"), `{"name":"auto Py","entry":"run.py"}`)
	writeFile(t, filepath.Join(folder, "auto-py", "main.py"), "x")

	// Folders that are not usable extensions are skipped.
	writeFile(t, filepath.Join(folder, "Bad_Name", "extension.json"), `{"name":"Bad Id"}`)
	writeFile(t, filepath.Join(folder, "Bad_Name", "main.py"), "x")
	writeFile(t, filepath.Join(folder, "no-name", "extension.json"), `{"description":"no name"}`)
	writeFile(t, filepath.Join(folder, "no-name", "main.py"), "x")
	writeFile(t, filepath.Join(folder, "no-main", "extension.json"), `{"name":"No Main","kind":"python"}`)
	writeFile(t, filepath.Join(folder, "app-no-pkg", "extension.json"), `{"name":"App No Pkg","kind":"app"}`)
	writeFile(t, filepath.Join(folder, "bad-json", "extension.json"), `{not json`)
	writeFile(t, filepath.Join(folder, "array-manifest", "extension.json"), `[]`)
	writeFile(t, filepath.Join(folder, "plain-file.txt"), "not a folder")

	list := s.List()
	if len(list) != 3 {
		t.Fatalf("expected 3 extensions, got %d: %v", len(list), list)
	}
	names := []string{}
	for _, row := range list {
		names = append(names, row["name"].(string))
	}
	wantOrder := []string{"Auto App", "auto Py", "Python Tool"}
	for i := range wantOrder {
		if names[i] != wantOrder[i] {
			t.Fatalf("order: got %v want %v", names, wantOrder)
		}
	}

	py := s.Read("python-tool")
	if py == nil {
		t.Fatalf("python-tool not readable")
	}
	if py["description"] != "Does things" || py["version"] != "1.2.0" || py["kind"] != "python" || py["entry"] != "main.py" || py["glyph"] != "terminal" || py["tint"] != float64(25) {
		t.Fatalf("unexpected python-tool row: %v", py)
	}
	if py["folder"] != filepath.Join(folder, "python-tool") {
		t.Fatalf("folder: %v", py["folder"])
	}
	app := s.Read("auto-app")
	if app == nil || app["kind"] != "app" || app["entry"] != "main.py" || app["glyph"] != "" {
		t.Fatalf("unexpected auto-app row: %v", app)
	}
	if _, hasTint := app["tint"]; hasTint {
		t.Fatalf("auto-app should carry no tint: %v", app)
	}
	py2 := s.Read("auto-py")
	if py2 == nil || py2["kind"] != "python" || py2["entry"] != "run.py" {
		t.Fatalf("unexpected auto-py row: %v", py2)
	}
	if s.Read("Bad_Name") != nil || s.Read("missing") != nil || s.Read("no-main") != nil {
		t.Fatalf("invalid or missing extension must read as nil")
	}
}

func TestProgramFoldersAndPrecedence(t *testing.T) {
	appData := t.TempDir()
	base := t.TempDir()
	s := newService(t, &deps.Deps{AppDataDir: appData})
	s.bases = []string{base}

	writeFile(t, filepath.Join(base, "netstar-rgsx", "extension.json"), `{"name":"RGSX","kind":"app"}`)
	writeFile(t, filepath.Join(base, "netstar-rgsx", "package.json"), `{}`)
	// Only netstar-* folders are read beside the launcher, even with a manifest.
	writeFile(t, filepath.Join(base, "other-tool", "extension.json"), `{"name":"Other","kind":"app"}`)
	writeFile(t, filepath.Join(base, "other-tool", "package.json"), `{}`)
	// A netstar-* folder without a manifest is skipped.
	writeFile(t, filepath.Join(base, "netstar-nomanifest", "package.json"), `{}`)

	list := s.List()
	if len(list) != 1 || list[0]["name"] != "RGSX" {
		t.Fatalf("expected only RGSX, got %v", list)
	}

	// The user's own folder wins over a program folder of the same id, even
	// when the user's folder turns out to be invalid (same rule as Electron).
	writeFile(t, filepath.Join(appData, "NetStar Shell", "Extensions", "netstar-rgsx", "extension.json"), `{"name":"Broken Override","kind":"python"}`)
	if got := s.List(); len(got) != 0 {
		t.Fatalf("user folder must win over checkout, got %v", got)
	}
	writeFile(t, filepath.Join(appData, "NetStar Shell", "Extensions", "netstar-rgsx", "main.py"), "x")
	list = s.List()
	if len(list) != 1 || list[0]["name"] != "Broken Override" {
		t.Fatalf("user override not shown: %v", list)
	}
}

func TestLaunchPythonAndApp(t *testing.T) {
	appData := t.TempDir()
	var launchedPath string
	var launchedArgs []string
	launchErr := error(nil)
	d := &deps.Deps{
		AppDataDir: appData,
		LaunchFile: func(path string, args []string) error {
			launchedPath = path
			launchedArgs = args
			return launchErr
		},
	}
	s := newService(t, d)
	folder := filepath.Join(appData, "NetStar Shell", "Extensions")
	writeFile(t, filepath.Join(folder, "tool", "extension.json"), `{"name":"Tool","kind":"python","entry":"run.py"}`)
	writeFile(t, filepath.Join(folder, "tool", "main.py"), "x")
	writeFile(t, filepath.Join(folder, "tool", "run.py"), "x")
	writeFile(t, filepath.Join(folder, "app", "extension.json"), `{"name":"My App","kind":"app"}`)
	writeFile(t, filepath.Join(folder, "app", "package.json"), `{}`)

	if got := s.Launch("missing"); got["ok"] != false || got["error"] != "That extension is not installed." {
		t.Fatalf("missing launch: %v", got)
	}
	if got := s.Launch("app"); got["ok"] != false || !strings.Contains(got["error"].(string), "Electron runtime") {
		t.Fatalf("app launch must name the missing Electron runtime: %v", got)
	}

	// No Python on the PC.
	s.findPython = func() *pythonCandidate { return nil }
	if got := s.Launch("tool"); got["ok"] != false || got["error"] != "Python is not on this PC, so Tool cannot start." {
		t.Fatalf("no python: %v", got)
	}

	// Python found and the launcher callback records the command.
	s.findPython = func() *pythonCandidate {
		return &pythonCandidate{command: "C:/fake/python.exe", args: []string{"-3"}}
	}
	s.d.LaunchFile = nil
	if got := s.Launch("tool"); got["ok"] != false || got["error"] == "" {
		t.Fatalf("launch without callback: %v", got)
	}
	s.d.LaunchFile = func(path string, args []string) error {
		launchedPath = path
		launchedArgs = args
		return launchErr
	}
	got := s.Launch("tool")
	if got["ok"] != true {
		t.Fatalf("python launch: %v", got)
	}
	if launchedPath != "C:/fake/python.exe" || len(launchedArgs) != 2 || launchedArgs[0] != "-3" || launchedArgs[1] != filepath.Join(folder, "tool", "run.py") {
		t.Fatalf("unexpected spawn: %q %v", launchedPath, launchedArgs)
	}
	launchErr = errors.New("spawn failed")
	if got := s.Launch("tool"); got["ok"] != false || got["error"] != "spawn failed" {
		t.Fatalf("launch error not reported: %v", got)
	}
}

func TestDetectPythonReturnsCandidateOrNil(t *testing.T) {
	// The result depends on the host, but it must never panic and a missing
	// interpreter is a valid answer.
	candidate := detectPython()
	if candidate != nil {
		if candidate.command == "" {
			t.Fatalf("candidate without a command")
		}
		for _, arg := range candidate.args {
			if arg != "-3" {
				t.Fatalf("unexpected argument: %v", candidate.args)
			}
		}
	}
}

func TestProgramBasesForMacBundle(t *testing.T) {
	repo := filepath.Join(t.TempDir(), "repo")
	exe := filepath.Join(repo, "bin", "NetStar Launcher.app", "Contents", "MacOS", "netstar-launcher")
	bases := programBasesFor(exe)
	joined := strings.Join(bases, "|")
	for _, want := range []string{
		filepath.Dir(exe),
		filepath.Join(repo, "bin", "NetStar Launcher.app", "Contents"),
		filepath.Join(repo, "bin"),
		repo,
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("programBasesFor = %#v, missing %s", bases, want)
		}
	}
	if len(programBasesFor("")) != 0 {
		t.Fatalf("empty executable should have no program folders")
	}
	plain := programBasesFor(filepath.Join(repo, "bin", "netstar-launcher.exe"))
	if strings.Join(plain, "|") != strings.Join([]string{filepath.Join(repo, "bin"), repo}, "|") {
		t.Fatalf("plain programBasesFor = %#v", plain)
	}
}

func TestNilDeps(t *testing.T) {
	s := New(nil)
	// With no folders the directories map is still empty and safe.
	list := s.List()
	if list == nil || len(list) != 0 {
		t.Fatalf("nil deps list must be empty, got %v", list)
	}
	if got := s.Launch("x"); got["ok"] != false {
		t.Fatalf("nil deps launch: %v", got)
	}
}
