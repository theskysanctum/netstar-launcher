//go:build windows

package update

import (
	"os/exec"
	"syscall"
)

// spawnHelper starts the hidden VBS launcher with cmd's start, so the helper
// is not tied to this process's job and keeps running after the launcher
// closes. wscript starts PowerShell with no console window.
func defaultSpawnHelper(vbs string) error {
	cmd := exec.Command("cmd.exe", "/c", "start", "", "wscript.exe", vbs)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x00000008}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}
