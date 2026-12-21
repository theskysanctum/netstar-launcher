//go:build !windows

package update

import "errors"

// spawnHelper is Windows only: the other platforms update through their
// package or download page.
func defaultSpawnHelper(string) error {
	return errors.New("automatic update installation is only available on Windows")
}
