//go:build darwin

package platform

import (
	"path/filepath"
	"testing"
)

func TestTrashPathMovesHomeFileToTrashUserFolder(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	source := filepath.Join(home, "note.txt")
	mustWriteTrashFile(t, source, "hello")

	if err := TrashPath(source); err != nil {
		t.Fatal(err)
	}
	mustNotExistTrashPath(t, source)
	if got := mustReadTrashFile(t, filepath.Join(home, ".Trash", "note.txt")); got != "hello" {
		t.Fatalf("trashed file = %q, want hello", got)
	}
}
