package programs

import (
	"os"
	"path/filepath"
)

// This file ports the tile table and lookup helpers from
// electron/netstar-programs.js: NetStar Launcher's own programs, shipped as
// permanent tiles on the Apps tab.

type shippedProgram struct {
	ID          string
	Name        string
	Label       string
	Folder      string
	Description string
	Glyph       string
	Art         string
	Tint        *int
	Installable bool
}

func intPtr(v int) *int { return &v }

var shippedPrograms = []shippedProgram{
	{
		ID:          "netstar-store",
		Name:        "NetStar Store",
		Label:       "Store",
		Folder:      "netstar-store",
		Description: "Installs emulators and tools from plain URLs, then wires them",
		Glyph:       "storefront",
	},
	{
		ID:          "netstar-downloads",
		Name:        "NetStar Downloads",
		Label:       "Downloads",
		Folder:      "netstar-downloads",
		Description: "Watches the clipboard and downloads every copied link with aria2",
		Installable: true,
		Glyph:       "download",
		Tint:        intPtr(25),
	},
	{
		ID:          "netstar-escapes",
		Name:        "NetStar Escapes",
		Label:       "Escapes",
		Folder:      "netstar-escapes",
		Description: "Animated desktop wallpapers: web, image, video and application wallpapers, with an editor and a creator",
		Installable: true,
		Glyph:       "wallpaper",
	},
}

func shippedByID(id string) *shippedProgram {
	for i := range shippedPrograms {
		if shippedPrograms[i].ID == id {
			return &shippedPrograms[i]
		}
	}
	return nil
}

func executableBase() string {
	exe, err := os.Executable()
	if err != nil || exe == "" {
		return ""
	}
	return filepath.Dir(exe)
}

func siblingBase() string {
	base := executableBase()
	if base == "" {
		return ""
	}
	return filepath.Dir(base)
}

// isReady reports whether a program folder holds its own package.json.
func isReady(directory string) bool {
	info, err := os.Stat(filepath.Join(directory, "package.json"))
	return err == nil && !info.IsDir()
}

// locate finds the program's folder inside the first place it was checked out.
func locate(program *shippedProgram, bases []string) string {
	for _, base := range bases {
		if base == "" {
			continue
		}
		directory := filepath.Join(base, program.Folder)
		if isReady(directory) {
			return directory
		}
	}
	return ""
}

// availableShipped returns the NetStar program tiles present on this PC, plus
// the installable ones the Store can install while their folder is missing.
func (s *Service) availableShipped() []map[string]any {
	bases := []string{s.baseDir, siblingBase()}
	if s.baseDir == "" {
		bases = []string{executableBase(), siblingBase()}
	}
	out := make([]map[string]any, 0)
	for i := range shippedPrograms {
		program := &shippedPrograms[i]
		directory := locate(program, bases)
		if directory == "" && !program.Installable {
			continue
		}
		entry := map[string]any{
			"id":          program.ID,
			"name":        program.Name,
			"label":       program.Label,
			"description": program.Description,
			"glyph":       program.Glyph,
			"icon":        program.Art,
			"target":      directory,
			"missing":     directory == "",
			"installable": program.Installable,
			"permanent":   true,
			"shipped":     true,
		}
		if program.Tint != nil {
			entry["tint"] = *program.Tint
		}
		out = append(out, entry)
	}
	return out
}
