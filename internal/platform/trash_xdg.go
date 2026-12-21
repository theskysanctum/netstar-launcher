package platform

import (
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// xdgTrashOptions holds the system facts and callbacks that trashXDG needs.
// Tests replace the device lookup and clock so they need no desktop session
// and no second mounted volume.
type xdgTrashOptions struct {
	home   func() (string, error)
	getenv func(string) string
	uid    int
	device func(string) (uint64, error)
	owned  func(os.FileInfo) bool
	now    func() time.Time
	rename func(oldpath, newpath string) error
}

func xdgDataHome(home func() (string, error), getenv func(string) string) (string, error) {
	if getenv != nil {
		if data := strings.TrimSpace(getenv("XDG_DATA_HOME")); data != "" && filepath.IsAbs(data) {
			return filepath.Clean(data), nil
		}
	}
	if home != nil {
		if dir, err := home(); err == nil && strings.TrimSpace(dir) != "" {
			return filepath.Join(filepath.Clean(dir), ".local", "share"), nil
		}
	}
	return "", errors.New("no home folder for the trash")
}

// trashXDG moves path to the freedesktop.org trash. A file on the same file
// system as the home trash goes to $XDG_DATA_HOME/Trash. A file on another
// volume goes to $topdir/.Trash/$uid when $topdir/.Trash is a real folder
// with the sticky bit, and to $topdir/.Trash-$uid otherwise.
func trashXDG(path string, opts xdgTrashOptions) error {
	if opts.device == nil {
		return errors.New("no device lookup for the trash")
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	if _, err := os.Lstat(absolute); err != nil {
		return err
	}
	parent := filepath.Dir(absolute)
	sourceDev, err := opts.device(parent)
	if err != nil {
		return err
	}
	dataHome, err := xdgDataHome(opts.home, opts.getenv)
	if err != nil {
		return err
	}
	dataDev, err := nearestDevice(dataHome, opts.device)
	if err != nil {
		return err
	}
	if dataDev == sourceDev {
		trashDir := filepath.Join(dataHome, "Trash")
		if err := os.MkdirAll(filepath.Join(trashDir, "files"), 0o700); err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Join(trashDir, "info"), 0o700); err != nil {
			return err
		}
		return moveWithTrashInfo(absolute, trashDir, absolute, opts.now, opts.rename)
	}
	topdir, topDev, err := volumeRoot(parent, opts.device)
	if err != nil {
		return err
	}
	if topDev != sourceDev {
		return errors.New("could not find the volume for the trash")
	}
	trashDir, err := prepareXDGVolumeTrash(topdir, opts.uid, opts.owned)
	if err != nil {
		return err
	}
	relative, err := filepath.Rel(topdir, absolute)
	if err != nil || relative == "." || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return errors.New("could not find the item on this volume")
	}
	return moveWithTrashInfo(absolute, trashDir, relative, opts.now, opts.rename)
}

// prepareXDGVolumeTrash returns the user's trash folder on one volume. It
// follows the freedesktop.org rules and falls back to .Trash-<uid> when the
// shared .Trash folder is absent, unsafe or cannot hold the user folder.
func prepareXDGVolumeTrash(topdir string, uid int, owned func(os.FileInfo) bool) (string, error) {
	shared := filepath.Join(topdir, ".Trash")
	if info, err := os.Lstat(shared); err == nil {
		if info.Mode()&os.ModeSymlink == 0 && info.IsDir() && info.Mode()&os.ModeSticky != 0 {
			userDir := filepath.Join(shared, strconv.Itoa(uid))
			if dir, err := prepareVolumeUserTrash(userDir, owned); err == nil {
				return dir, nil
			}
		}
	} else if !isNotExist(err) {
		return "", err
	}
	userDir := filepath.Join(topdir, ".Trash-"+strconv.Itoa(uid))
	return prepareVolumeUserTrash(userDir, owned)
}

func prepareVolumeUserTrash(dir string, owned func(os.FileInfo) bool) (string, error) {
	if err := ensureRealDir(dir, 0o700, owned, true); err != nil {
		return "", err
	}
	for _, name := range []string{"files", "info"} {
		if err := ensureRealDir(filepath.Join(dir, name), 0o700, nil, false); err != nil {
			return "", err
		}
	}
	return dir, nil
}

func escapedTrashPath(path string) string {
	return (&url.URL{Path: filepath.ToSlash(path)}).EscapedPath()
}

// moveWithTrashInfo creates the .trashinfo file first with O_EXCL, then moves
// the item into the trash files folder. A name that is already full is never
// overwritten.
func moveWithTrashInfo(source, trashDir, original string, now func() time.Time, rename func(string, string) error) error {
	filesDir := filepath.Join(trashDir, "files")
	infoDir := filepath.Join(trashDir, "info")
	if now == nil {
		now = time.Now
	}
	if rename == nil {
		rename = renameNoClobber
	}
	info := fmt.Sprintf("[Trash Info]\nPath=%s\nDeletionDate=%s\n",
		escapedTrashPath(original),
		now().Format("2006-01-02T15:04:05"),
	)
	base := filepath.Base(source)
	for index := 1; ; index++ {
		name := base
		if index > 1 {
			name = fmt.Sprintf("%s.%d", base, index)
		}
		target := filepath.Join(filesDir, name)
		if _, err := os.Lstat(target); err == nil {
			continue
		} else if !isNotExist(err) {
			return err
		}
		infoPath := filepath.Join(infoDir, name+".trashinfo")
		file, err := os.OpenFile(infoPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if err != nil {
			if isExists(err) {
				continue
			}
			return err
		}
		if _, err := io.WriteString(file, info); err != nil {
			file.Close()
			_ = os.Remove(infoPath)
			return err
		}
		if err := file.Close(); err != nil {
			_ = os.Remove(infoPath)
			return err
		}
		if _, err := os.Lstat(target); err == nil {
			_ = os.Remove(infoPath)
			continue
		} else if !isNotExist(err) {
			_ = os.Remove(infoPath)
			return err
		}
		err = rename(source, target)
		if err == nil {
			return nil
		}
		_ = os.Remove(infoPath)
		if isExists(err) {
			continue
		}
		return err
	}
}
