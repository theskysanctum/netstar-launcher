package pad

import (
	"os"
	"path/filepath"
	"strings"
)

func processID() int { return os.Getpid() }

func filepathBase(path string) string {
	return filepath.Base(strings.ReplaceAll(path, "\\", "/"))
}
