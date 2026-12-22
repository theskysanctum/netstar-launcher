//go:build windows

package platform

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Explorer's main taskbar is hidden while the Wails shell runs in its normal
// mode, the same way the old Electron shell did it. Its auto-hide trigger is
// turned off so it cannot come back over the Start-menu panel, and the primary
// work area is widened to the whole display so the panel can sit on the bottom
// edge where the taskbar was.
//
// The state to restore is written to taskbar-state.json in the profile folder
// before anything is hidden. A small watchdog process of this same executable
// waits on the launcher process and restores that state if it is killed or
// crashes; the next start also restores a state file left by an older run.
const (
	taskbarABMGetState = 0x00000004
	taskbarABMSetState = 0x0000000a
	taskbarABSAutohide = 0x01

	taskbarSWHide = 0
	taskbarSWShow = 5

	taskbarSPIGetWorkArea = 0x0030
	taskbarSPISetWorkArea = 0x002f

	taskbarSMCxScreen = 0
	taskbarSMCyScreen = 1

	taskbarCreateNoWindow  = 0x08000000
	taskbarWatchdogArg     = "--taskbar-watchdog"
	taskbarWatchdogTimeout = 3 * time.Second
	taskbarRefreshEvery    = 2 * time.Second
	taskbarStateFile       = "taskbar-state.json"
)

var (
	shell32DLL                    = syscall.NewLazyDLL("shell32.dll")
	procSHAppBarMessage           = shell32DLL.NewProc("SHAppBarMessage")
	procFindWindowW               = user32DLL.NewProc("FindWindowW")
	procSystemParametersInfoW     = user32DLL.NewProc("SystemParametersInfoW")
	procSetProcessDpiAwarenessCtx = user32DLL.NewProc("SetProcessDpiAwarenessContext")
	procSetProcessDPIAware        = user32DLL.NewProc("SetProcessDPIAware")
	taskbarHidden                 atomic.Bool
)

type taskbarRect struct {
	Left   int32 `json:"left"`
	Top    int32 `json:"top"`
	Right  int32 `json:"right"`
	Bottom int32 `json:"bottom"`
}

func (r taskbarRect) valid() bool {
	return r.Right > r.Left && r.Bottom > r.Top
}

// taskbarAppBarData matches the native APPBARDATA structure. Its size is 48
// bytes on 64-bit Windows and 36 bytes on 32-bit Windows.
type taskbarAppBarData struct {
	CbSize           uint32
	HWnd             uintptr
	UCallbackMessage uint32
	UEdge            uint32
	Rc               taskbarRect
	LParam           uintptr
}

// taskbarState is the on-disk crash marker. restoreTo and restoreArea keep the
// field names and shapes of the old Electron taskbar-state.json, so a marker
// left by that build is recovered too.
type taskbarState struct {
	RestoreTo   *uint32      `json:"restoreTo"`
	RestoreArea *taskbarRect `json:"restoreArea"`
	RunID       string       `json:"runId,omitempty"`
}

// TaskbarSession is one active taskbar takeover. Release puts Explorer's
// taskbar and work area back and removes the crash marker.
type TaskbarSession struct {
	mu        sync.Mutex
	statePath string
	state     *taskbarState
	released  bool
	stop      chan struct{}
}

// TaskbarHidden reports whether this process currently has Explorer's taskbar
// hidden. Layout code uses it to put the Start-menu panel on the display's
// bottom edge.
func TaskbarHidden() bool {
	return taskbarHidden.Load()
}

// RunTaskbarWatchdog runs the watchdog child process when the command line
// asks for it, before any Wails or profile setup. It reports whether this
// process is the watchdog and the exit code to use.
func RunTaskbarWatchdog(args []string) (bool, int) {
	if len(args) == 0 || args[0] != taskbarWatchdogArg {
		return false, 0
	}
	if len(args) != 4 {
		return true, 2
	}
	pid, err := strconv.ParseUint(args[1], 10, 32)
	if err != nil || pid == 0 || args[2] == "" || args[3] == "" {
		return true, 2
	}
	return true, runTaskbarWatchdog(uint32(pid), args[2], args[3])
}

func runTaskbarWatchdog(pid uint32, statePath, runID string) int {
	ensureTaskbarDPIAwareness()
	parent, err := windows.OpenProcess(windows.SYNCHRONIZE, false, pid)
	if err != nil {
		// The launcher was already gone before the taskbar was hidden. Clean
		// the marker if it is ours, then exit.
		restoreTaskbarIfRun(statePath, runID)
		return 1
	}
	fmt.Fprintln(os.Stdout, "ready")
	_ = os.Stdout.Close()
	wait, waitErr := windows.WaitForSingleObject(parent, 0xFFFFFFFF)
	_ = windows.CloseHandle(parent)
	if waitErr != nil || wait != 0 {
		return 1
	}
	restoreTaskbarIfRun(statePath, runID)
	return 0
}

// restoreTaskbarIfRun restores the saved taskbar state only when the marker
// still belongs to this watchdog's launcher run. A new launcher run writes a
// different runId, so an old watchdog cannot undo the new run's takeover.
func restoreTaskbarIfRun(statePath, runID string) {
	if runID == "" {
		return
	}
	saved, ok := readTaskbarState(statePath)
	if !ok || saved.RunID == "" || saved.RunID != runID {
		return
	}
	restoreTaskbarState(saved)
	clearTaskbarState(statePath)
}

// TakeOverTaskbar hides Explorer's main taskbar and widens the work area while
// this process runs. The returned session must be released on exit. On error
// the taskbar is left as it was, or restored, and no session is returned.
func TakeOverTaskbar(profileDir string) (*TaskbarSession, error) {
	if strings.TrimSpace(profileDir) == "" {
		return nil, errors.New("there is no profile folder for the taskbar state")
	}
	ensureTaskbarDPIAwareness()
	statePath := filepath.Join(profileDir, taskbarStateFile)

	// Settle a marker left by a killed or crashed run first, so the flags read
	// below are the user's own and not what the previous run set.
	if stale, ok := readTaskbarState(statePath); ok {
		restoreTaskbarState(stale)
		clearTaskbarState(statePath)
		log.Printf("netstar: Taskbar: restored the state a previous run left behind")
	} else {
		clearTaskbarState(statePath)
	}

	hwnd := taskbarWindow()
	if hwnd == 0 {
		return nil, errors.New("Explorer's taskbar is not running")
	}
	flags := taskbarGetAppBarState(hwnd)
	original, ok := taskbarGetWorkArea()
	if !ok {
		return nil, errors.New("the taskbar work area could not be read")
	}
	target := taskbarTargetArea()
	if !target.valid() {
		return nil, errors.New("the display size could not be read")
	}

	restoreTo := flags
	state := &taskbarState{
		RestoreTo: &restoreTo,
		RunID:     newTaskbarRunID(),
	}
	if original != target {
		area := original
		state.RestoreArea = &area
	}
	if err := writeTaskbarState(statePath, state); err != nil {
		return nil, fmt.Errorf("the taskbar state could not be saved: %w", err)
	}

	// Start the watchdog before hiding anything: if it cannot start, the
	// taskbar is not touched.
	watchdog, err := startTaskbarWatchdog(statePath, state.RunID)
	if err != nil {
		clearTaskbarState(statePath)
		return nil, fmt.Errorf("the taskbar watchdog could not start: %w", err)
	}
	if !taskbarHide(hwnd, restoreTo, original, target) {
		restoreTaskbarState(state)
		clearTaskbarState(statePath)
		stopTaskbarWatchdog(watchdog)
		return nil, errors.New("Explorer's taskbar could not be hidden")
	}
	if watchdog != nil && watchdog.Process != nil {
		// The watchdog outlives this process and exits on its own after the
		// launcher has gone.
		_ = watchdog.Process.Release()
	}

	session := &TaskbarSession{
		statePath: statePath,
		state:     state,
		stop:      make(chan struct{}),
	}
	taskbarHidden.Store(true)
	go session.refreshLoop()
	log.Printf("netstar: Taskbar: hidden while the launcher runs")
	return session, nil
}

// Release restores Explorer's taskbar window, its AppBar flags and the
// original work area, then removes the crash marker. It is safe to call more
// than once and on a nil session.
func (s *TaskbarSession) Release() {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.released {
		return
	}
	s.released = true
	if s.stop != nil {
		close(s.stop)
	}
	restoreTaskbarState(s.state)
	clearTaskbarState(s.statePath)
	taskbarHidden.Store(false)
}

// refreshLoop keeps the taskbar hidden if Explorer restarts or another shell
// action brings it back while the launcher is still running.
func (s *TaskbarSession) refreshLoop() {
	ticker := time.NewTicker(taskbarRefreshEvery)
	defer ticker.Stop()
	for {
		select {
		case <-s.stop:
			return
		case <-ticker.C:
			s.ensureHidden()
		}
	}
}

func (s *TaskbarSession) ensureHidden() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.released || s.state == nil || s.state.RestoreTo == nil {
		return
	}
	hwnd := taskbarWindow()
	if hwnd == 0 {
		return
	}
	flags := taskbarGetAppBarState(hwnd)
	if flags&taskbarABSAutohide != 0 {
		_ = taskbarSetAppBarState(hwnd, flags&^taskbarABSAutohide)
	}
	if windowVisible(hwnd) {
		_ = taskbarHideWindow(hwnd)
	}
	target := taskbarTargetArea()
	if current, ok := taskbarGetWorkArea(); ok && target.valid() && current != target {
		_ = taskbarSetWorkArea(target)
	}
}

func taskbarHide(hwnd uintptr, restoreTo uint32, original, target taskbarRect) bool {
	if restoreTo&taskbarABSAutohide != 0 {
		_ = taskbarSetAppBarState(hwnd, restoreTo&^taskbarABSAutohide)
	}
	if !taskbarHideWindow(hwnd) {
		return false
	}
	if original != target {
		if !taskbarSetWorkArea(target) {
			return false
		}
	}
	return true
}

func taskbarHideWindow(hwnd uintptr) bool {
	if !windowVisible(hwnd) {
		return true
	}
	_, _, _ = procShowWindow.Call(hwnd, taskbarSWHide)
	for i := 0; i < 20; i++ {
		if !windowVisible(hwnd) {
			return true
		}
		time.Sleep(10 * time.Millisecond)
	}
	return !windowVisible(hwnd)
}

func restoreTaskbarState(state *taskbarState) {
	if state == nil {
		return
	}
	if state.RestoreArea != nil && state.RestoreArea.valid() {
		_ = taskbarSetWorkArea(*state.RestoreArea)
	}
	if state.RestoreTo != nil {
		hwnd := taskbarWindow()
		if hwnd != 0 {
			_, _, _ = procShowWindow.Call(hwnd, taskbarSWShow)
			_ = taskbarSetAppBarState(hwnd, *state.RestoreTo)
		}
	}
}

func ensureTaskbarDPIAwareness() {
	if procSetProcessDpiAwarenessCtx.Find() == nil {
		// DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 is (HANDLE)-4. Wails
		// also uses this mode and skips its own call when awareness is set.
		if r, _, _ := procSetProcessDpiAwarenessCtx.Call(^uintptr(3)); r != 0 {
			return
		}
	}
	if procSetProcessDPIAware.Find() == nil {
		_, _, _ = procSetProcessDPIAware.Call()
	}
}

func taskbarWindow() uintptr {
	className, err := syscall.UTF16PtrFromString("Shell_TrayWnd")
	if err != nil {
		return 0
	}
	hwnd, _, _ := procFindWindowW.Call(uintptr(unsafe.Pointer(className)), 0)
	return hwnd
}

func newTaskbarAppBarData(hwnd uintptr) taskbarAppBarData {
	return taskbarAppBarData{
		CbSize: uint32(unsafe.Sizeof(taskbarAppBarData{})),
		HWnd:   hwnd,
	}
}

func taskbarGetAppBarState(hwnd uintptr) uint32 {
	data := newTaskbarAppBarData(hwnd)
	flags, _, _ := procSHAppBarMessage.Call(taskbarABMGetState, uintptr(unsafe.Pointer(&data)))
	return uint32(flags)
}

func taskbarSetAppBarState(hwnd uintptr, flags uint32) bool {
	data := newTaskbarAppBarData(hwnd)
	data.LParam = uintptr(flags)
	result, _, _ := procSHAppBarMessage.Call(taskbarABMSetState, uintptr(unsafe.Pointer(&data)))
	return result != 0
}

func taskbarGetWorkArea() (taskbarRect, bool) {
	var rect taskbarRect
	ok, _, _ := procSystemParametersInfoW.Call(taskbarSPIGetWorkArea, 0, uintptr(unsafe.Pointer(&rect)), 0)
	return rect, ok != 0
}

func taskbarSetWorkArea(rect taskbarRect) bool {
	area := rect
	ok, _, _ := procSystemParametersInfoW.Call(taskbarSPISetWorkArea, 0, uintptr(unsafe.Pointer(&area)), 0)
	return ok != 0
}

func taskbarTargetArea() taskbarRect {
	width, _, _ := procGetSystemMetrics.Call(taskbarSMCxScreen)
	height, _, _ := procGetSystemMetrics.Call(taskbarSMCyScreen)
	return taskbarRect{Right: int32(width), Bottom: int32(height)}
}

func startTaskbarWatchdog(statePath, runID string) (*exec.Cmd, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(exe, taskbarWatchdogArg, strconv.Itoa(os.Getpid()), statePath, runID)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: taskbarCreateNoWindow,
	}
	if err := cmd.Start(); err != nil {
		_ = stdout.Close()
		return nil, err
	}

	type readyResult struct {
		line string
		err  error
	}
	ready := make(chan readyResult, 1)
	go func() {
		line, readErr := bufio.NewReader(stdout).ReadString('\n')
		ready <- readyResult{line: line, err: readErr}
	}()
	timer := time.NewTimer(taskbarWatchdogTimeout)
	defer timer.Stop()
	select {
	case answer := <-ready:
		_ = stdout.Close()
		if answer.err == nil && strings.TrimSpace(answer.line) == "ready" {
			return cmd, nil
		}
		stopTaskbarWatchdog(cmd)
		if answer.err != nil {
			return nil, answer.err
		}
		return nil, fmt.Errorf("the watchdog answered %q", strings.TrimSpace(answer.line))
	case <-timer.C:
		_ = stdout.Close()
		stopTaskbarWatchdog(cmd)
		return nil, errors.New("the watchdog did not answer in time")
	}
}

func stopTaskbarWatchdog(cmd *exec.Cmd) {
	if cmd == nil || cmd.Process == nil {
		return
	}
	_ = cmd.Process.Kill()
	_ = cmd.Wait()
}

func newTaskbarRunID() string {
	var b [12]byte
	if _, err := rand.Read(b[:]); err == nil {
		return hex.EncodeToString(b[:])
	}
	return fmt.Sprintf("%d-%d", os.Getpid(), time.Now().UnixNano())
}

func writeTaskbarState(path string, state *taskbarState) error {
	data, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := fmt.Sprintf("%s.%d.tmp", path, os.Getpid())
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	// The crash marker has no backup copy: a backup that outlived a clean
	// release would be "recovered" on the next start.
	_ = os.Remove(path + ".bak")
	return nil
}

func readTaskbarState(path string) (*taskbarState, bool) {
	for _, candidate := range []string{path, path + ".bak"} {
		data, err := os.ReadFile(candidate)
		if err != nil {
			continue
		}
		var state taskbarState
		if err := json.Unmarshal(data, &state); err != nil {
			continue
		}
		if state.RestoreArea != nil && !state.RestoreArea.valid() {
			state.RestoreArea = nil
		}
		if state.RestoreTo == nil && state.RestoreArea == nil {
			continue
		}
		return &state, true
	}
	return nil, false
}

func clearTaskbarState(path string) {
	if path == "" {
		return
	}
	for _, candidate := range []string{path, path + ".bak"} {
		_ = os.Remove(candidate)
	}
}
