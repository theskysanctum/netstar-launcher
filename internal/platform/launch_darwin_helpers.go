package platform

import (
	"path/filepath"
	"strings"
)

// isAppBundlePath reports whether path names a macOS .app bundle.
func isAppBundlePath(path string) bool {
	trimmed := strings.TrimRight(strings.TrimSpace(path), `/\`)
	if trimmed == "" {
		return false
	}
	return strings.EqualFold(filepath.Ext(trimmed), ".app")
}

// darwinAppCandidates lists the usual app-bundle locations for one app name.
func darwinAppCandidates(name, home string) []string {
	candidates := []string{filepath.Join("/Applications", name)}
	if home = strings.TrimSpace(home); home != "" {
		candidates = append(candidates, filepath.Join(home, "Applications", name))
	}
	return candidates
}

// darwinLaunchInvocation returns the detached command and arguments to start
// path. A .app bundle starts with `open -na`; its arguments follow --args.
func darwinLaunchInvocation(path string, args []string) (string, []string) {
	clean := strings.TrimRight(strings.TrimSpace(path), `/\`)
	if isAppBundlePath(clean) {
		launchArgs := []string{"-na", clean}
		if len(args) > 0 {
			launchArgs = append(launchArgs, "--args")
			launchArgs = append(launchArgs, args...)
		}
		return "open", launchArgs
	}
	return clean, append([]string(nil), args...)
}
