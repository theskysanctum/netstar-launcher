// Package buildinfo reads the build stamp that CI writes to build-info.json
// and describes where the launcher's public pages live.
package buildinfo

import (
	"encoding/json"
	"strings"
)

const (
	// WebsiteURL is the launcher's page on the NetStar site.
	WebsiteURL = "https://theskysanctum.com/netstar-launcher/"
	// DownloadURL is the launcher's download page.
	DownloadURL = "https://theskysanctum.com/netstar-launcher/download/"
	// ReleasesURL is the GitHub releases page.
	ReleasesURL = "https://github.com/theskysanctum/netstar-launcher/releases"
)

// Info is the stamp embedded from build-info.json. A local checkout keeps the
// development stamp (build "dev", number 0).
type Info struct {
	Build   string `json:"build"`
	Commit  string `json:"commit"`
	Number  int    `json:"number"`
	BuiltAt string `json:"builtAt"`
}

// Dev is the stamp of a checkout that has not been stamped by CI.
var Dev = Info{Build: "dev"}

// Parse reads a build stamp. A missing or broken stamp reads as development,
// as Electron's build-info.js does.
func Parse(data []byte) Info {
	var info Info
	if len(data) == 0 || json.Unmarshal(data, &info) != nil {
		return Dev
	}
	info.Build = strings.TrimSpace(info.Build)
	info.Commit = strings.TrimSpace(info.Commit)
	info.BuiltAt = strings.TrimSpace(info.BuiltAt)
	if info.Build == "" {
		info.Build = "dev"
	}
	if info.Number < 0 {
		info.Number = 0
	}
	if info.Build == "dev" {
		info.Number = 0
	}
	return info
}

// Describe returns a short line for the About pane and logs.
func (i Info) Describe() string {
	if i.Build == "" || i.Build == "dev" {
		return "development build"
	}
	return "build " + i.Build
}
