//go:build darwin

package platform

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// TrashPath moves one file or folder to the user's Trash folder.
func TrashPath(path string) error {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return errors.New("no home folder for the Trash")
	}
	trash := filepath.Join(home, ".Trash")
	if err := os.MkdirAll(trash, 0o700); err != nil {
		return err
	}
	base := filepath.Base(absolute)
	ext := filepath.Ext(base)
	stem := strings.TrimSuffix(base, ext)
	name := base
	for index := 2; ; index++ {
		if _, err := os.Lstat(filepath.Join(trash, name)); os.IsNotExist(err) {
			break
		} else if err != nil {
			return err
		}
		name = fmt.Sprintf("%s %d%s", stem, index, ext)
	}
	return os.Rename(absolute, filepath.Join(trash, name))
}
