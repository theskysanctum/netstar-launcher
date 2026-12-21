package platform

// Window is one visible top-level window or one running application
// window, in the shape the pad owner state machine and the guard read.
// Handle is the OS window handle on Windows and a stable per-run handle on
// platforms where the window list is built from processes.
type Window struct {
	Handle  string
	PID     int
	Exe     string // executable path or name when only the name is known
	Process string // executable base name
	Title   string
}

// Snapshot is one reading of the desktop's windows and foreground window.
// OK is false when the probe failed; callers must then hold their previous
// ownership answers instead of reading the empty list as "nothing is open".
type Snapshot struct {
	Windows    []Window
	Foreground string
	OK         bool
}

// Injector sends ordinary mouse and keyboard input to the desktop.
type Injector interface {
	// Available reports whether this session can receive injected input.
	// The reason is shown to the user when it is false.
	Available() (bool, string)
	// RequestAccess asks the OS for any permission input needs, when asked.
	RequestAccess() bool
	MoveMouse(dx, dy int) error
	MouseButton(button string, down bool) error
	Wheel(amount int, horizontal bool) error
	TypeText(text string) error
	KeyPress(vk int, modifiers ...int) error
}

// NewInjector returns this OS's input injector.
func NewInjector() Injector {
	return newInjector()
}

// SnapshotWindows reads the visible windows and the foreground window.
func SnapshotWindows() Snapshot {
	return snapshotWindows()
}

// FullscreenAppInFront reports whether a fullscreen application other than
// this process fills the primary display right now.
func FullscreenAppInFront() bool {
	return fullscreenAppInFront()
}

// ForegroundExe returns the executable path or name of the foreground window's
// process, or "" when it cannot be read.
func ForegroundExe() string {
	return foregroundExe()
}

// ResolveShortcut returns the executable a shortcut points at, when the
// platform can resolve shortcuts (Windows .lnk files). Other targets and
// platforms return "".
func ResolveShortcut(target string) string {
	return resolveShortcut(target)
}
