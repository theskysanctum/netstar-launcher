//go:build windows

package platform

import (
	"fmt"
	"path/filepath"
	"syscall"
	"unsafe"
)

var shFileOperationW = shell32.NewProc("SHFileOperationW")

const (
	foDelete          = 0x0003
	fofSilent         = 0x0004
	fofNoConfirmation = 0x0010
	fofAllowUndo      = 0x0040
	fofNoErrorUI      = 0x0400
)

// shFileOpStruct matches SHFILEOPSTRUCTW from shellapi.h. The field order and
// alignment are the same on 32-bit and 64-bit Windows.
type shFileOpStruct struct {
	hwnd                  uintptr
	wFunc                 uint32
	pFrom                 *uint16
	pTo                   *uint16
	fFlags                uint16
	fAnyOperationsAborted int32
	hNameMappings         uintptr
	lpszProgressTitle     *uint16
}

// TrashPath moves one file or folder to the Windows Recycle Bin.
func TrashPath(path string) error {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	from, err := syscall.UTF16FromString(absolute)
	if err != nil {
		return err
	}
	// pFrom must end in two null characters: one for the path, one for the list.
	from = append(from, 0)
	operation := shFileOpStruct{
		wFunc:  foDelete,
		pFrom:  &from[0],
		fFlags: fofAllowUndo | fofNoConfirmation | fofSilent | fofNoErrorUI,
	}
	result, _, _ := shFileOperationW.Call(uintptr(unsafe.Pointer(&operation)))
	if result != 0 {
		return fmt.Errorf("move to Recycle Bin failed with code %d", result)
	}
	if operation.fAnyOperationsAborted != 0 {
		return fmt.Errorf("move to Recycle Bin was cancelled")
	}
	return nil
}
