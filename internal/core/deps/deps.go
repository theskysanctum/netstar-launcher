// Package deps holds the platform actions the portable core services need.
//
// Each portable service takes a *Deps. The entry point connects the actions to
// the real platform window and file dialogs, so no package under internal/core
// imports a GUI or an OS-only package. Tests pass small fakes.
package deps

import "io/fs"

// Drive is one filesystem root shown on This PC in the file manager.
type Drive struct {
	Name  string
	Path  string
	Total uint64
	Free  uint64
}

// Deps holds the folders and platform callbacks shared by the core services.
type Deps struct {
	// ProfileDir is the launcher's profile folder (for example
	// %APPDATA%\netstar-shell on Windows).
	ProfileDir string
	// AppDataDir is the folder that holds the profile and the shared NetStar
	// folders (for example %APPDATA% on Windows).
	AppDataDir string
	// Assets is the embedded web tree, rooted where src/ and assets/ live.
	Assets fs.FS

	// LaunchFile starts a program or game file with its arguments. A nil
	// callback makes the action return "not available".
	LaunchFile func(path string, args []string) error
	// LaunchURL opens a web address in the Brave app window. A nil callback
	// makes the action return "not available".
	LaunchURL func(url string) error
	// OpenURL opens a web address in the user's default browser.
	OpenURL func(url string) error
	// OpenFolder opens a folder in the OS file manager.
	OpenFolder func(path string) error
	// OpenPath opens a file or folder in the app that owns it.
	OpenPath func(path string) error
	// TrashPath moves a file or folder to the OS trash.
	TrashPath func(path string) error
	// ListDrives returns the filesystem roots shown on This PC.
	ListDrives func() []Drive
	// PickFile shows the file picker. ok is false when the user cancels.
	PickFile func(title, button, start string) (path string, ok bool)
	// PickFolder shows the folder picker. ok is false when the user cancels.
	PickFolder func(title, button, start string) (path string, ok bool)
	// PickFolders shows the folder picker with more than one folder allowed.
	// ok is false when the user cancels or chooses nothing.
	PickFolders func(title, button, start string) (paths []string, ok bool)
	// SaveFile shows the save dialog and returns the chosen path. ok is false
	// when the user cancels.
	SaveFile func(title, defaultName string) (path string, ok bool)
	// Confirm shows a question with a cancel button and one action button. It
	// returns true when the action button was picked.
	Confirm func(title, message, detail, action string) bool
	// ExtractIcon reads a program file's icon as PNG bytes.
	ExtractIcon func(path string) ([]byte, error)
	// ResolveShortcut returns the executable a shortcut points at, or "".
	ResolveShortcut func(target string) string
	// Relaunch starts a new copy of the launcher, for a profile import.
	Relaunch func()
}
