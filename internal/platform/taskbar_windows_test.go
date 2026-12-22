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
