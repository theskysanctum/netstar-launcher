//go:build !windows

package platform

func resolveShortcut(target string) string { return "" }
