//go:build linux

package platform

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestTrashPathMovesHomeFileToXDGTrash(t *testing.T) {
	root := t.TempDir()
	home := filepath.Join(root, "home")
	dataHome := filepath.Join(root, "data")
	if err := os.MkdirAll(home, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HOME", home)
	t.Setenv("XDG_DATA_HOME", dataHome)
	source := filepath.Join(home, "note.txt")
	mustWriteTrashFile(t, source, "hello")

	if err := TrashPath(source); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, source)
	if got := mustReadTrashFile(t, filepath.Join(dataHome, "Trash", "files", "note.txt")); got != "hello" {
		t.Fatalf("trashed file = %q, want hello", got)
	}
	info := mustReadTrashFile(t, filepath.Join(dataHome, "Trash", "info", "note.txt.trashinfo"))
	wantPrefix := "[Trash Info]\nPath=" + escapedTrashPath(source) + "\nDeletionDate="
	if !strings.HasPrefix(info, wantPrefix) {
		t.Fatalf("info = %q, want prefix %q", info, wantPrefix)
	}
}
