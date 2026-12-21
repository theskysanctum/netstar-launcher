package platform

import (
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func trashTestNow() time.Time {
	return time.Date(2026, 12, 20, 9, 30, 45, 0, time.UTC)
}

func mustWriteTrashFile(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func mustReadTrashFile(t *testing.T, path string) string {
	t.Helper()
	body, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	return string(body)
}

func mustNotExistTrashPath(t *testing.T, path string) {
	t.Helper()
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Fatalf("%s exists, want it gone (err = %v)", path, err)
	}
}

// fakeTrashDevices gives every folder the device number 1, except the given
// volume roots and their children, which get 2, 3 and so on.
func fakeTrashDevices(volumes ...string) func(string) (uint64, error) {
	roots := make([]string, 0, len(volumes))
	for _, volume := range volumes {
		roots = append(roots, filepath.Clean(volume))
	}
	separator := string(filepath.Separator)
	return func(path string) (uint64, error) {
		clean := filepath.Clean(path)
		if _, err := os.Stat(clean); err != nil {
			return 0, err
		}
		for index, root := range roots {
			if clean == root || strings.HasPrefix(clean, root+separator) {
				return uint64(index + 2), nil
			}
		}
		return 1, nil
	}
}

func wantTrashInfo(original string) string {
	return "[Trash Info]\nPath=" +
		(&url.URL{Path: filepath.ToSlash(original)}).EscapedPath() +
		"\nDeletionDate=2026-12-20T09:30:45\n"
}

func requireTrashSymlink(t *testing.T, target, link string) {
	t.Helper()
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("symbolic links are not available: %v", err)
	}
}

func requireTrashMode(t *testing.T, path string, want os.FileMode) {
	t.Helper()
	if runtime.GOOS == "windows" {
		return
	}
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != want {
		t.Fatalf("%s mode = %v, want %v", path, info.Mode().Perm(), want)
	}
}

func requireTrashSticky(t *testing.T, path string) {
	t.Helper()
	if runtime.GOOS == "windows" {
		return
	}
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode()&os.ModeSticky == 0 {
		t.Fatalf("%s mode = %v, want the sticky bit", path, info.Mode())
	}
}
