//go:build !windows

package platform

import "errors"

// FileIcon is a Windows shell feature; other platforms have no shared
// executable icon reader, so the tile keeps its letter or bundled glyph.
func FileIcon(path string) ([]byte, error) {
	return nil, errors.New("reading a file's icon is not available on this platform")
}
