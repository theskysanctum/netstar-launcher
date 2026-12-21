package platform

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

// volumeRoot finds the top folder of the file system that holds dir. It walks
// up while the parent folder is on the same device.
func volumeRoot(dir string, device func(string) (uint64, error)) (string, uint64, error) {
	if device == nil {
		return "", 0, errors.New("no device lookup for the trash")
	}
	current := filepath.Clean(dir)
	dev, err := device(current)
	if err != nil {
		return "", 0, err
	}
	for {
		parent := filepath.Dir(current)
		if parent == current {
			return current, dev, nil
		}
		parentDev, err := device(parent)
		if err != nil {
			return "", 0, err
		}
		if parentDev != dev {
			return current, dev, nil
		}
		current = parent
	}
}

// nearestDevice returns the device of path or of its nearest parent that
// exists. It lets the caller compare volumes before it makes any folder.
func nearestDevice(path string, device func(string) (uint64, error)) (uint64, error) {
	if device == nil {
		return 0, errors.New("no device lookup for the trash")
	}
	current := filepath.Clean(path)
	for {
		if _, err := os.Stat(current); err == nil {
			return device(current)
		} else if !isNotExist(err) {
			return 0, err
		}
		parent := filepath.Dir(current)
		if parent == current {
			return 0, fmt.Errorf("no folder for %s", path)
		}
		current = parent
	}
}

// ensureRealDir returns nil when path is a real folder. It makes the folder
// when it is absent. A symbolic link or a plain file at path is an error.
func ensureRealDir(path string, mode os.FileMode, owned func(os.FileInfo) bool, checkOwner bool) error {
	for attempt := 0; attempt < 4; attempt++ {
		info, err := os.Lstat(path)
		if err == nil {
			if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
				return fmt.Errorf("%s is not a real folder", path)
			}
			if checkOwner && owned != nil && !owned(info) {
				return fmt.Errorf("%s belongs to another user", path)
			}
			return nil
		}
		if !isNotExist(err) {
			return err
		}
		if err := os.Mkdir(path, mode); err != nil {
			if isExists(err) {
				continue
			}
			return err
		}
		// Check the folder that was just made before the caller uses it.
	}
	return fmt.Errorf("could not make the folder %s", path)
}

// renameNoClobber moves oldpath to newpath and never replaces an entry that
// is already there. Atomic OS calls are used by the platform wrappers.
func renameNoClobber(oldpath, newpath string) error {
	if _, err := os.Lstat(newpath); err == nil {
		return fs.ErrExist
	} else if !isNotExist(err) {
		return err
	}
	return os.Rename(oldpath, newpath)
}

func isExists(err error) bool {
	return errors.Is(err, fs.ErrExist) || os.IsExist(err)
}

func isNotExist(err error) bool {
	return errors.Is(err, fs.ErrNotExist) || os.IsNotExist(err)
}
