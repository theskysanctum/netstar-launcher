//go:build darwin

package platform

import (
	"errors"
	"os"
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

// BravePath returns the installed Brave Browser app or executable, or "".
func BravePath() string {
	for _, candidate := range darwinAppCandidates("Brave Browser.app", os.Getenv("HOME")) {
		if info, err := os.Stat(candidate); err == nil && info.IsDir() {
			return candidate
		}
	}
	return ""
}

// LaunchFile starts a program with its arguments. A .app bundle is a folder,
// so it starts through LaunchServices with `open -na`.
func LaunchFile(path string, args []string) error {
	path = strings.TrimRight(strings.TrimSpace(path), `/\`)
	if path == "" {
		return errors.New("could not start: empty path")
	}
	name, launchArgs := darwinLaunchInvocation(path, args)
	return startDetached(name, launchArgs...)
}

// LaunchURL opens a web address in a Brave app window.
func LaunchURL(raw string) error {
	brave := BravePath()
	if brave == "" {
		return errors.New("Brave Browser is required for web apps.")
	}
	return startDetached("open", "-na", brave, "--args", "--app="+raw)
}

// OpenURL opens a web address in the user's default browser.
func OpenURL(raw string) error {
	if strings.TrimSpace(raw) == "" {
		return errors.New("could not open: empty URL")
	}
	return startDetached("open", raw)
}

// OpenFolder opens a folder in Finder.
func OpenFolder(path string) error {
	return startDetached("open", path)
}

// OpenPath opens a file or folder with its default app.
func OpenPath(path string) error {
	return startDetached("open", path)
}
