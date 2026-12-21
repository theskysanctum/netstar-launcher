// Package storefile reads and writes small JSON stores.
//
// A write lands whole or not at all: the new text goes to a temporary file in
// the same folder and is renamed over the old file. Unless the caller opts
// out, the previous good copy stays beside the file as <name>.bak, and a read
// falls back to it when the main file will not parse.
package storefile

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
)

// ReadJSON returns the value saved at path, then path+".bak", then fallback.
func ReadJSON(path string, fallback any) any {
	for _, candidate := range []string{path, path + ".bak"} {
		data, err := os.ReadFile(candidate)
		if err != nil {
			continue
		}
		var value any
		if json.Unmarshal(data, &value) == nil && value != nil {
			return value
		}
	}
	return fallback
}

// WriteJSON writes value as indented JSON with a trailing newline.
func WriteJSON(path string, value any, backup bool) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	temp := filepath.Join(dir, "."+filepath.Base(path)+"."+strconv.Itoa(os.Getpid())+".tmp")
	if err := os.WriteFile(temp, data, 0o644); err != nil {
		return err
	}
	defer os.Remove(temp)
	if backup {
		if previous, err := os.ReadFile(path); err == nil {
			_ = os.WriteFile(path+".bak", previous, 0o644)
		}
	}
	return os.Rename(temp, path)
}
