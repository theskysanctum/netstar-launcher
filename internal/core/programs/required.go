package programs

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
)

// This file ports electron/required-apps.js: the permanent tiles on the Apps
// tab. Brave is always listed (its tile says it is missing when it is not
// installed), then every installer program that is actually present.

// permanentEntry is one tile from required-apps.js.
type permanentEntry struct {
	ID     string
	Name   string
	Target string
}

// requiredApp is one entry of INSTALLED_APPS.
type requiredApp struct {
	ID    string
	Name  string
	Paths []string
}

func joinParts(base string, parts ...string) string {
	all := make([]string, 0, len(parts)+1)
	all = append(all, base)
	all = append(all, parts...)
	return filepath.Join(all...)
}

func programFilesBases() []string {
	if runtime.GOOS != "windows" {
		return nil
	}
	pf := strings.TrimSpace(os.Getenv("ProgramFiles"))
	if pf == "" {
		pf = `C:\Program Files`
	}
	x86 := strings.TrimSpace(os.Getenv("ProgramFiles(x86)"))
	if x86 == "" {
		x86 = `C:\Program Files (x86)`
	}
	return []string{pf, x86}
}

func inProgramFiles(parts ...string) []string {
	out := make([]string, 0, 2)
	for _, base := range programFilesBases() {
		out = append(out, joinParts(base, parts...))
	}
	return out
}

func inLocalAppData(parts ...string) []string {
	base := strings.TrimSpace(os.Getenv("LOCALAPPDATA"))
	if base == "" {
		return nil
	}
	return []string{joinParts(base, parts...)}
}

func inRoamingAppData(parts ...string) []string {
	base := strings.TrimSpace(os.Getenv("APPDATA"))
	if base == "" {
		return nil
	}
	return []string{joinParts(base, parts...)}
}

func concatPaths(groups ...[]string) []string {
	out := []string{}
	for _, group := range groups {
		out = append(out, group...)
	}
	return out
}

func bravePaths() []string {
	return concatPaths(
		inProgramFiles("BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
		inLocalAppData("BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
		inLocalAppData("Programs", "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
	)
}

var installedApps = []requiredApp{
	{ID: "7zip", Name: "7-Zip", Paths: inProgramFiles("7-Zip", "7zFM.exe")},
	{ID: "audacity", Name: "Audacity", Paths: concatPaths(
		inProgramFiles("Audacity", "Audacity.exe"),
		inProgramFiles("Audacity *", "Audacity.exe"),
		inProgramFiles("Audacity *", "bin", "Audacity*.exe"),
	)},
	{ID: "bitwarden", Name: "Bitwarden", Paths: concatPaths(
		inLocalAppData("Programs", "Bitwarden", "Bitwarden.exe"),
		inProgramFiles("Bitwarden", "Bitwarden.exe"),
	)},
	{ID: "discord", Name: "Discord", Paths: inLocalAppData("Discord", "app-*", "Discord.exe")},
	{ID: "dockerdesktop", Name: "Docker Desktop", Paths: inProgramFiles("Docker", "Docker", "Docker Desktop.exe")},
	{ID: "gimp", Name: "GIMP", Paths: concatPaths(
		inProgramFiles("GIMP *", "bin", "gimp-3.exe"),
		inProgramFiles("GIMP *", "bin", "gimp-3.0.exe"),
		inProgramFiles("GIMP *", "bin", "gimp-2.10.exe"),
		inProgramFiles("GIMP *", "bin", "gimp-2.8.exe"),
	)},
	{ID: "git", Name: "Git Bash", Paths: inProgramFiles("Git", "git-bash.exe")},
	{ID: "githubdesktop", Name: "GitHub Desktop", Paths: inLocalAppData("GitHubDesktop", "GitHubDesktop.exe")},
	{ID: "greenshot", Name: "Greenshot", Paths: inProgramFiles("Greenshot", "Greenshot.exe")},
	{ID: "handbrake", Name: "HandBrake", Paths: inProgramFiles("HandBrake", "HandBrake.exe")},
	{ID: "libreoffice", Name: "LibreOffice", Paths: inProgramFiles("LibreOffice", "program", "soffice.exe")},
	{ID: "obsstudio", Name: "OBS Studio", Paths: inProgramFiles("obs-studio", "bin", "64bit", "obs64.exe")},
	{ID: "putty", Name: "PuTTY", Paths: inProgramFiles("PuTTY", "putty.exe")},
	{ID: "telegram", Name: "Telegram", Paths: concatPaths(
		inLocalAppData("Telegram Desktop", "Telegram.exe"),
		inRoamingAppData("Telegram Desktop", "Telegram.exe"),
	)},
	{ID: "thunderbird", Name: "Thunderbird", Paths: inProgramFiles("Mozilla Thunderbird", "thunderbird.exe")},
	{ID: "vlc", Name: "VLC", Paths: inProgramFiles("VideoLAN", "VLC", "vlc.exe")},
	{ID: "vscode", Name: "Visual Studio Code", Paths: concatPaths(
		inLocalAppData("Programs", "Microsoft VS Code", "Code.exe"),
		inProgramFiles("Microsoft VS Code", "Code.exe"),
	)},
	{ID: "whatsapp", Name: "WhatsApp", Paths: concatPaths(
		inLocalAppData("WhatsApp", "WhatsApp.exe"),
		inLocalAppData("Programs", "WhatsApp", "WhatsApp.exe"),
	)},
	{ID: "winscp", Name: "WinSCP", Paths: inProgramFiles("WinSCP", "WinSCP.exe")},
}

// permanentCategories ports PERMANENT_CATEGORY from electron/programs.js.
var permanentCategories = map[string]string{
	"7zip":          "utilities",
	"audacity":      "media",
	"bitwarden":     "utilities",
	"brave":         "internet",
	"discord":       "communication",
	"dockerdesktop": "development",
	"gimp":          "creative",
	"git":           "development",
	"githubdesktop": "development",
	"greenshot":     "utilities",
	"handbrake":     "media",
	"libreoffice":   "work",
	"obsstudio":     "media",
	"putty":         "development",
	"telegram":      "communication",
	"thunderbird":   "communication",
	"vlc":           "media",
	"vscode":        "development",
	"whatsapp":      "communication",
	"winscp":        "development",
}

// segmentPattern turns one path segment with * wildcards into a
// case-insensitive regular expression.
func segmentPattern(segment string) *regexp.Regexp {
	var b strings.Builder
	b.WriteString("(?i)^")
	for _, r := range segment {
		if r == '*' {
			b.WriteString(`[^\\/]*`)
			continue
		}
		b.WriteString(regexp.QuoteMeta(string(r)))
	}
	b.WriteString("$")
	return regexp.MustCompile(b.String())
}

// resolvePath finds the path a pattern names, or "" when nothing is there.
// A pattern may have * in more than one segment; the highest name wins, so an
// app that keeps a folder per version is found at its newest.
func resolvePath(pattern string) string {
	if pattern == "" {
		return ""
	}
	if !strings.Contains(pattern, "*") {
		if _, err := os.Stat(pattern); err == nil {
			return pattern
		}
		return ""
	}
	sep := string(filepath.Separator)
	parts := strings.Split(pattern, sep)
	if len(parts) < 2 {
		return ""
	}
	current := []string{parts[0] + sep}
	for _, segment := range parts[1:] {
		next := []string{}
		if !strings.Contains(segment, "*") {
			for _, base := range current {
				candidate := filepath.Join(base, segment)
				if _, err := os.Stat(candidate); err == nil {
					next = append(next, candidate)
				}
			}
		} else {
			wanted := segmentPattern(segment)
			for _, base := range current {
				entries, err := os.ReadDir(base)
				if err != nil {
					continue
				}
				names := make([]string, 0, len(entries))
				for _, entry := range entries {
					names = append(names, entry.Name())
				}
				sort.Strings(names)
				for i := len(names) - 1; i >= 0; i-- {
					if wanted.MatchString(names[i]) {
						next = append(next, filepath.Join(base, names[i]))
					}
				}
			}
		}
		current = next
		if len(current) == 0 {
			return ""
		}
	}
	if len(current) == 0 {
		return ""
	}
	return current[0]
}

func firstExisting(patterns []string) string {
	for _, pattern := range patterns {
		if found := resolvePath(pattern); found != "" {
			return found
		}
	}
	return ""
}

// darwinApplicationRoots lists the standard macOS application folders.
func darwinApplicationRoots(home string) []string {
	roots := []string{"/Applications"}
	if home = strings.TrimSpace(home); home != "" {
		roots = append(roots, filepath.Join(home, "Applications"))
	}
	return roots
}

// firstAppInRoots returns the first app bundle found under roots, or "".
func firstAppInRoots(appNames, roots []string) string {
	for _, root := range roots {
		if root == "" {
			continue
		}
		for _, name := range appNames {
			candidate := filepath.Join(root, name)
			if info, err := os.Stat(candidate); err == nil && info.IsDir() {
				return candidate
			}
		}
	}
	return ""
}

func bravePath() string {
	if runtime.GOOS == "darwin" {
		home, _ := os.UserHomeDir()
		return firstAppInRoots([]string{"Brave Browser.app"}, darwinApplicationRoots(home))
	}
	if runtime.GOOS != "windows" {
		// Linux installs Brave through a package manager, Snap or Flatpak, so
		// look on PATH and in those locations instead of only the Windows
		// program folders.
		for _, name := range []string{"brave-browser", "brave-browser-stable", "brave"} {
			if found, err := exec.LookPath(name); err == nil && found != "" {
				return found
			}
		}
		candidates := []string{
			"/usr/bin/brave-browser", "/usr/bin/brave-browser-stable", "/snap/bin/brave",
			"/var/lib/flatpak/exports/bin/com.brave.Browser",
		}
		if home, err := os.UserHomeDir(); err == nil && home != "" {
			candidates = append(candidates, filepath.Join(home, ".local", "share", "flatpak", "exports", "bin", "com.brave.Browser"))
		}
		return firstExisting(candidates)
	}
	return firstExisting(bravePaths())
}

// linuxInstalledApps lists the permanent tiles found on PATH outside Windows.
var linuxInstalledApps = []struct {
	ID       string
	Name     string
	Commands []string
}{
	{ID: "gimp", Name: "GIMP", Commands: []string{"gimp"}},
	{ID: "git", Name: "Git", Commands: []string{"git"}},
	{ID: "handbrake", Name: "HandBrake", Commands: []string{"ghb"}},
	{ID: "libreoffice", Name: "LibreOffice", Commands: []string{"libreoffice"}},
	{ID: "obsstudio", Name: "OBS Studio", Commands: []string{"obs"}},
	{ID: "vlc", Name: "VLC", Commands: []string{"vlc"}},
	{ID: "vscode", Name: "Visual Studio Code", Commands: []string{"code"}},
}

func linuxCommandPath(commands []string) string {
	for _, name := range commands {
		if found, err := exec.LookPath(name); err == nil && found != "" {
			return found
		}
	}
	return ""
}

// macInstalledApp lists a permanent tile found on macOS, by app bundle name
// and then by command-line program on PATH.
var macInstalledApps = []struct {
	ID       string
	Name     string
	Apps     []string
	Commands []string
}{
	{ID: "audacity", Name: "Audacity", Apps: []string{"Audacity.app"}},
	{ID: "bitwarden", Name: "Bitwarden", Apps: []string{"Bitwarden.app"}},
	{ID: "discord", Name: "Discord", Apps: []string{"Discord.app"}},
	{ID: "dockerdesktop", Name: "Docker Desktop", Apps: []string{"Docker.app"}},
	{ID: "gimp", Name: "GIMP", Apps: []string{"GIMP.app"}, Commands: []string{"gimp"}},
	{ID: "git", Name: "Git", Commands: []string{"git"}},
	{ID: "githubdesktop", Name: "GitHub Desktop", Apps: []string{"GitHub Desktop.app"}},
	{ID: "handbrake", Name: "HandBrake", Apps: []string{"HandBrake.app"}, Commands: []string{"ghb"}},
	{ID: "libreoffice", Name: "LibreOffice", Apps: []string{"LibreOffice.app"}, Commands: []string{"libreoffice"}},
	{ID: "obsstudio", Name: "OBS Studio", Apps: []string{"OBS.app"}, Commands: []string{"obs"}},
	{ID: "telegram", Name: "Telegram", Apps: []string{"Telegram.app"}},
	{ID: "thunderbird", Name: "Thunderbird", Apps: []string{"Thunderbird.app"}},
	{ID: "vlc", Name: "VLC", Apps: []string{"VLC.app"}, Commands: []string{"vlc"}},
	{ID: "vscode", Name: "Visual Studio Code", Apps: []string{"Visual Studio Code.app"}, Commands: []string{"code"}},
	{ID: "whatsapp", Name: "WhatsApp", Apps: []string{"WhatsApp.app"}},
}

// macInstalledAppEntries returns the permanent tiles found in the given app
// folders or on PATH. roots and lookPath are parameters so tests can run on
// any operating system.
func macInstalledAppEntries(roots []string, lookPath func(string) (string, error)) []permanentEntry {
	out := []permanentEntry{}
	for _, app := range macInstalledApps {
		target := firstAppInRoots(app.Apps, roots)
		if target == "" && lookPath != nil {
			for _, command := range app.Commands {
				if found, err := lookPath(command); err == nil && found != "" {
					target = found
					break
				}
			}
		}
		if target != "" {
			out = append(out, permanentEntry{ID: app.ID, Name: app.Name, Target: target})
		}
	}
	return out
}

// permanentApps returns the installer's permanent tiles alphabetically: Brave
// always, then whichever installed programs are on this PC.
func permanentApps() []permanentEntry {
	apps := []permanentEntry{{ID: "brave", Name: "Brave", Target: bravePath()}}
	switch runtime.GOOS {
	case "windows":
		for _, app := range installedApps {
			target := firstExisting(app.Paths)
			if target == "" {
				continue
			}
			apps = append(apps, permanentEntry{ID: app.ID, Name: app.Name, Target: target})
		}
	case "darwin":
		home, _ := os.UserHomeDir()
		apps = append(apps, macInstalledAppEntries(darwinApplicationRoots(home), exec.LookPath)...)
	default:
		for _, app := range linuxInstalledApps {
			target := linuxCommandPath(app.Commands)
			if target == "" {
				continue
			}
			apps = append(apps, permanentEntry{ID: app.ID, Name: app.Name, Target: target})
		}
	}
	sort.SliceStable(apps, func(i, j int) bool {
		return compareNames(apps[i].Name, apps[j].Name) < 0
	})
	return apps
}
