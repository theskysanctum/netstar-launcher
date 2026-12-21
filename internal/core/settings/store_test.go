package settings

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDefaultDirUsesUserConfigDir(t *testing.T) {
	base, err := os.UserConfigDir()
	if err != nil {
		t.Fatalf("UserConfigDir: %v", err)
	}
	got, err := DefaultDir()
	if err != nil {
		t.Fatalf("DefaultDir: %v", err)
	}
	want := filepath.Join(base, ProfileFolder)
	if got != want {
		t.Fatalf("DefaultDir = %q, want %q", got, want)
	}
}
