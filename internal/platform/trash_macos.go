package platform

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// darwinTrashOptions holds the system facts and callbacks that trashDarwin
// needs. Tests replace the device lookup so they need no desktop session and
// no second mounted volume.
type darwinTrashOptions struct {
	home   func() (string, error)
	uid    int
	device func(string) (uint64, error)
	rename func(oldpath, newpath string) error
}

// trashDarwin moves path to the macOS Trash. A file on the same volume as the
// home folder goes to ~/.Trash. A file on another volume goes to the
// .Trashes/<uid> folder at the root of that volume.
func trashDarwin(path string, opts darwinTrashOptions) error {
	if opts.device == nil {
		return errors.New("no device lookup for the Trash")
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	if _, err := os.Lstat(absolute); err != nil {
		return err
	}
	if opts.home == nil {
		return errors.New("no home folder for the Trash")
	}
	home, err := opts.home()
	if err != nil || strings.TrimSpace(home) == "" {
		return errors.New("no home folder for the Trash")
	}
	home = filepath.Clean(home)
	parent := filepath.Dir(absolute)
	sourceDev, err := opts.device(parent)
	if err != nil {
		return err
	}
	homeDev, err := nearestDevice(home, opts.device)
	if err != nil {
		return err
	}
	if sourceDev == homeDev {
		trashDir := filepath.Join(home, ".Trash")
		if err := ensureRealDir(trashDir, 0o700, nil, false); err != nil {
			return err
		}
		return moveIntoDarwinTrash(absolute, trashDir, opts.rename)
	}
	topdir, topDev, err := volumeRoot(parent, opts.device)
	if err != nil {
		return err
	}
	if topDev != sourceDev {
		return errors.New("could not find the volume for the Trash")
	}
	trashes := filepath.Join(topdir, ".Trashes")
	if err := ensureRealDir(trashes, os.ModeSticky|0o777, nil, false); err != nil {
		return err
	}
	// File systems without Unix modes can refuse chmod. The folder still works.
	_ = os.Chmod(trashes, os.ModeSticky|0o777)
	userTrash := filepath.Join(trashes, strconv.Itoa(opts.uid))
	if err := ensureRealDir(userTrash, 0o700, nil, false); err != nil {
		return err
	}
	return moveIntoDarwinTrash(absolute, userTrash, opts.rename)
}

// moveIntoDarwinTrash moves source into trashDir under a free name. It never
// overwrites an item that is already in the trash.
func moveIntoDarwinTrash(source, trashDir string, rename func(string, string) error) error {
	if rename == nil {
		rename = renameNoClobber
	}
	base := filepath.Base(source)
	ext := filepath.Ext(base)
	if ext == base {
		ext = ""
	}
	stem := strings.TrimSuffix(base, ext)
	for index := 1; ; index++ {
		name := base
		if index > 1 {
			name = fmt.Sprintf("%s %d%s", stem, index, ext)
		}
		target := filepath.Join(trashDir, name)
		if _, err := os.Lstat(target); err == nil {
			continue
		} else if !isNotExist(err) {
			return err
		}
		err := rename(source, target)
		if err == nil {
			return nil
		}
		if isExists(err) {
			continue
		}
		return err
	}
}
