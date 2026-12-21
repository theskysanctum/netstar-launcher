package platform

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func darwinTestOptions(home string, uid int, volumes ...string) darwinTrashOptions {
	return darwinTrashOptions{
		home:   func() (string, error) { return home, nil },
		uid:    uid,
		device: fakeTrashDevices(volumes...),
	}
}

func TestDarwinTrashMovesHomeFileToHomeTrash(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	source := filepath.Join(home, "Documents", "note.txt")
	mustWriteTrashFile(t, source, "hello")

	if err := trashDarwin(source, darwinTestOptions(home, 501)); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, source)
	trashDir := filepath.Join(home, ".Trash")
	if got := mustReadTrashFile(t, filepath.Join(trashDir, "note.txt")); got != "hello" {
		t.Fatalf("trashed file = %q, want hello", got)
	}
	requireTrashMode(t, trashDir, 0o700)
}

func TestDarwinTrashMovesExternalFileToVolumeTrashes(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	if err := os.MkdirAll(home, 0o755); err != nil {
		t.Fatal(err)
	}
	volume := filepath.Join(root, "volume")
	source := filepath.Join(volume, "DCIM", "photo.jpg")
	mustWriteTrashFile(t, source, "jpeg")

	if err := trashDarwin(source, darwinTestOptions(home, 501, volume)); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, source)
	mustNotExistTrashPath(t, filepath.Join(home, ".Trash"))
	trashes := filepath.Join(volume, ".Trashes")
	userTrash := filepath.Join(trashes, "501")
	if got := mustReadTrashFile(t, filepath.Join(userTrash, "photo.jpg")); got != "jpeg" {
		t.Fatalf("trashed file = %q, want jpeg", got)
	}
	requireTrashMode(t, userTrash, 0o700)
	requireTrashSticky(t, trashes)
}

func TestDarwinTrashMovesExternalFolder(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	volume := filepath.Join(root, "volume")
	folder := filepath.Join(volume, "project")
	mustWriteTrashFile(t, filepath.Join(folder, "plan.txt"), "plan")

	if err := trashDarwin(folder, darwinTestOptions(home, 501, volume)); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, folder)
	userTrash := filepath.Join(volume, ".Trashes", "501")
	if got := mustReadTrashFile(t, filepath.Join(userTrash, "project", "plan.txt")); got != "plan" {
		t.Fatalf("trashed folder plan = %q, want plan", got)
	}
}

func TestDarwinTrashNamesExternalCollisions(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	volume := filepath.Join(root, "volume")
	userTrash := filepath.Join(volume, ".Trashes", "501")
	mustWriteTrashFile(t, filepath.Join(userTrash, "report.txt"), "old report")
	mustWriteTrashFile(t, filepath.Join(userTrash, ".bashrc"), "old bashrc")
	opts := darwinTestOptions(home, 501, volume)

	source := filepath.Join(volume, "report.txt")
	mustWriteTrashFile(t, source, "new report")
	if err := trashDarwin(source, opts); err != nil {
		t.Fatal(err)
	}
	if got := mustReadTrashFile(t, filepath.Join(userTrash, "report.txt")); got != "old report" {
		t.Fatalf("old report = %q, want old report", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(userTrash, "report 2.txt")); got != "new report" {
		t.Fatalf("renamed report = %q, want new report", got)
	}

	mustWriteTrashFile(t, source, "newer report")
	if err := trashDarwin(source, opts); err != nil {
		t.Fatal(err)
	}
	if got := mustReadTrashFile(t, filepath.Join(userTrash, "report 3.txt")); got != "newer report" {
		t.Fatalf("third report = %q, want newer report", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(userTrash, "report 2.txt")); got != "new report" {
		t.Fatalf("second report changed: %q", got)
	}

	dotfile := filepath.Join(volume, ".bashrc")
	mustWriteTrashFile(t, dotfile, "new bashrc")
	if err := trashDarwin(dotfile, opts); err != nil {
		t.Fatal(err)
	}
	if got := mustReadTrashFile(t, filepath.Join(userTrash, ".bashrc")); got != "old bashrc" {
		t.Fatalf("old bashrc = %q, want old bashrc", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(userTrash, ".bashrc 2")); got != "new bashrc" {
		t.Fatalf("renamed bashrc = %q, want new bashrc", got)
	}
}

func TestDarwinTrashRetriesWhenRenameFindsACompetingName(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	volume := filepath.Join(root, "volume")
	source := filepath.Join(volume, "note.txt")
	mustWriteTrashFile(t, source, "new")
	opts := darwinTestOptions(home, 501, volume)
	calls := 0
	opts.rename = func(oldpath, newpath string) error {
		calls++
		if calls == 1 {
			mustWriteTrashFile(t, newpath, "competing")
			return fs.ErrExist
		}
		return os.Rename(oldpath, newpath)
	}

	if err := trashDarwin(source, opts); err != nil {
		t.Fatal(err)
	}
	if calls != 2 {
		t.Fatalf("rename calls = %d, want 2", calls)
	}
	mustNotExistTrashPath(t, source)
	userTrash := filepath.Join(volume, ".Trashes", "501")
	if got := mustReadTrashFile(t, filepath.Join(userTrash, "note.txt")); got != "competing" {
		t.Fatalf("competing file = %q", got)
	}
	if got := mustReadTrashFile(t, filepath.Join(userTrash, "note 2.txt")); got != "new" {
		t.Fatalf("retried file = %q, want new", got)
	}
}

func TestDarwinTrashRejectsSymlinkTrashFolders(t *testing.T) {
	t.Run("volume .Trashes", func(t *testing.T) {
		root := t.TempDir()
		home := filepath.Join(root, "home")
		volume := filepath.Join(root, "volume")
		source := filepath.Join(volume, "note.txt")
		mustWriteTrashFile(t, source, "hello")
		trap := filepath.Join(root, "trap")
		if err := os.MkdirAll(trap, 0o755); err != nil {
			t.Fatal(err)
		}
		requireTrashSymlink(t, trap, filepath.Join(volume, ".Trashes"))
		if err := trashDarwin(source, darwinTestOptions(home, 501, volume)); err == nil {
			t.Fatal("trashDarwin accepted a symbolic link for .Trashes")
		}
		if got := mustReadTrashFile(t, source); got != "hello" {
			t.Fatalf("source changed to %q", got)
		}
		mustNotExistTrashPath(t, filepath.Join(trap, "501"))
	})

	t.Run("user folder", func(t *testing.T) {
		root := t.TempDir()
		home := filepath.Join(root, "home")
		volume := filepath.Join(root, "volume")
		source := filepath.Join(volume, "note.txt")
		mustWriteTrashFile(t, source, "hello")
		trashes := filepath.Join(volume, ".Trashes")
		if err := os.MkdirAll(trashes, 0o755); err != nil {
			t.Fatal(err)
		}
		trap := filepath.Join(root, "trap")
		if err := os.MkdirAll(trap, 0o755); err != nil {
			t.Fatal(err)
		}
		requireTrashSymlink(t, trap, filepath.Join(trashes, "501"))
		if err := trashDarwin(source, darwinTestOptions(home, 501, volume)); err == nil {
			t.Fatal("trashDarwin accepted a symbolic link for the user Trash folder")
		}
		if got := mustReadTrashFile(t, source); got != "hello" {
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

	t.Run("home .Trash", func(t *testing.T) {
		root := t.TempDir()
		home := filepath.Join(root, "home")
		source := filepath.Join(home, "note.txt")
		mustWriteTrashFile(t, source, "hello")
		trap := filepath.Join(root, "trap")
		if err := os.MkdirAll(trap, 0o755); err != nil {
			t.Fatal(err)
		}
		requireTrashSymlink(t, trap, filepath.Join(home, ".Trash"))
		if err := trashDarwin(source, darwinTestOptions(home, 501)); err == nil {
			t.Fatal("trashDarwin accepted a symbolic link for the home Trash folder")
		}
		if got := mustReadTrashFile(t, source); got != "hello" {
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

func TestDarwinTrashWithoutHomeFails(t *testing.T) {
	source := filepath.Join(t.TempDir(), "note.txt")
	mustWriteTrashFile(t, source, "hello")
	opts := darwinTrashOptions{
		home:   func() (string, error) { return "", errors.New("no home") },
		uid:    501,
		device: fakeTrashDevices(),
	}
	err := trashDarwin(source, opts)
	if err == nil || err.Error() != "no home folder for the Trash" {
		t.Fatalf("error = %v, want no home folder for the Trash", err)
	}
	if got := mustReadTrashFile(t, source); got != "hello" {
		t.Fatalf("source changed to %q", got)
	}
}
