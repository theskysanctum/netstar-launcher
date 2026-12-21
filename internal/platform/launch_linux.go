//go:build linux

package platform

import (
	"errors"
	"os/exec"
	"strings"
)

func startDetached(name string, args ...string) error {
	cmd := exec.Command(name, args...)
	if err := cmd.Start(); err != nil {
		return err
	}
	go func() { _ = cmd.Wait() }()
	return nil
}

// BravePath returns the installed Brave Browser executable, or "".
func BravePath() string {
	for _, name := range []string{"brave-browser", "brave"} {
		if found, err := exec.LookPath(name); err == nil {
			return found
		}
	}
	return ""
}

// LaunchFile starts a program with its arguments.
func LaunchFile(path string, args []string) error {
	if strings.TrimSpace(path) == "" {
		return errors.New("could not start: empty path")
	}
	return startDetached(path, args...)
}

// LaunchURL opens a web address in a Brave app window.
func LaunchURL(raw string) error {
	brave := BravePath()
	if brave == "" {
		return errors.New("Brave Browser is required for web apps.")
	}
	return startDetached(brave, "--app="+raw)
}

// OpenURL opens a web address in the user's default browser.
func OpenURL(raw string) error {
	if strings.TrimSpace(raw) == "" {
		return errors.New("could not open: empty URL")
	}
	return startDetached("xdg-open", raw)
}

// OpenFolder opens a folder in the desktop file manager.
func OpenFolder(path string) error {
	return startDetached("xdg-open", path)
}

// OpenPath opens a file or folder with its default app.
func OpenPath(path string) error {
	return startDetached("xdg-open", path)
}
