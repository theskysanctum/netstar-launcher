package files

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

func writeTestFile(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func okResult(t *testing.T, result map[string]any) {
	t.Helper()
	if result["ok"] != true {
		t.Fatalf("result = %#v, want ok", result)
	}
}

func errorResult(t *testing.T, result map[string]any, want string) {
	t.Helper()
	if result["ok"] != false || result["error"] != want {
		t.Fatalf("result = %#v, want error %q", result, want)
	}
}

func TestPlacesListsExistingHomeFoldersAndDrives(t *testing.T) {
	home := t.TempDir()
	for _, name := range []string{"Pictures", "Documents", "Desktop"} {
		if err := os.Mkdir(filepath.Join(home, name), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// A file with a home folder name is not a folder and is left out.
	writeTestFile(t, filepath.Join(home, "Music"), "not a folder")

	s := New(&deps.Deps{
		ListDrives: func() []deps.Drive {
			return []deps.Drive{
				{Name: "Z:", Path: `Z:\`, Total: 200, Free: 100},
				{Name: "C:", Path: `C:\`, Total: 100, Free: 50},
			}
		},
	})
	s.home = func() (string, error) { return home, nil }

	places := s.Places()
	var folderNames []string
	for _, entry := range places.Folders {
		folderNames = append(folderNames, entry.Name)
		if !entry.Dir || entry.Drive || entry.Path != filepath.Join(home, entry.Name) {
			t.Fatalf("folder entry = %#v", entry)
		}
	}
	if got := strings.Join(folderNames, ","); got != "Desktop,Documents,Pictures" {
		t.Fatalf("home folders = %q, want Desktop,Documents,Pictures", got)
	}
	if len(places.Drives) != 2 {
		t.Fatalf("drives = %#v", places.Drives)
	}
	if places.Drives[0].Name != "C:" || places.Drives[0].Path != `C:\` ||
		places.Drives[0].Total != 100 || places.Drives[0].Free != 50 || !places.Drives[0].Drive || !places.Drives[0].Dir {
		t.Fatalf("first drive = %#v", places.Drives[0])
	}
	if places.Drives[1].Name != "Z:" {
		t.Fatalf("second drive = %#v", places.Drives[1])
	}
}

func TestPlacesWithoutHomeOrDrivesIsEmpty(t *testing.T) {
	s := New(nil)
	s.home = func() (string, error) { return "", errors.New("no home") }
	places := s.Places()
	if len(places.Folders) != 0 || len(places.Drives) != 0 {
		t.Fatalf("places = %#v, want empty lists", places)
	}
}

func TestListSortsFoldersFirstAndNumbersNaturally(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"folder10", "Folder2", "file2.txt", "file10.txt", "File1.txt"} {
		path := filepath.Join(root, name)
		if strings.HasPrefix(strings.ToLower(name), "folder") {
			if err := os.Mkdir(path, 0o755); err != nil {
				t.Fatal(err)
			}
			continue
		}
		writeTestFile(t, path, name)
	}
	// A dangling link cannot be stated and is left out.
	if runtime.GOOS != "windows" {
		if err := os.Symlink(filepath.Join(root, "missing"), filepath.Join(root, "gone-link")); err != nil {
			t.Fatal(err)
		}
	}

	result := New(nil).List(root)
	if !result.OK || result.Error != "" {
		t.Fatalf("list = %#v", result)
	}
	if result.Path != root {
		t.Fatalf("list path = %q, want %q", result.Path, root)
	}
	if result.Parent != filepath.Dir(root) {
		t.Fatalf("list parent = %q, want %q", result.Parent, filepath.Dir(root))
	}
	var names []string
	for _, entry := range result.Entries {
		names = append(names, entry.Name)
		if entry.Path != filepath.Join(root, entry.Name) {
			t.Fatalf("entry path = %q", entry.Path)
		}
		if entry.Changed <= 0 {
			t.Fatalf("entry changed = %v", entry.Changed)
		}
	}
	want := "Folder2,folder10,File1.txt,file2.txt,file10.txt"
	if got := strings.Join(names, ","); got != want {
		t.Fatalf("entries = %q, want %q", got, want)
	}
	if !result.Entries[0].Dir || result.Entries[2].Dir || result.Entries[2].Size != int64(len("File1.txt")) {
		t.Fatalf("entry facts = %#v", result.Entries)
	}
}

func TestListReportsMissingFolder(t *testing.T) {
	missing := filepath.Join(t.TempDir(), "gone")
	result := New(nil).List(missing)
	if result.OK || result.Error != "That folder is gone." {
		t.Fatalf("list missing = %#v", result)
	}
	if result.Path != missing || result.Parent != filepath.Dir(missing) || len(result.Entries) != 0 {
		t.Fatalf("list missing details = %#v", result)
	}
}

func TestParentOfRootIsEmpty(t *testing.T) {
	root := "/"
	if runtime.GOOS == "windows" {
		root = `C:\`
	}
	if got := parentOf(root); got != "" {
		t.Fatalf("parentOf(%q) = %q, want empty", root, got)
	}
}

func TestPasteCopiesFilesAndFoldersUnderFreeNames(t *testing.T) {
	base := t.TempDir()
	sourceDir := filepath.Join(base, "source")
	destDir := filepath.Join(base, "dest")
	file := filepath.Join(sourceDir, "note.txt")
	folder := filepath.Join(sourceDir, "docs")
	writeTestFile(t, file, "hello")
	writeTestFile(t, filepath.Join(folder, "plan.txt"), "plan")
	if err := os.Mkdir(destDir, 0o755); err != nil {
		t.Fatal(err)
	}
	s := New(nil)

	errorResult(t, s.Paste(destDir), "Nothing is copied.")
	errorResult(t, s.Copy(filepath.Join(sourceDir, "missing.txt")), "That is gone.")

	copied := s.Copy(file)
	okResult(t, copied)
	if copied["name"] != "note.txt" {
		t.Fatalf("copy name = %#v", copied["name"])
	}
	for _, wantName := range []string{"note.txt", "note (copy).txt", "note (copy 2).txt"} {
		pasted := s.Paste(destDir)
		okResult(t, pasted)
		if pasted["name"] != wantName {
			t.Fatalf("paste name = %#v, want %q", pasted["name"], wantName)
		}
		body, err := os.ReadFile(filepath.Join(destDir, wantName))
		if err != nil || string(body) != "hello" {
			t.Fatalf("pasted %s = %q, %v", wantName, body, err)
		}
	}

	folderCopy := s.Copy(folder)
	okResult(t, folderCopy)
	if folderCopy["name"] != "docs" {
		t.Fatalf("folder copy name = %#v", folderCopy["name"])
	}
	for _, wantName := range []string{"docs", "docs (copy)"} {
		pasted := s.Paste(destDir)
		okResult(t, pasted)
		if pasted["name"] != wantName {
			t.Fatalf("folder paste name = %#v, want %q", pasted["name"], wantName)
		}
		body, err := os.ReadFile(filepath.Join(destDir, wantName, "plan.txt"))
		if err != nil || string(body) != "plan" {
			t.Fatalf("pasted folder %s plan = %q, %v", wantName, body, err)
		}
	}

	okResult(t, s.Copy(folder))
	errorResult(t, s.Paste(folder), "A folder cannot be copied into itself.")
	errorResult(t, s.Paste(filepath.Join(folder, "plan.txt")), "A folder cannot be copied into itself.")
}

func TestPasteForgetsACopiedItemThatIsGone(t *testing.T) {
	base := t.TempDir()
	file := filepath.Join(base, "note.txt")
	writeTestFile(t, file, "hello")
	s := New(nil)
	okResult(t, s.Copy(file))
	if err := os.Remove(file); err != nil {
		t.Fatal(err)
	}
	errorResult(t, s.Paste(base), "The copied item is gone.")
	errorResult(t, s.Paste(base), "Nothing is copied.")
}

func TestFreeNameKeepsDotfilesWhole(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, ".bashrc"), "x")
	if got := filepath.Base(freeName(dir, ".bashrc")); got != ".bashrc (copy)" {
		t.Fatalf("freeName dotfile = %q", got)
	}
}

func TestRenameValidatesAndRenames(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "old.txt")
	writeTestFile(t, file, "x")
	writeTestFile(t, filepath.Join(dir, "other.txt"), "y")
	s := New(nil)

	errorResult(t, s.Rename(file, "   "), "Type a name.")
	for _, name := range []string{".", ".."} {
		errorResult(t, s.Rename(file, name), "That is not a name.")
	}
	badNameError := `A name cannot hold any of \ / : * ? " < > |`
	for _, name := range []string{"a/b", `a\b`, "a:b", "a*b", "a?b", `a"b`, "a<b", "a>b", "a|b"} {
		errorResult(t, s.Rename(file, name), badNameError)
	}
	errorResult(t, s.Rename(filepath.Join(dir, "gone.txt"), "new.txt"), "That is gone.")
	errorResult(t, s.Rename(file, "other.txt"), "That name is already in this folder.")

	same := s.Rename(file, " old.txt ")
	okResult(t, same)
	if same["name"] != "old.txt" {
		t.Fatalf("same name result = %#v", same)
	}
	renamed := s.Rename(file, "new.txt")
	okResult(t, renamed)
	if renamed["name"] != "new.txt" {
		t.Fatalf("renamed result = %#v", renamed)
	}
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Fatalf("old file still exists: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "new.txt")); err != nil {
		t.Fatalf("new file missing: %v", err)
	}
}

func TestRemoveUsesTrashAndForgetsCopiedItem(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "trash-me.txt")
	writeTestFile(t, file, "x")
	var trashed []string
	s := New(&deps.Deps{
		TrashPath: func(path string) error {
			trashed = append(trashed, path)
			return os.Remove(path)
		},
	})

	errorResult(t, s.Remove(filepath.Join(dir, "gone.txt")), "That is gone.")
	okResult(t, s.Copy(file))
	okResult(t, s.Remove(file))
	if len(trashed) != 1 || trashed[0] != file {
		t.Fatalf("trashed = %v, want %q", trashed, file)
	}
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Fatalf("removed file still exists: %v", err)
	}
	errorResult(t, s.Paste(dir), "Nothing is copied.")

	failing := filepath.Join(dir, "keep.txt")
	writeTestFile(t, failing, "x")
	s = New(&deps.Deps{
		TrashPath: func(string) error { return errors.New("denied") },
	})
	errorResult(t, s.Remove(failing), "That could not be moved to the Recycle Bin.")
	if _, err := os.Stat(failing); err != nil {
		t.Fatalf("failing trash removed the file: %v", err)
	}
	errorResult(t, New(nil).Remove(failing), "That could not be moved to the Recycle Bin.")
}

func TestOpenUsesPlatformHandler(t *testing.T) {
	var opened []string
	openError := error(nil)
	s := New(&deps.Deps{
		OpenPath: func(path string) error {
			opened = append(opened, path)
			return openError
		},
	})

	errorResult(t, s.Open(""), "Nothing was chosen.")
	okResult(t, s.Open("/tmp/file.txt"))
	if len(opened) != 1 || opened[0] != "/tmp/file.txt" {
		t.Fatalf("opened = %v", opened)
	}

	openError = errors.New("No app can open this file.")
	errorResult(t, s.Open("/tmp/file.txt"), "No app can open this file.")
	openError = errors.New("")
	errorResult(t, s.Open("/tmp/file.txt"), "That file could not be opened.")
	errorResult(t, New(nil).Open("/tmp/file.txt"), "That file could not be opened.")
}
