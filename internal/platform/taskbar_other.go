//go:build !windows

package platform

// TaskbarSession is the Windows taskbar takeover handle. Other systems do not
// hide their desktop panels, so it has no state there.
type TaskbarSession struct{}

// Release does nothing outside Windows.
func (s *TaskbarSession) Release() {}

// TaskbarHidden is always false outside Windows.
func TaskbarHidden() bool { return false }

// RunTaskbarWatchdog reports that this process is not a taskbar watchdog.
func RunTaskbarWatchdog(args []string) (bool, int) { return false, 0 }

// TakeOverTaskbar leaves the desktop alone outside Windows.
func TakeOverTaskbar(profileDir string) (*TaskbarSession, error) { return nil, nil }
