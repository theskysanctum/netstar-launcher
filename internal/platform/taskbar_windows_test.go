//go:build windows

package platform

import (
	"os"
	"path/filepath"
	"testing"
	"unsafe"
)

func TestTaskbarAppBarDataSize(t *testing.T) {
	size := unsafe.Sizeof(taskbarAppBarData{})
	if unsafe.Sizeof(uintptr(0)) == 8 {
		if size != 48 {
			t.Fatalf("APPBARDATA size on 64-bit = %d, want 48", size)
		}
	} else if size != 36 {
		t.Fatalf("APPBARDATA size on 32-bit = %d, want 36", size)
	}
}

func TestTaskbarStateRoundTrip(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, taskbarStateFile)
	flags := uint32(1)
	area := taskbarRect{Left: 0, Top: 0, Right: 1920, Bottom: 1032}
	state := &taskbarState{RestoreTo: &flags, RestoreArea: &area, RunID: "run-1"}
	if err := writeTaskbarState(path, state); err != nil {
		t.Fatalf("writeTaskbarState: %v", err)
	}
	got, ok := readTaskbarState(path)
	if !ok {
		t.Fatal("readTaskbarState did not find the saved state")
	}
	if got.RestoreTo == nil || *got.RestoreTo != 1 {
		t.Fatalf("restoreTo = %v, want 1", got.RestoreTo)
	}
	if got.RestoreArea == nil || *got.RestoreArea != area {
		t.Fatalf("restoreArea = %#v, want %#v", got.RestoreArea, area)
	}
	if got.RunID != "run-1" {
		t.Fatalf("runId = %q, want run-1", got.RunID)
	}
}

func TestTaskbarStateReadsOldElectronFormat(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, taskbarStateFile)
	old := `{
  "restoreTo": 3,
  "restoreArea": {
    "left": 0,
    "top": 0,
    "right": 2560,
    "bottom": 1392
  }
}`
	if err := os.WriteFile(path, []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	got, ok := readTaskbarState(path)
	if !ok {
		t.Fatal("old Electron state was not read")
	}
	if got.RestoreTo == nil || *got.RestoreTo != 3 {
		t.Fatalf("restoreTo = %v, want 3", got.RestoreTo)
	}
	want := taskbarRect{Right: 2560, Bottom: 1392}
	if got.RestoreArea == nil || *got.RestoreArea != want {
		t.Fatalf("restoreArea = %#v, want %#v", got.RestoreArea, want)
	}
	if got.RunID != "" {
		t.Fatalf("old state runId = %q, want empty", got.RunID)
	}
}

func TestTaskbarStateFallsBackToBackupAndClearsBoth(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, taskbarStateFile)
	if err := os.WriteFile(path, []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	backup := `{"restoreTo": 0, "restoreArea": null, "runId": "from-backup"}`
	if err := os.WriteFile(path+".bak", []byte(backup), 0o600); err != nil {
		t.Fatal(err)
	}
	got, ok := readTaskbarState(path)
	if !ok {
		t.Fatal("backup state was not read")
	}
	if got.RestoreTo == nil || *got.RestoreTo != 0 || got.RunID != "from-backup" {
		t.Fatalf("backup state = %#v", got)
	}
	clearTaskbarState(path)
	for _, candidate := range []string{path, path + ".bak"} {
		if _, err := os.Stat(candidate); !os.IsNotExist(err) {
			t.Fatalf("%s was not removed", candidate)
		}
	}
}

func TestTaskbarStateRejectsEmptyAndInvalidArea(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, taskbarStateFile)
	if err := os.WriteFile(path, []byte(`{"restoreTo": null, "restoreArea": {"left": 0, "top": 0, "right": 0, "bottom": 0}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if got, ok := readTaskbarState(path); ok {
		t.Fatalf("empty state should not be accepted: %#v", got)
	}

	onlyFlags := `{"restoreTo": 1, "restoreArea": {"left": 10, "top": 10, "right": 5, "bottom": 5}}`
	if err := os.WriteFile(path, []byte(onlyFlags), 0o600); err != nil {
		t.Fatal(err)
	}
	got, ok := readTaskbarState(path)
	if !ok {
		t.Fatal("state with flags and an invalid area should still keep the flags")
	}
	if got.RestoreTo == nil || *got.RestoreTo != 1 || got.RestoreArea != nil {
		t.Fatalf("sanitized state = %#v", got)
	}
}

func TestTaskbarWatchdogIgnoresOtherRuns(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, taskbarStateFile)
	flags := uint32(0)
	state := &taskbarState{RestoreTo: &flags, RunID: "run-a"}
	if err := writeTaskbarState(path, state); err != nil {
		t.Fatal(err)
	}
	// A watchdog from an earlier run must leave a newer run's marker alone.
	restoreTaskbarIfRun(path, "run-b")
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("marker for another run was removed: %v", err)
	}
	restoreTaskbarIfRun(path, "")
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("marker was removed without a runId: %v", err)
	}
	// No Win32 calls are made for an empty or different run, so this test
	// never touches the real taskbar.
}

func TestRunTaskbarWatchdogArgumentParsing(t *testing.T) {
	if handled, _ := RunTaskbarWatchdog([]string{"--windowed"}); handled {
		t.Fatal("normal arguments must not start the watchdog")
	}
	if handled, code := RunTaskbarWatchdog([]string{"--taskbar-watchdog"}); !handled || code == 0 {
		t.Fatalf("malformed watchdog arguments = handled %v code %d, want handled with an error code", handled, code)
	}
}

func TestTaskbarSessionNilRelease(t *testing.T) {
	var session *TaskbarSession
	session.Release()
}

func TestTaskbarMonitorInfoSize(t *testing.T) {
	size := unsafe.Sizeof(taskbarMonitorInfo{})
	if size != 40 {
		t.Fatalf("MONITORINFO size = %d, want 40", size)
	}
}

func TestTaskbarStateRoundTripSecondaryAreas(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, taskbarStateFile)
	flags := uint32(1)
	primary := taskbarRect{Right: 1920, Bottom: 1020}
	secondary := []taskbarRect{
		{Left: 1920, Top: 0, Right: 3840, Bottom: 1052},
		{Left: 0, Top: 1080, Right: 1920, Bottom: 2100},
	}
	state := &taskbarState{RestoreTo: &flags, RestoreArea: &primary, RestoreAreas: secondary, RunID: "run-2"}
	if err := writeTaskbarState(path, state); err != nil {
		t.Fatalf("writeTaskbarState: %v", err)
	}
	got, ok := readTaskbarState(path)
	if !ok {
		t.Fatal("readTaskbarState did not find the saved state")
	}
	if got.RunID != "run-2" {
		t.Fatalf("runId = %q, want run-2", got.RunID)
	}
	if len(got.RestoreAreas) != len(secondary) {
		t.Fatalf("restoreAreas = %#v, want %#v", got.RestoreAreas, secondary)
	}
	for i := range secondary {
		if got.RestoreAreas[i] != secondary[i] {
			t.Fatalf("restoreAreas[%d] = %#v, want %#v", i, got.RestoreAreas[i], secondary[i])
		}
	}
	areas := got.workAreas()
	if len(areas) != 3 || areas[0] != primary || areas[1] != secondary[0] || areas[2] != secondary[1] {
		t.Fatalf("workAreas = %#v, want primary then secondary", areas)
	}
}

func TestTaskbarStateFiltersInvalidSecondaryAreas(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, taskbarStateFile)
	data := `{
  "restoreTo": 0,
  "restoreAreas": [
    {"left": 10, "top": 10, "right": 5, "bottom": 5},
    {"left": 1920, "top": 0, "right": 3840, "bottom": 1052}
  ]
}`
	if err := os.WriteFile(path, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
	got, ok := readTaskbarState(path)
	if !ok {
		t.Fatal("state with one valid secondary area was not read")
	}
	want := taskbarRect{Left: 1920, Top: 0, Right: 3840, Bottom: 1052}
	if len(got.RestoreAreas) != 1 || got.RestoreAreas[0] != want {
		t.Fatalf("restoreAreas = %#v, want only %#v", got.RestoreAreas, want)
	}
	if got.RestoreArea != nil {
		t.Fatalf("restoreArea = %#v, want nil", got.RestoreArea)
	}
}

func TestTaskbarOldStateWorkAreas(t *testing.T) {
	area := taskbarRect{Right: 1920, Bottom: 1020}
	state := &taskbarState{RestoreArea: &area}
	areas := state.workAreas()
	if len(areas) != 1 || areas[0] != area {
		t.Fatalf("old state workAreas = %#v, want %#v", areas, area)
	}
	var nilState *taskbarState
	if got := nilState.workAreas(); got != nil {
		t.Fatalf("nil state workAreas = %#v, want nil", got)
	}
}

type fakeAppBarStateCall struct {
	hwnd  uintptr
	flags uint32
}

// fakeTaskbarDesktop simulates Explorer's taskbars and monitors without
// Win32 calls.
type fakeTaskbarDesktop struct {
	primary      uintptr
	secondary    []uintptr
	monitors     []taskbarMonitor
	taskbarOwner map[uintptr]uintptr
	visible      map[uintptr]bool
	appBarState  map[uintptr]uint32
	hideCalls    []uintptr
	showCalls    []uintptr
	showSecCalls []uintptr
	setCalls     []taskbarRect
	stateCalls   []fakeAppBarStateCall
	failHide     map[uintptr]bool
	failWorkArea bool
}

func newFakeTaskbarDesktop() *fakeTaskbarDesktop {
	return &fakeTaskbarDesktop{
		primary:   100,
		secondary: []uintptr{201, 301},
		monitors: []taskbarMonitor{
			{
				handle: 1,
				info: taskbarMonitorInfo{
					RcMonitor: taskbarRect{Right: 1920, Bottom: 1080},
					RcWork:    taskbarRect{Right: 1920, Bottom: 1020},
					DwFlags:   taskbarMonitorInfoPrimary,
				},
			},
			{
				handle: 2,
				info: taskbarMonitorInfo{
					RcMonitor: taskbarRect{Left: 1920, Right: 3840, Bottom: 1080},
					RcWork:    taskbarRect{Left: 1920, Right: 3840, Bottom: 1052},
				},
			},
			{
				handle: 3,
				info: taskbarMonitorInfo{
					RcMonitor: taskbarRect{Top: 1080, Right: 1920, Bottom: 2160},
					RcWork:    taskbarRect{Top: 1080, Right: 1920, Bottom: 2132},
				},
			},
		},
		taskbarOwner: map[uintptr]uintptr{100: 1, 201: 2, 301: 3},
		visible:      map[uintptr]bool{100: true, 201: true, 301: true},
		appBarState:  map[uintptr]uint32{100: taskbarABSAutohide},
	}
}

func (f *fakeTaskbarDesktop) system() *taskbarSystem {
	return &taskbarSystem{
		primaryWindow:       func() uintptr { return f.primary },
		secondaryWindows:    func() []uintptr { return append([]uintptr(nil), f.secondary...) },
		monitors:            func() []taskbarMonitor { return append([]taskbarMonitor(nil), f.monitors...) },
		monitorForWindow:    func(hwnd uintptr) uintptr { return f.taskbarOwner[hwnd] },
		hideWindow:          f.hideWindow,
		showWindow:          f.showWindow,
		showSecondaryWindow: f.showSecondaryWindow,
		setAppBarState:      f.setAppBarState,
		setWorkArea:         f.setWorkArea,
	}
}

func (f *fakeTaskbarDesktop) hideWindow(hwnd uintptr) bool {
	f.hideCalls = append(f.hideCalls, hwnd)
	if !f.visible[hwnd] {
		return true
	}
	if f.failHide[hwnd] {
		return false
	}
	f.visible[hwnd] = false
	return true
}

func (f *fakeTaskbarDesktop) showWindow(hwnd uintptr) {
	f.showCalls = append(f.showCalls, hwnd)
	f.visible[hwnd] = true
}

func (f *fakeTaskbarDesktop) showSecondaryWindow(hwnd uintptr) {
	f.showSecCalls = append(f.showSecCalls, hwnd)
	f.visible[hwnd] = true
}

func (f *fakeTaskbarDesktop) setAppBarState(hwnd uintptr, flags uint32) bool {
	f.stateCalls = append(f.stateCalls, fakeAppBarStateCall{hwnd: hwnd, flags: flags})
	f.appBarState[hwnd] = flags
	return true
}

func (f *fakeTaskbarDesktop) setWorkArea(rect taskbarRect) bool {
	f.setCalls = append(f.setCalls, rect)
	if f.failWorkArea {
		return false
	}
	for i := range f.monitors {
		if taskbarRectContains(f.monitors[i].info.RcMonitor, rect) {
			f.monitors[i].info.RcWork = rect
			return true
		}
	}
	return false
}

func (f *fakeTaskbarDesktop) monitor(handle uintptr) taskbarMonitor {
	for _, monitor := range f.monitors {
		if monitor.handle == handle {
			return monitor
		}
	}
	return taskbarMonitor{}
}

func (f *fakeTaskbarDesktop) monitorArea(handle uintptr) taskbarRect {
	for _, monitor := range f.monitors {
		if monitor.handle == handle {
			return monitor.info.RcWork
		}
	}
	return taskbarRect{}
}

func (f *fakeTaskbarDesktop) resetCalls() {
	f.hideCalls = nil
	f.showCalls = nil
	f.showSecCalls = nil
	f.setCalls = nil
	f.stateCalls = nil
}

func rectsEqual(got, want []taskbarRect) bool {
	if len(got) != len(want) {
		return false
	}
	for i := range want {
		if got[i] != want[i] {
			return false
		}
	}
	return true
}

func uintptrsEqual(got, want []uintptr) bool {
	if len(got) != len(want) {
		return false
	}
	for i := range want {
		if got[i] != want[i] {
			return false
		}
	}
	return true
}

func TestFindSecondaryTaskbarWindows(t *testing.T) {
	var seenAfter []uintptr
	got := findSecondaryTaskbarWindows(func(after uintptr) uintptr {
		seenAfter = append(seenAfter, after)
		switch after {
		case 0:
			return 11
		case 11:
			return 22
		}
		return 0
	})
	if !uintptrsEqual(got, []uintptr{11, 22}) {
		t.Fatalf("taskbar windows = %v, want [11 22]", got)
	}
	if !uintptrsEqual(seenAfter, []uintptr{0, 11, 22}) {
		t.Fatalf("enumeration starts = %v, want [0 11 22]", seenAfter)
	}
	if none := findSecondaryTaskbarWindows(func(uintptr) uintptr { return 0 }); len(none) != 0 {
		t.Fatalf("no taskbars = %v, want empty", none)
	}
	calls := 0
	many := findSecondaryTaskbarWindows(func(after uintptr) uintptr {
		calls++
		return uintptr(calls)
	})
	if len(many) != taskbarMaxTaskbars || calls != taskbarMaxTaskbars {
		t.Fatalf("cap = %d windows after %d calls, want %d", len(many), calls, taskbarMaxTaskbars)
	}
}

func TestTaskbarHideHidesSecondaryTaskbarsAndWidensWorkAreas(t *testing.T) {
	f := newFakeTaskbarDesktop()
	sys := f.system()
	primaryOriginal := f.monitorArea(1)
	primaryFull := f.monitor(1).info.RcMonitor
	if !taskbarHideWith(sys, f.primary, taskbarABSAutohide, primaryOriginal, primaryFull, f.secondary) {
		t.Fatal("taskbarHideWith returned false")
	}
	if !uintptrsEqual(f.hideCalls, []uintptr{100, 201, 301}) {
		t.Fatalf("hidden windows = %v, want [100 201 301]", f.hideCalls)
	}
	for hwnd, visible := range f.visible {
		if visible {
			t.Fatalf("taskbar window %d is still visible", hwnd)
		}
	}
	if f.appBarState[100] != 0 {
		t.Fatalf("app bar state = %d, want 0 while hidden", f.appBarState[100])
	}
	if len(f.stateCalls) != 1 || f.stateCalls[0] != (fakeAppBarStateCall{hwnd: 100, flags: 0}) {
		t.Fatalf("app bar state calls = %#v, want one clear of auto-hide", f.stateCalls)
	}
	wantCalls := []taskbarRect{primaryFull, f.monitor(2).info.RcMonitor, f.monitor(3).info.RcMonitor}
	if !rectsEqual(f.setCalls, wantCalls) {
		t.Fatalf("work area calls = %#v, want %#v", f.setCalls, wantCalls)
	}
	for handle := uintptr(1); handle <= 3; handle++ {
		if got := f.monitorArea(handle); got != f.monitor(handle).info.RcMonitor {
			t.Fatalf("monitor %d work area = %#v, want full bounds %#v", handle, got, f.monitor(handle).info.RcMonitor)
		}
	}
}

func TestTaskbarWidenIsIdempotentAndRestoresPerDisplay(t *testing.T) {
	f := newFakeTaskbarDesktop()
	sys := f.system()
	taskbars := append([]uintptr{f.primary}, f.secondary...)
	originalPrimary := f.monitorArea(1)
	wantRestore := []taskbarRect{f.monitor(2).info.RcWork, f.monitor(3).info.RcWork}
	restoreAreas := secondaryRestoreAreasWith(sys, taskbars)
	if !rectsEqual(restoreAreas, wantRestore) {
		t.Fatalf("secondary restore areas = %#v, want %#v", restoreAreas, wantRestore)
	}
	primaryFull := f.monitor(1).info.RcMonitor
	if !taskbarHideWith(sys, f.primary, 0, originalPrimary, primaryFull, f.secondary) {
		t.Fatal("taskbarHideWith returned false")
	}
	before := len(f.setCalls)
	if !widenTaskbarMonitorAreasWith(sys, taskbars) {
		t.Fatal("second widen returned false")
	}
	if len(f.setCalls) != before {
		t.Fatalf("second widen made %d extra work-area calls, want 0", len(f.setCalls)-before)
	}

	flags := uint32(taskbarABSAutohide)
	state := &taskbarState{RestoreTo: &flags, RestoreArea: &originalPrimary, RestoreAreas: restoreAreas}
	f.resetCalls()
	restoreTaskbarStateWith(sys, state)
	wantCalls := []taskbarRect{originalPrimary, wantRestore[0], wantRestore[1]}
	if !rectsEqual(f.setCalls, wantCalls) {
		t.Fatalf("restore work area calls = %#v, want %#v", f.setCalls, wantCalls)
	}
	if f.monitorArea(1) != originalPrimary || f.monitorArea(2) != wantRestore[0] || f.monitorArea(3) != wantRestore[1] {
		t.Fatalf("restored work areas = primary %#v, secondary %#v, %#v", f.monitorArea(1), f.monitorArea(2), f.monitorArea(3))
	}
	if !uintptrsEqual(f.showCalls, []uintptr{100}) {
		t.Fatalf("shown primary windows = %v, want [100]", f.showCalls)
	}
	if !uintptrsEqual(f.showSecCalls, []uintptr{201, 301}) {
		t.Fatalf("shown secondary windows = %v, want [201 301]", f.showSecCalls)
	}
	for hwnd, visible := range f.visible {
		if !visible {
			t.Fatalf("taskbar window %d was not shown again", hwnd)
		}
	}
	if f.appBarState[100] != taskbarABSAutohide {
		t.Fatalf("app bar state = %d, want %d", f.appBarState[100], taskbarABSAutohide)
	}
	if len(f.stateCalls) != 1 || f.stateCalls[0] != (fakeAppBarStateCall{hwnd: 100, flags: taskbarABSAutohide}) {
		t.Fatalf("app bar state calls = %#v, want one restore", f.stateCalls)
	}
}

func TestRestoreSkipsWorkAreaWhenDisplayOrTaskbarIsGone(t *testing.T) {
	flags := uint32(taskbarABSAutohide)

	setup := func() (*fakeTaskbarDesktop, *taskbarSystem, *taskbarState) {
		f := newFakeTaskbarDesktop()
		sys := f.system()
		taskbars := append([]uintptr{f.primary}, f.secondary...)
		primary := f.monitorArea(1)
		areas := secondaryRestoreAreasWith(sys, taskbars)
		if !taskbarHideWith(sys, f.primary, flags, primary, f.monitor(1).info.RcMonitor, f.secondary) {
			t.Fatal("taskbarHideWith returned false")
		}
		state := &taskbarState{RestoreTo: &flags, RestoreArea: &primary, RestoreAreas: areas}
		f.resetCalls()
		return f, sys, state
	}

	t.Run("secondary display gone", func(t *testing.T) {
		f, sys, state := setup()
		wantRestore := append([]taskbarRect(nil), state.RestoreAreas...)
		f.monitors = f.monitors[:2]
		f.secondary = []uintptr{201}
		delete(f.taskbarOwner, 301)
		delete(f.visible, 301)
		restoreTaskbarStateWith(sys, state)
		wantCalls := []taskbarRect{*state.RestoreArea, wantRestore[0]}
		if !rectsEqual(f.setCalls, wantCalls) {
			t.Fatalf("restore work area calls = %#v, want %#v", f.setCalls, wantCalls)
		}
		if f.monitorArea(1) != *state.RestoreArea || f.monitorArea(2) != wantRestore[0] {
			t.Fatalf("restored work areas = primary %#v, secondary %#v", f.monitorArea(1), f.monitorArea(2))
		}
		if !uintptrsEqual(f.showSecCalls, []uintptr{201}) {
			t.Fatalf("shown secondary windows = %v, want [201]", f.showSecCalls)
		}
	})

	t.Run("secondary taskbar gone", func(t *testing.T) {
		f, sys, state := setup()
		wantRestore := append([]taskbarRect(nil), state.RestoreAreas...)
		fullDisplay3 := f.monitor(3).info.RcMonitor
		f.secondary = []uintptr{201}
		delete(f.taskbarOwner, 301)
		delete(f.visible, 301)
		restoreTaskbarStateWith(sys, state)
		wantCalls := []taskbarRect{*state.RestoreArea, wantRestore[0]}
		if !rectsEqual(f.setCalls, wantCalls) {
			t.Fatalf("restore work area calls = %#v, want %#v", f.setCalls, wantCalls)
		}
		if f.monitorArea(2) != wantRestore[0] {
			t.Fatalf("monitor 2 work area = %#v, want %#v", f.monitorArea(2), wantRestore[0])
		}
		if got := f.monitorArea(3); got != fullDisplay3 {
			t.Fatalf("monitor 3 work area = %#v, want untouched full bounds %#v", got, fullDisplay3)
		}
		if !uintptrsEqual(f.showSecCalls, []uintptr{201}) {
			t.Fatalf("shown secondary windows = %v, want [201]", f.showSecCalls)
		}
		if len(f.showCalls) != 1 || f.showCalls[0] != 100 {
			t.Fatalf("shown primary windows = %v, want [100]", f.showCalls)
		}
	})

	t.Run("primary taskbar gone", func(t *testing.T) {
		f, sys, state := setup()
		areas := append([]taskbarRect(nil), state.RestoreAreas...)
		primaryFull := f.monitor(1).info.RcMonitor
		f.primary = 0
		delete(f.taskbarOwner, 100)
		delete(f.visible, 100)
		restoreTaskbarStateWith(sys, state)
		if !rectsEqual(f.setCalls, areas) {
			t.Fatalf("restore work area calls = %#v, want secondary areas only %#v", f.setCalls, areas)
		}
		if got := f.monitorArea(1); got != primaryFull {
			t.Fatalf("primary work area = %#v, want untouched full bounds %#v", got, primaryFull)
		}
		if f.monitorArea(2) != areas[0] || f.monitorArea(3) != areas[1] {
			t.Fatalf("secondary work areas = %#v, %#v, want %#v, %#v", f.monitorArea(2), f.monitorArea(3), areas[0], areas[1])
		}
		if len(f.showCalls) != 0 || len(f.stateCalls) != 0 {
			t.Fatalf("primary taskbar calls = show %v, state %#v, want none", f.showCalls, f.stateCalls)
		}
		if !uintptrsEqual(f.showSecCalls, []uintptr{201, 301}) {
			t.Fatalf("shown secondary windows = %v, want [201 301]", f.showSecCalls)
		}
	})
}
