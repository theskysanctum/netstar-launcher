package platform

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func xdgTestOptions(home string, uid int, volumes ...string) xdgTrashOptions {
	return xdgTrashOptions{
		home:   func() (string, error) { return home, nil },
		getenv: func(string) string { return "" },
		uid:    uid,
		device: fakeTrashDevices(volumes...),
		now:    trashTestNow,
	}
}

func TestXDGTrashMovesHomeFileWithInfo(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	dataHome := filepath.Join(home, ".local", "share")
	source := filepath.Join(home, "Documents", "my note #1.txt")
	mustWriteTrashFile(t, source, "hello")

	if err := trashXDG(source, xdgTestOptions(home, 1000)); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, source)
	if got := mustReadTrashFile(t, filepath.Join(dataHome, "Trash", "files", "my note #1.txt")); got != "hello" {
		t.Fatalf("trashed file = %q, want hello", got)
	}
	info := mustReadTrashFile(t, filepath.Join(dataHome, "Trash", "info", "my note #1.txt.trashinfo"))
	if info != wantTrashInfo(source) {
		t.Fatalf("info = %q, want %q", info, wantTrashInfo(source))
	}
	if !strings.Contains(info, "my%20note%20%231.txt") {
		t.Fatalf("info path is not escaped: %q", info)
	}
	if runtime.GOOS != "windows" && !strings.HasPrefix(info, "[Trash Info]\nPath=/") {
		t.Fatalf("home trash path is not absolute: %q", info)
	}
}

func TestXDGTrashMovesExternalFileWithRelativePath(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	if err := os.MkdirAll(home, 0o755); err != nil {
		t.Fatal(err)
	}
	volume := filepath.Join(root, "volume")
	source := filepath.Join(volume, "photos", "my note#1.txt")
	mustWriteTrashFile(t, source, "hello")

	if err := trashXDG(source, xdgTestOptions(home, 1000, volume)); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, source)
	dataHome := filepath.Join(home, ".local", "share")
	mustNotExistTrashPath(t, dataHome)
	trashRoot := filepath.Join(volume, ".Trash-1000")
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "my note#1.txt")); got != "hello" {
		t.Fatalf("trashed file = %q, want hello", got)
	}
	info := mustReadTrashFile(t, filepath.Join(trashRoot, "info", "my note#1.txt.trashinfo"))
	want := wantTrashInfo(filepath.Join("photos", "my note#1.txt"))
	if info != want {
		t.Fatalf("info = %q, want %q", info, want)
	}
	if !strings.Contains(info, "\nPath=photos/my%20note%231.txt\n") {
		t.Fatalf("info path is not relative and escaped: %q", info)
	}
	requireTrashMode(t, trashRoot, 0o700)
	requireTrashMode(t, filepath.Join(trashRoot, "files"), 0o700)
	requireTrashMode(t, filepath.Join(trashRoot, "info"), 0o700)
}

func TestXDGTrashMovesExternalFolder(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	volume := filepath.Join(root, "volume")
	folder := filepath.Join(volume, "project")
	mustWriteTrashFile(t, filepath.Join(folder, "plan.txt"), "plan")

	if err := trashXDG(folder, xdgTestOptions(home, 1000, volume)); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, folder)
	trashRoot := filepath.Join(volume, ".Trash-1000")
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "project", "plan.txt")); got != "plan" {
		t.Fatalf("trashed folder plan = %q, want plan", got)
	}
	if info := mustReadTrashFile(t, filepath.Join(trashRoot, "info", "project.trashinfo")); info != wantTrashInfo("project") {
		t.Fatalf("info = %q, want %q", info, wantTrashInfo("project"))
	}
}

func TestXDGTrashUsesSharedTrashWhenSticky(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("sticky folders need a Unix-like file system")
	}
	root := t.TempDir()
	home := filepath.Join(root, "home")
	volume := filepath.Join(root, "volume")
	source := filepath.Join(volume, "note.txt")
	mustWriteTrashFile(t, source, "hello")
	shared := filepath.Join(volume, ".Trash")
	if err := os.MkdirAll(shared, 0o777); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(shared, os.ModeSticky|0o777); err != nil {
		t.Fatal(err)
	}

	if err := trashXDG(source, xdgTestOptions(home, 1000, volume)); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, source)
	trashRoot := filepath.Join(shared, "1000")
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "note.txt")); got != "hello" {
		t.Fatalf("trashed file = %q, want hello", got)
	}
	if info := mustReadTrashFile(t, filepath.Join(trashRoot, "info", "note.txt.trashinfo")); info != wantTrashInfo("note.txt") {
		t.Fatalf("info = %q, want %q", info, wantTrashInfo("note.txt"))
	}
	mustNotExistTrashPath(t, filepath.Join(volume, ".Trash-1000"))
	requireTrashMode(t, trashRoot, 0o700)
}

func TestXDGTrashFallsBackFromUnsafeSharedTrash(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("sticky folders need a Unix-like file system")
	}
	cases := []struct {
		name  string
		setup func(t *testing.T, root, volume string)
	}{
		{
			name: "no sticky bit",
			setup: func(t *testing.T, root, volume string) {
				shared := filepath.Join(volume, ".Trash")
				if err := os.MkdirAll(shared, 0o777); err != nil {
					t.Fatal(err)
				}
				if err := os.Chmod(shared, 0o777); err != nil {
					t.Fatal(err)
				}
			},
		},
		{
			name: "plain file",
			setup: func(t *testing.T, root, volume string) {
				mustWriteTrashFile(t, filepath.Join(volume, ".Trash"), "not a folder")
			},
		},
		{
			name: "symlink",
			setup: func(t *testing.T, root, volume string) {
				trap := filepath.Join(root, "trap")
				if err := os.MkdirAll(trap, 0o755); err != nil {
					t.Fatal(err)
				}
				requireTrashSymlink(t, trap, filepath.Join(volume, ".Trash"))
			},
		},
		{
			name: "user folder is a symlink",
			setup: func(t *testing.T, root, volume string) {
				trap := filepath.Join(root, "trap")
				if err := os.MkdirAll(trap, 0o755); err != nil {
					t.Fatal(err)
				}
				shared := filepath.Join(volume, ".Trash")
				if err := os.MkdirAll(shared, 0o777); err != nil {
					t.Fatal(err)
				}
				if err := os.Chmod(shared, os.ModeSticky|0o777); err != nil {
					t.Fatal(err)
				}
				requireTrashSymlink(t, trap, filepath.Join(shared, "1000"))
			},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			home := filepath.Join(root, "home")
			volume := filepath.Join(root, "volume")
			if err := os.MkdirAll(volume, 0o755); err != nil {
				t.Fatal(err)
			}
			tc.setup(t, root, volume)
			source := filepath.Join(volume, "note.txt")
			mustWriteTrashFile(t, source, "hello")

			if err := trashXDG(source, xdgTestOptions(home, 1000, volume)); err != nil {
				t.Fatal(err)
			}
			mustNotExistTrashPath(t, source)
			trashRoot := filepath.Join(volume, ".Trash-1000")
			if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "note.txt")); got != "hello" {
				t.Fatalf("trashed file = %q, want hello", got)
			}
			mustNotExistTrashPath(t, filepath.Join(root, "trap", "1000"))
		})
	}
}

func TestXDGTrashFallsBackWhenSharedUserFolderBelongsToAnotherUser(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("sticky folders need a Unix-like file system")
	}
	root := t.TempDir()
	home := filepath.Join(root, "home")
	volume := filepath.Join(root, "volume")
	source := filepath.Join(volume, "note.txt")
	mustWriteTrashFile(t, source, "hello")
	shared := filepath.Join(volume, ".Trash")
	if err := os.MkdirAll(shared, 0o777); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(shared, os.ModeSticky|0o777); err != nil {
		t.Fatal(err)
	}
	otherUser := filepath.Join(shared, "1000")
	if err := os.MkdirAll(otherUser, 0o700); err != nil {
		t.Fatal(err)
	}
	opts := xdgTestOptions(home, 1000, volume)
	opts.owned = func(info os.FileInfo) bool { return info.Name() != "1000" }

	if err := trashXDG(source, opts); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, source)
	if got := mustReadTrashFile(t, filepath.Join(volume, ".Trash-1000", "files", "note.txt")); got != "hello" {
		t.Fatalf("trashed file = %q, want hello", got)
	}
	entries, err := os.ReadDir(otherUser)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("another user's trash folder got %v", entries)
	}
}

func TestXDGTrashDoesNotOverwriteExistingItems(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	volume := filepath.Join(root, "volume")
	trashRoot := filepath.Join(volume, ".Trash-1000")
	mustWriteTrashFile(t, filepath.Join(trashRoot, "files", "note.txt"), "old")
	mustWriteTrashFile(t, filepath.Join(trashRoot, "info", "note.txt.trashinfo"), "old info")
	mustWriteTrashFile(t, filepath.Join(trashRoot, "info", "other.txt.trashinfo"), "taken")
	opts := xdgTestOptions(home, 1000, volume)

	source := filepath.Join(volume, "note.txt")
	mustWriteTrashFile(t, source, "new")
	if err := trashXDG(source, opts); err != nil {
		t.Fatal(err)
	}
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "note.txt")); got != "old" {
		t.Fatalf("old file = %q, want old", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "info", "note.txt.trashinfo")); got != "old info" {
		t.Fatalf("old info = %q, want old info", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "note.txt.2")); got != "new" {
		t.Fatalf("renamed file = %q, want new", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "info", "note.txt.2.trashinfo")); got != wantTrashInfo("note.txt") {
		t.Fatalf("renamed info = %q, want %q", got, wantTrashInfo("note.txt"))
	}

	mustWriteTrashFile(t, source, "newer")
	if err := trashXDG(source, opts); err != nil {
		t.Fatal(err)
	}
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "note.txt.3")); got != "newer" {
		t.Fatalf("third file = %q, want newer", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "info", "note.txt.2.trashinfo")); got != wantTrashInfo("note.txt") {
		t.Fatalf("second info changed: %q", got)
	}

	other := filepath.Join(volume, "other.txt")
	mustWriteTrashFile(t, other, "fresh")
	if err := trashXDG(other, opts); err != nil {
		t.Fatal(err)
	}
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "other.txt.2")); got != "fresh" {
		t.Fatalf("other file = %q, want fresh", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "info", "other.txt.trashinfo")); got != "taken" {
		t.Fatalf("existing info changed: %q", got)
	}
}

func TestXDGTrashRetriesWhenRenameFindsACompetingName(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	volume := filepath.Join(root, "volume")
	source := filepath.Join(volume, "note.txt")
	mustWriteTrashFile(t, source, "new")
	opts := xdgTestOptions(home, 1000, volume)
	calls := 0
	opts.rename = func(oldpath, newpath string) error {
		calls++
		if calls == 1 {
			mustWriteTrashFile(t, newpath, "competing")
			return fs.ErrExist
		}
		return os.Rename(oldpath, newpath)
	}

	if err := trashXDG(source, opts); err != nil {
		t.Fatal(err)
	}
	if calls != 2 {
		t.Fatalf("rename calls = %d, want 2", calls)
	}
	mustNotExistTrashPath(t, source)
	trashRoot := filepath.Join(volume, ".Trash-1000")
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "note.txt")); got != "competing" {
		t.Fatalf("competing file = %q", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "files", "note.txt.2")); got != "new" {
		t.Fatalf("retried file = %q, want new", got)
	}
	mustNotExistTrashPath(t, filepath.Join(trashRoot, "info", "note.txt.trashinfo"))
	if got := mustReadTrashFile(t, filepath.Join(trashRoot, "info", "note.txt.2.trashinfo")); got != wantTrashInfo("note.txt") {
		t.Fatalf("info = %q, want %q", got, wantTrashInfo("note.txt"))
	}
}

func TestXDGTrashRejectsUnsafeUserTrashFolder(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	volume := filepath.Join(root, "volume")
	source := filepath.Join(volume, "note.txt")
	mustWriteTrashFile(t, source, "hello")

	t.Run("symlink", func(t *testing.T) {
		subRoot := t.TempDir()
		subHome := filepath.Join(subRoot, "home")
		subVolume := filepath.Join(subRoot, "volume")
		subSource := filepath.Join(subVolume, "note.txt")
		mustWriteTrashFile(t, subSource, "hello")
		trap := filepath.Join(subRoot, "trap")
		if err := os.MkdirAll(trap, 0o755); err != nil {
			t.Fatal(err)
		}
		requireTrashSymlink(t, trap, filepath.Join(subVolume, ".Trash-1000"))
		if err := trashXDG(subSource, xdgTestOptions(subHome, 1000, subVolume)); err == nil {
			t.Fatal("trashXDG accepted a symbolic link as the trash folder")
		}
		if got := mustReadTrashFile(t, subSource); got != "hello" {
			t.Fatalf("source changed to %q", got)
		}
		entries, err := os.ReadDir(trap)
		if err != nil {
			t.Fatal(err)
		}
		if len(entries) != 0 {
			t.Fatalf("trap folder got %v", entries)
		}
	})

	t.Run("plain file", func(t *testing.T) {
		mustWriteTrashFile(t, filepath.Join(volume, ".Trash-1000"), "not a folder")
		if err := trashXDG(source, xdgTestOptions(home, 1000, volume)); err == nil {
			t.Fatal("trashXDG accepted a plain file as the trash folder")
		}
		if got := mustReadTrashFile(t, source); got != "hello" {
			t.Fatalf("source changed to %q", got)
		}
	})

	t.Run("another owner", func(t *testing.T) {
		subRoot := t.TempDir()
		subHome := filepath.Join(subRoot, "home")
		subVolume := filepath.Join(subRoot, "volume")
		subSource := filepath.Join(subVolume, "note.txt")
		mustWriteTrashFile(t, subSource, "hello")
		trashRoot := filepath.Join(subVolume, ".Trash-1000")
		if err := os.MkdirAll(trashRoot, 0o700); err != nil {
			t.Fatal(err)
		}
		opts := xdgTestOptions(subHome, 1000, subVolume)
		opts.owned = func(info os.FileInfo) bool { return info.Name() != ".Trash-1000" }
		if err := trashXDG(subSource, opts); err == nil {
			t.Fatal("trashXDG accepted a trash folder owned by another user")
		}
		if got := mustReadTrashFile(t, subSource); got != "hello" {
			t.Fatalf("source changed to %q", got)
		}
		entries, err := os.ReadDir(trashRoot)
		if err != nil {
			t.Fatal(err)
		}
		if len(entries) != 0 {
			t.Fatalf("other user's trash folder got %v", entries)
		}
	})

	t.Run("files folder is a symlink", func(t *testing.T) {
		subRoot := t.TempDir()
		subHome := filepath.Join(subRoot, "home")
		subVolume := filepath.Join(subRoot, "volume")
		subSource := filepath.Join(subVolume, "note.txt")
		mustWriteTrashFile(t, subSource, "hello")
		trashRoot := filepath.Join(subVolume, ".Trash-1000")
		if err := os.MkdirAll(trashRoot, 0o700); err != nil {
			t.Fatal(err)
		}
		trap := filepath.Join(subRoot, "trap")
		if err := os.MkdirAll(trap, 0o755); err != nil {
			t.Fatal(err)
		}
		requireTrashSymlink(t, trap, filepath.Join(trashRoot, "files"))
		if err := trashXDG(subSource, xdgTestOptions(subHome, 1000, subVolume)); err == nil {
			t.Fatal("trashXDG accepted a symbolic link for the files folder")
		}
		if got := mustReadTrashFile(t, subSource); got != "hello" {
			t.Fatalf("source changed to %q", got)
		}
		entries, err := os.ReadDir(trap)
		if err != nil {
			t.Fatal(err)
		}
		if len(entries) != 0 {
			t.Fatalf("trap folder got %v", entries)
		}
	})
}

func TestXDGTrashWithoutHomeOrDataHomeFails(t *testing.T) {
	source := filepath.Join(t.TempDir(), "note.txt")
	mustWriteTrashFile(t, source, "hello")
	opts := xdgTrashOptions{
		home:   func() (string, error) { return "", errors.New("no home") },
		getenv: func(string) string { return "" },
		uid:    1000,
		device: fakeTrashDevices(),
		now:    trashTestNow,
	}
	err := trashXDG(source, opts)
	if err == nil || err.Error() != "no home folder for the trash" {
		t.Fatalf("error = %v, want no home folder for the trash", err)
	}
	if got := mustReadTrashFile(t, source); got != "hello" {
		t.Fatalf("source changed to %q", got)
	}
}

func TestXDGTrashUsesAbsoluteDataHomeWithoutHome(t *testing.T) {
	root := t.TempDir()
	dataHome := filepath.Join(root, "data")
	source := filepath.Join(root, "docs", "note.txt")
	mustWriteTrashFile(t, source, "hello")
	opts := xdgTrashOptions{
		home: func() (string, error) { return "", errors.New("no home") },
		getenv: func(name string) string {
			if name == "XDG_DATA_HOME" {
				return dataHome
			}
			return ""
		},
		uid:    1000,
		device: fakeTrashDevices(),
		now:    trashTestNow,
	}

	if err := trashXDG(source, opts); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, source)
	if got := mustReadTrashFile(t, filepath.Join(dataHome, "Trash", "files", "note.txt")); got != "hello" {
		t.Fatalf("trashed file = %q, want hello", got)
	}
	if info := mustReadTrashFile(t, filepath.Join(dataHome, "Trash", "info", "note.txt.trashinfo")); info != wantTrashInfo(source) {
		t.Fatalf("info = %q, want %q", info, wantTrashInfo(source))
	}
}

func TestXDGTrashIgnoresRelativeDataHome(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	source := filepath.Join(home, "note.txt")
	mustWriteTrashFile(t, source, "hello")
	opts := xdgTestOptions(home, 1000)
	opts.getenv = func(name string) string {
		if name == "XDG_DATA_HOME" {
			return "relative/data"
		}
		return ""
	}

	if err := trashXDG(source, opts); err != nil {
		t.Fatal(err)
	}
	if got := mustReadTrashFile(t, filepath.Join(home, ".local", "share", "Trash", "files", "note.txt")); got != "hello" {
		t.Fatalf("trashed file = %q, want hello", got)
	}
}
