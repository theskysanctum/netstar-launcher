//go:build !windows

package system

import "syscall"

func sysProcAttr() *syscall.SysProcAttr { return nil }
