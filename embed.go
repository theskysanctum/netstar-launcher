// Package netstar exposes the launcher's existing web files to the Wails shell.
//
// The files live in their original places (src/, vendor/netstar-core/src/theme,
// vendor/netstar-core/src/keyboard) and are embedded from here, so there is one
// copy of every page, style and script.
package netstar

import (
	"embed"
	"io/fs"
)

//go:embed all:src
//go:embed all:vendor/netstar-core/src/theme
//go:embed all:vendor/netstar-core/src/keyboard
//go:embed assets/tray.png
//go:embed build-info.json
var files embed.FS

// WebFiles returns the file system served by the Wails asset handler.
func WebFiles() fs.FS {
	return files
}

// TrayIcon returns the tray and application icon.
func TrayIcon() []byte {
	icon, _ := files.ReadFile("assets/tray.png")
	return icon
}

// BuildInfoJSON returns the embedded build stamp. CI runs scripts/build-info.js
// before the build, so the binary carries its build number.
func BuildInfoJSON() []byte {
	data, _ := files.ReadFile("build-info.json")
	return data
}
