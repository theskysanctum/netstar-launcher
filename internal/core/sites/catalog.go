// Package sites serves the Entertainment websites, the web applications and
// the Shopping and Hubs catalogs of NetStar Shell.
//
// The catalogs ship with the launcher (their JSON is written from the Electron
// files by scripts/export-sites-catalogs.js) and cannot be edited or removed.
// The sites a person adds live in apps.json in the profile folder, in the same
// shape electron/apps.js reads and writes.
package sites

import (
	"embed"
	"encoding/base64"
	"encoding/json"
	"path"
	"strings"
)

//go:embed data/catalog.json
var catalogJSON []byte

//go:embed data/marks
var marksFS embed.FS

// Site is one catalog row. The same shape serves the website lists, the web
// applications and the live FMHY harvest.
type Site struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	URL      string `json:"url"`
	Kind     string `json:"kind,omitempty"`
	Type     string `json:"type,omitempty"`
	Tier     string `json:"tier,omitempty"`
	Section  string `json:"section,omitempty"`
	Category string `json:"category,omitempty"`
	Adult    bool   `json:"adult,omitempty"`
}

// Sort is one FMHY section: the value a site's type holds and the label the
// page draws on the sort button.
type Sort struct {
	Type  string `json:"type"`
	Label string `json:"label"`
}

type catalog struct {
	Core           []Site            `json:"core"`
	Shopping       []Site            `json:"shopping"`
	Xrated         []Site            `json:"xrated"`
	WebApps        []Site            `json:"webApps"`
	WebAppCategory map[string]string `json:"webAppCategory"`
	FMHYSorts      map[string][]Sort `json:"fmhySorts"`
	AdultHosts     []string          `json:"adultHosts"`
}

func parseCatalog() catalog {
	var c catalog
	if err := json.Unmarshal(catalogJSON, &c); err != nil {
		panic("sites: invalid embedded catalog: " + err.Error())
	}
	return c
}

// loadMarks reads the shipped site marks embedded beside the catalog.
// Like apps.js shippedIcon, a .svg mark wins over a .png one for the same id.
func loadMarks() map[string]string {
	marks := map[string]string{}
	entries, err := marksFS.ReadDir("data/marks")
	if err != nil {
		return marks
	}
	type pick struct {
		name string
		ext  string
	}
	chosen := map[string]pick{}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		rawExt := path.Ext(name)
		ext := strings.ToLower(rawExt)
		if ext != ".svg" && ext != ".png" {
			continue
		}
		id := strings.TrimSuffix(name, rawExt)
		if id == "" {
			continue
		}
		current, ok := chosen[id]
		if !ok || (current.ext != ".svg" && ext == ".svg") {
			chosen[id] = pick{name: name, ext: ext}
		}
	}
	for id, selected := range chosen {
		data, err := marksFS.ReadFile("data/marks/" + selected.name)
		if err != nil {
			continue
		}
		mime := "image/png"
		if selected.ext == ".svg" {
			mime = "image/svg+xml"
		}
		marks[id] = "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
	}
	return marks
}
