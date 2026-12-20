//go:build darwin

package platform

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"

	"golang.org/x/sys/unix"
)

// TrashPath moves one file or folder to the macOS Trash. Files on the home
// volume use ~/.Trash. Files on another volume use .Trashes/<uid> at the root
// of that volume.
func TrashPath(path string) error {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	return trashDarwin(absolute, darwinTrashOptions{
		home:   os.UserHomeDir,
		uid:    os.Getuid(),
		device: darwinDevice,
		rename: renameNoReplace,
	})
}

func darwinDevice(path string) (uint64, error) {
	info, err := os.Stat(path)
	if err != nil {
		return 0, err
	}
	stats, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return 0, errors.New("no device for " + path)
	}
	return uint64(uint32(stats.Dev)), nil
}

func renameNoReplace(oldpath, newpath string) error {
	err := unix.RenamexNp(oldpath, newpath, unix.RENAME_EXCL)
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
