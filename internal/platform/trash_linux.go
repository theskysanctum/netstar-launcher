//go:build linux

package platform

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
)

// TrashPath moves one file or folder to the freedesktop.org trash. Files on
// the same file system as the home trash use $XDG_DATA_HOME/Trash. Files on
// another volume use the .Trash or .Trash-<uid> folder at the volume root.
func TrashPath(path string) error {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	uid := os.Getuid()
	return trashXDG(absolute, xdgTrashOptions{
		home:   os.UserHomeDir,
		getenv: os.Getenv,
		uid:    uid,
		device: linuxDevice,
		owned:  linuxOwner(uid),
		now:    time.Now,
		rename: renameNoReplace,
	})
}

func linuxDevice(path string) (uint64, error) {
	info, err := os.Stat(path)
	if err != nil {
		return 0, err
	}
	stats, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return 0, errors.New("no device for " + path)
	}
	return uint64(stats.Dev), nil
}

func linuxOwner(uid int) func(os.FileInfo) bool {
	return func(info os.FileInfo) bool {
		stats, ok := info.Sys().(*syscall.Stat_t)
		return ok && int(stats.Uid) == uid
	}
}

func renameNoReplace(oldpath, newpath string) error {
	err := unix.Renameat2(unix.AT_FDCWD, oldpath, unix.AT_FDCWD, newpath, unix.RENAME_NOREPLACE)
	if err == nil {
		return nil
	}
	if errors.Is(err, unix.EEXIST) {
		return fs.ErrExist
	}
	if errors.Is(err, unix.ENOSYS) || errors.Is(err, unix.EINVAL) || errors.Is(err, unix.EOPNOTSUPP) {
		return renameNoClobber(oldpath, newpath)
	}
	return err
}
