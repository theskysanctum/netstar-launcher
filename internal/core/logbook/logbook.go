// Package logbook keeps the launcher's log file in <profile>/logs. It is the
// Go port of electron/log.js: one file, rotated when it reaches a megabyte,
// with three older copies kept, and a short tail for the diagnostics report.
package logbook

import (
	"io"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const (
	// FileName is the log file inside the logs folder.
	FileName = "netstar-shell.log"
	maxBytes = 1024 * 1024
	keep     = 3
)

// Folder returns the logs folder inside a profile folder.
func Folder(profileDir string) string {
	return filepath.Join(profileDir, "logs")
}

// FilePath returns the log file path inside a profile folder.
func FilePath(profileDir string) string {
	return filepath.Join(Folder(profileDir), FileName)
}

var (
	mu        sync.Mutex
	active    *rotatingFile
	installed bool
)

type rotatingFile struct {
	path string
	file *os.File
}

// rotate moves netstar-shell.log to .1 and older copies up, keeping three.
func rotate(path string) {
	for index := keep - 1; index >= 1; index-- {
		from := path
		if index > 1 {
			from = path + "." + string(rune('0'+index-1))
		}
		to := path + "." + string(rune('0'+index))
		_ = os.Rename(from, to)
	}
}

func (w *rotatingFile) Write(p []byte) (int, error) {
	mu.Lock()
	defer mu.Unlock()
	if w.file == nil {
		if err := w.open(); err != nil {
			return len(p), nil
		}
	}
	if info, err := w.file.Stat(); err == nil && info.Size()+int64(len(p)) >= maxBytes {
		_ = w.file.Close()
		w.file = nil
		rotate(w.path)
		if err := w.open(); err != nil {
			return len(p), nil
		}
	}
	if w.file != nil {
		_, _ = w.file.Write(p)
	}
	return len(p), nil
}

func (w *rotatingFile) open() error {
	if err := os.MkdirAll(filepath.Dir(w.path), 0o755); err != nil {
		return err
	}
	file, err := os.OpenFile(w.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return err
	}
	w.file = file
	return nil
}

// Install mirrors the standard logger into the profile's log file. A log that
// cannot be written never breaks the thing being logged.
func Install(profileDir string) {
	if profileDir == "" || installed {
		return
	}
	installed = true
	path := FilePath(profileDir)
	active = &rotatingFile{path: path}
	_ = active.open()
	log.SetOutput(io.MultiWriter(os.Stderr, active))
}

// Tail returns the last count non-empty lines of the log, or "" when the file
// cannot be read.
func Tail(profileDir string, count int) string {
	if count <= 0 {
		count = 80
	}
	data, err := os.ReadFile(FilePath(profileDir))
	if err != nil {
		return ""
	}
	lines := strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
	kept := make([]string, 0, count)
	for _, line := range lines {
		if strings.TrimSpace(line) == "" {
			continue
		}
		kept = append(kept, line)
	}
	if len(kept) > count {
		kept = kept[len(kept)-count:]
	}
	return strings.Join(kept, "\n")
}
