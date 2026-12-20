//go:build linux

package platform

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"time"
)

// TrashPath moves one file or folder to the freedesktop.org trash. It uses
// gio when it is installed, then falls back to the trash folder in the user's
// data directory.
func TrashPath(path string) error {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	if gio, lookErr := exec.LookPath("gio"); lookErr == nil {
		if runErr := exec.Command(gio, "trash", absolute).Run(); runErr == nil {
			return nil
		}
	}
	for _, name := range []string{"trash-put", "kioclient5", "kioclient"} {
		if bin, lookErr := exec.LookPath(name); lookErr == nil {
			var args []string
			switch name {
			case "trash-put":
				args = []string{absolute}
			default:
				args = []string{"move", absolute, "trash:/"}
			}
			if _, runErr := exec.Command(bin, args...).CombinedOutput(); runErr == nil {
				return nil
			}
		}
	}
	return moveToXDGTrash(absolute)
}

func moveToXDGTrash(absolute string) error {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return errors.New("no home folder for the trash")
	}
	dataHome := os.Getenv("XDG_DATA_HOME")
	if dataHome == "" {
		dataHome = filepath.Join(home, ".local", "share")
	}
	trashDir := filepath.Join(dataHome, "Trash")
	filesDir := filepath.Join(trashDir, "files")
	infoDir := filepath.Join(trashDir, "info")
	if err := os.MkdirAll(filesDir, 0o700); err != nil {
		return err
	}
	if err := os.MkdirAll(infoDir, 0o700); err != nil {
		return err
	}
	base := filepath.Base(absolute)
	name := base
	for index := 2; ; index++ {
		if _, err := os.Stat(filepath.Join(filesDir, name)); err == nil {
			name = fmt.Sprintf("%s.%d", base, index)
			continue
		}
		if _, err := os.Stat(filepath.Join(infoDir, name+".info")); err == nil {
			name = fmt.Sprintf("%s.%d", base, index)
			continue
		}
		break
	}
	infoPath := filepath.Join(infoDir, name+".info")
	info := fmt.Sprintf("[Trash Info]\nPath=%s\nDeletionDate=%s\n",
		(&url.URL{Path: absolute}).EscapedPath(),
		time.Now().Format("2006-01-02T15:04:05"),
	)
	if err := os.WriteFile(infoPath, []byte(info), 0o600); err != nil {
		return err
	}
	if err := os.Rename(absolute, filepath.Join(filesDir, name)); err != nil {
		_ = os.Remove(infoPath)
		return err
	}
	return nil
}
