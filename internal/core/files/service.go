// Package files is the portable backend of NetStar Launcher's file manager. It
// ports electron/files.js: the places this PC has, one folder's entries, copying
// and pasting, renaming, moving to the trash, and opening a file in its own app.
package files

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"unicode"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

// Entry is one row in a pane: a home folder, a drive, a folder or a file.
type Entry struct {
	Name    string `json:"name"`
	Path    string `json:"path"`
	Dir     bool   `json:"dir"`
	Drive   bool   `json:"drive,omitempty"`
	Size    int64  `json:"size"`
	Changed int64  `json:"changed"`
	Total   uint64 `json:"total,omitempty"`
	Free    uint64 `json:"free,omitempty"`
}

// Places is the answer for This PC: the user's home folders and the drives.
type Places struct {
	Folders []Entry `json:"folders"`
	Drives  []Entry `json:"drives"`
}

// ListResult is the answer for one folder.
type ListResult struct {
	OK      bool    `json:"ok"`
	Error   string  `json:"error,omitempty"`
	Path    string  `json:"path"`
	Parent  string  `json:"parent"`
	Entries []Entry `json:"entries"`
}

var homeFolders = []string{"Desktop", "Documents", "Downloads", "Pictures", "Music", "Videos"}

// Service is the file manager backend behind the shell.
type Service struct {
	d    *deps.Deps
	home func() (string, error)

	mu     sync.Mutex
	copied string
}

// New returns the file manager service.
func New(d *deps.Deps) *Service {
	if d == nil {
		d = &deps.Deps{}
	}
	return &Service{d: d, home: os.UserHomeDir}
}

// Places returns the existing home folders in a fixed order and the drives.
func (s *Service) Places() Places {
	out := Places{Folders: []Entry{}, Drives: []Entry{}}
	homeFn := s.home
	if homeFn == nil {
		homeFn = os.UserHomeDir
	}
	home, err := homeFn()
	if err == nil && home != "" {
		for _, name := range homeFolders {
			full := filepath.Join(home, name)
			info, statErr := os.Stat(full)
			if statErr == nil && info.IsDir() {
				out.Folders = append(out.Folders, Entry{Name: name, Path: full, Dir: true})
			}
		}
	}
	if s.d != nil && s.d.ListDrives != nil {
		for _, drive := range s.d.ListDrives() {
			out.Drives = append(out.Drives, Entry{
				Name:  drive.Name,
				Path:  drive.Path,
				Dir:   true,
				Drive: true,
				Total: drive.Total,
				Free:  drive.Free,
			})
		}
		sort.SliceStable(out.Drives, func(i, j int) bool {
			return strings.ToLower(out.Drives[i].Name) < strings.ToLower(out.Drives[j].Name)
		})
	}
	return out
}

func parentOf(full string) string {
	parent := filepath.Dir(full)
	if parent == full {
		return ""
	}
	return parent
}

func describeFolderError(err error) string {
	switch {
	case errors.Is(err, fs.ErrPermission):
		return "That folder is not open to you."
	case errors.Is(err, fs.ErrNotExist):
		return "That folder is gone."
	default:
		return "That folder could not be read."
	}
}

// List reads one folder: sub-folders first, then files, each with its size and
// modification time. An entry that cannot be stated is left out.
func (s *Service) List(folder string) ListResult {
	full, err := filepath.Abs(folder)
	if err != nil {
		return ListResult{OK: false, Error: "That folder could not be read.", Entries: []Entry{}}
	}
	items, err := os.ReadDir(full)
	if err != nil {
		return ListResult{
			OK:      false,
			Error:   describeFolderError(err),
			Path:    full,
			Parent:  parentOf(full),
			Entries: []Entry{},
		}
	}
	entries := make([]Entry, 0, len(items))
	for _, item := range items {
		target := filepath.Join(full, item.Name())
		info, statErr := os.Stat(target)
		if statErr != nil {
			continue
		}
		entries = append(entries, Entry{
			Name:    item.Name(),
			Path:    target,
			Dir:     info.IsDir(),
			Size:    info.Size(),
			Changed: info.ModTime().UnixMilli(),
		})
	}
	sort.SliceStable(entries, func(i, j int) bool {
		a, b := entries[i], entries[j]
		if a.Dir != b.Dir {
			return a.Dir
		}
		return naturalLess(a.Name, b.Name)
	})
	return ListResult{OK: true, Path: full, Parent: parentOf(full), Entries: entries}
}

// naturalLess compares names the way the page's localeCompare with numeric
// order does: case-insensitive, with digit runs compared by value.
func naturalLess(a, b string) bool {
	ar, br := []rune(strings.ToLower(a)), []rune(strings.ToLower(b))
	i, j := 0, 0
	for i < len(ar) && j < len(br) {
		if unicode.IsDigit(ar[i]) && unicode.IsDigit(br[j]) {
			si := i
			for i < len(ar) && unicode.IsDigit(ar[i]) {
				i++
			}
			sj := j
			for j < len(br) && unicode.IsDigit(br[j]) {
				j++
			}
			aDigits := strings.TrimLeft(string(ar[si:i]), "0")
			bDigits := strings.TrimLeft(string(br[sj:j]), "0")
			if len(aDigits) != len(bDigits) {
				return len(aDigits) < len(bDigits)
			}
			if aDigits != bDigits {
				return aDigits < bDigits
			}
			if i-si != j-sj {
				return i-si < j-sj
			}
			continue
		}
		if ar[i] != br[j] {
			return ar[i] < br[j]
		}
		i++
		j++
	}
	if len(ar)-i != len(br)-j {
		return len(ar)-i < len(br)-j
	}
	return a < b
}

func exists(target string) bool {
	_, err := os.Stat(target)
	return err == nil
}

// pathExt follows Node's path.extname rule so a dotfile such as ".bashrc" has
// no extension and " (copy)" goes after the whole name.
func pathExt(base string) string {
	ext := filepath.Ext(base)
	if ext == base {
		return ""
	}
	return ext
}

// freeName picks the name a copy takes in its folder: the same name, then
// " (copy)", then " (copy 2)" and so on.
func freeName(folder, base string) string {
	ext := pathExt(base)
	stem := strings.TrimSuffix(base, ext)
	candidate := filepath.Join(folder, base)
	for index := 1; exists(candidate); index++ {
		suffix := " (copy)"
		if index > 1 {
			suffix = " (copy " + strconv.Itoa(index) + ")"
		}
		candidate = filepath.Join(folder, stem+suffix+ext)
	}
	return candidate
}

func copyProblem(err error) string {
	switch {
	case errors.Is(err, fs.ErrExist):
		return "There is already one with that name."
	case errors.Is(err, fs.ErrPermission):
		return "That is not open to you."
	default:
		return "That could not be copied."
	}
}

// Copy puts one item aside, to be pasted into whichever folder is shown next.
func (s *Service) Copy(source string) map[string]any {
	full, err := filepath.Abs(source)
	if err != nil || !exists(full) {
		return map[string]any{"ok": false, "error": "That is gone."}
	}
	s.mu.Lock()
	s.copied = full
	s.mu.Unlock()
	return map[string]any{"ok": true, "name": filepath.Base(full)}
}

// Paste copies the item put aside into this folder under a free name.
func (s *Service) Paste(folder string) map[string]any {
	s.mu.Lock()
	source := s.copied
	s.mu.Unlock()
	if source == "" {
		return map[string]any{"ok": false, "error": "Nothing is copied."}
	}
	if !exists(source) {
		s.mu.Lock()
		if s.copied == source {
			s.copied = ""
		}
		s.mu.Unlock()
		return map[string]any{"ok": false, "error": "The copied item is gone."}
	}
	target, err := filepath.Abs(folder)
	if err != nil {
		return map[string]any{"ok": false, "error": "That could not be copied."}
	}
	if rel, relErr := filepath.Rel(source, target); relErr == nil {
		if rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && !filepath.IsAbs(rel)) {
			return map[string]any{"ok": false, "error": "A folder cannot be copied into itself."}
		}
	}
	destination := freeName(target, filepath.Base(source))
	if err := copyPath(source, destination); err != nil {
		return map[string]any{"ok": false, "error": copyProblem(err)}
	}
	return map[string]any{"ok": true, "name": filepath.Base(destination)}
}

func copyPath(source, destination string) error {
	info, err := os.Lstat(source)
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		target, err := os.Readlink(source)
		if err != nil {
			return err
		}
		return os.Symlink(target, destination)
	}
	if info.IsDir() {
		if err := os.Mkdir(destination, info.Mode().Perm()); err != nil {
			return err
		}
		items, err := os.ReadDir(source)
		if err != nil {
			return err
		}
		for _, item := range items {
			if err := copyPath(filepath.Join(source, item.Name()), filepath.Join(destination, item.Name())); err != nil {
				return err
			}
		}
		return nil
	}
	input, err := os.Open(source)
	if err != nil {
		return err
	}
	defer input.Close()
	output, err := os.OpenFile(destination, os.O_WRONLY|os.O_CREATE|os.O_EXCL, info.Mode().Perm())
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(output, input)
	closeErr := output.Close()
	if copyErr != nil {
		_ = os.Remove(destination)
		return copyErr
	}
	if closeErr != nil {
		return closeErr
	}
	return nil
}

// Rename gives one item a new name in the folder it is in. The name cannot
// leave that folder.
func (s *Service) Rename(target, name string) map[string]any {
	wanted := strings.TrimSpace(name)
	if wanted == "" {
		return map[string]any{"ok": false, "error": "Type a name."}
	}
	if wanted == "." || wanted == ".." {
		return map[string]any{"ok": false, "error": "That is not a name."}
	}
	if strings.ContainsAny(wanted, `\/:*?"<>|`) {
		return map[string]any{"ok": false, "error": `A name cannot hold any of \ / : * ? " < > |`}
	}
	full, err := filepath.Abs(target)
	if err != nil || !exists(full) {
		return map[string]any{"ok": false, "error": "That is gone."}
	}
	next := filepath.Join(filepath.Dir(full), wanted)
	if next == full {
		return map[string]any{"ok": true, "name": wanted}
	}
	if exists(next) {
		return map[string]any{"ok": false, "error": "That name is already in this folder."}
	}
	if err := os.Rename(full, next); err != nil {
		return map[string]any{"ok": false, "error": "That could not be renamed."}
	}
	return map[string]any{"ok": true, "name": wanted}
}

// Remove moves one item to the OS trash, so a mistaken press can be taken back.
func (s *Service) Remove(target string) map[string]any {
	full, err := filepath.Abs(target)
	if err != nil || !exists(full) {
		return map[string]any{"ok": false, "error": "That is gone."}
	}
	if s.d == nil || s.d.TrashPath == nil {
		return map[string]any{"ok": false, "error": "That could not be moved to the Recycle Bin."}
	}
	if err := s.d.TrashPath(full); err != nil {
		return map[string]any{"ok": false, "error": "That could not be moved to the Recycle Bin."}
	}
	s.mu.Lock()
	if s.copied == full {
		s.copied = ""
	}
	s.mu.Unlock()
	return map[string]any{"ok": true}
}

// Open opens one file with the app that owns it.
func (s *Service) Open(target string) map[string]any {
	if target == "" {
		return map[string]any{"ok": false, "error": "Nothing was chosen."}
	}
	if s.d == nil || s.d.OpenPath == nil {
		return map[string]any{"ok": false, "error": "That file could not be opened."}
	}
	if err := s.d.OpenPath(target); err != nil {
		message := strings.TrimSpace(err.Error())
		if message == "" {
			message = "That file could not be opened."
		}
		return map[string]any{"ok": false, "error": message}
	}
	return map[string]any{"ok": true}
}
