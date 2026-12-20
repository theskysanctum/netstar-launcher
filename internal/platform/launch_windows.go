//go:build windows

package platform

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

// shell32 is loaded lazily so the adapter adds no cgo and no module dependency.
var (
	shell32        = syscall.NewLazyDLL("shell32.dll")
	shellExecuteW  = shell32.NewProc("ShellExecuteW")
	swShowNormal   = 1
	braveNotFound  = errors.New("Brave Browser is required for web apps.")
	errShellLaunch = errors.New("could not start")
)

func shellOpen(file, params string) error {
	if strings.TrimSpace(file) == "" {
		return errShellLaunch
	}
	verb, err := syscall.UTF16PtrFromString("open")
	if err != nil {
		return err
	}
	target, err := syscall.UTF16PtrFromString(file)
	if err != nil {
		return err
	}
	var paramsPtr *uint16
	if params != "" {
		paramsPtr, err = syscall.UTF16PtrFromString(params)
		if err != nil {
			return err
		}
	}
	result, _, callErr := shellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(verb)),
		uintptr(unsafe.Pointer(target)),
		uintptr(unsafe.Pointer(paramsPtr)),
		0,
		uintptr(swShowNormal),
	)
	if result <= 32 {
		if callErr != nil && callErr != syscall.Errno(0) {
			return fmt.Errorf("%w %s: %v", errShellLaunch, filepath.Base(file), callErr)
		}
		return fmt.Errorf("%w %s", errShellLaunch, filepath.Base(file))
	}
	return nil
}

// quoteWindowsArgs joins arguments the way the Windows command line expects.
func quoteWindowsArgs(args []string) string {
	quoted := make([]string, 0, len(args))
	for _, arg := range args {
		if arg == "" {
			quoted = append(quoted, `""`)
			continue
		}
		if !strings.ContainsAny(arg, " \t\n\v\"") {
			quoted = append(quoted, arg)
			continue
		}
		escaped := strings.ReplaceAll(arg, `"`, `\"`)
		quoted = append(quoted, `"`+escaped+`"`)
	}
	return strings.Join(quoted, " ")
}

// LaunchFile starts a program, shortcut or document with the Windows shell.
// Arguments are passed through unchanged.
func LaunchFile(path string, args []string) error {
	return shellOpen(path, quoteWindowsArgs(args))
}

// BravePath returns the installed Brave Browser executable, or "".
func BravePath() string {
	roots := []string{
		os.Getenv("ProgramFiles"),
		os.Getenv("ProgramFiles(x86)"),
		os.Getenv("LOCALAPPDATA"),
	}
	var candidates []string
	for _, root := range roots {
		if root == "" {
			continue
		}
		candidates = append(candidates,
			filepath.Join(root, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
			filepath.Join(root, "Programs", "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
		)
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate
		}
	}
	return ""
}

// LaunchURL opens a web address in a Brave app window.
func LaunchURL(raw string) error {
	brave := BravePath()
	if brave == "" {
		return braveNotFound
	}
	return shellOpen(brave, "--app="+raw)
}

// OpenURL opens a web address in the user's default browser.
func OpenURL(raw string) error {
	if strings.TrimSpace(raw) == "" {
		return errShellLaunch
	}
	return shellOpen(raw, "")
}

// OpenFolder opens a folder in File Explorer.
func OpenFolder(path string) error {
	return shellOpen(path, "")
}

// OpenPath opens a file or folder with its default app.
func OpenPath(path string) error {
	return shellOpen(path, "")
}
