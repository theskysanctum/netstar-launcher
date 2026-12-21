package emulation

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// RetroArch cores as files, matching electron/core-download.js: the buildbot
// folder, the renamed cores, findCore/corePath, and the first-time download
// when a pending Batocera core is missing.
const (
	coreFileSuffix   = "_libretro.dll"
	coresBuild       = "https://buildbot.libretro.com/nightly/windows/x86_64/latest"
	coreDownloadMax  = 4
	coreDownloadTime = 120 * time.Second
)

var coreRenamed = map[string]string{
	"genesisplusgx":    "genesis_plus_gx",
	"mupen64plus-next": "mupen64plus_next",
	"mame2003-plus":    "mame2003_plus",
	"mame2010-plus":    "mame2010_plus",
}

func coreFile(name string) string {
	return name + coreFileSuffix
}

// coreNames returns every buildbot-style name a core might be published under,
// most likely first.
func coreNames(core string) []string {
	list := []string{}
	add := func(name string) {
		if name == "" {
			return
		}
		for _, existing := range list {
			if existing == name {
				return
			}
		}
		list = append(list, name)
	}
	add(coreRenamed[strings.ToLower(core)])
	add(core)
	if strings.Contains(core, "-") {
		add(strings.ReplaceAll(core, "-", "_"))
	}
	if strings.Contains(core, "_") {
		add(strings.ReplaceAll(core, "_", "-"))
	}
	return list
}

// corePath is where a core would be written: the first candidate's file name.
func corePath(retroArch *detectedEmulator, core string) string {
	names := coreNames(core)
	if retroArch == nil || len(names) == 0 {
		return ""
	}
	return filepath.Join(retroArch.InstallDir, "cores", coreFile(names[0]))
}

// findCore returns the core's file in that RetroArch under any of its names, or
// "" when it is not there or is empty.
func findCore(retroArch *detectedEmulator, core string) string {
	if retroArch == nil {
		return ""
	}
	for _, name := range coreNames(core) {
		file := filepath.Join(retroArch.InstallDir, "cores", coreFile(name))
		info, err := os.Stat(file)
		if err == nil && info.Mode().IsRegular() && info.Size() > 0 {
			return file
		}
	}
	return ""
}

func hasCore(retroArch *detectedEmulator, core string) bool {
	return findCore(retroArch, core) != ""
}

// dllFromZip returns the first DLL inside a buildbot zip archive.
func dllFromZip(data []byte) ([]byte, error) {
	reader, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, errors.New("the file is not a zip archive")
	}
	for _, file := range reader.File {
		if !strings.HasSuffix(strings.ToLower(file.Name), ".dll") {
			continue
		}
		opened, err := file.Open()
		if err != nil {
			return nil, errors.New("the zip has a broken directory")
		}
		dll, err := io.ReadAll(opened)
		_ = opened.Close()
		if err != nil {
			return nil, errors.New("the zip has a broken directory")
		}
		return dll, nil
	}
	return nil, errors.New("the archive holds no core")
}

func downloadCore(target string, redirects int) ([]byte, error) {
	client := &http.Client{
		Timeout: coreDownloadTime,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	request, err := http.NewRequest(http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", "NetStar Launcher")
	response, err := client.Do(request)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, errors.New("the download timed out")
		}
		return nil, err
	}
	defer response.Body.Close()

	status := response.StatusCode
	if status >= 300 && status < 400 && response.Header.Get("Location") != "" {
		_, _ = io.Copy(io.Discard, response.Body)
		if redirects <= 0 {
			return nil, errors.New("too many redirects")
		}
		base, err := url.Parse(target)
		if err != nil {
			return nil, err
		}
		next, err := base.Parse(response.Header.Get("Location"))
		if err != nil {
			return nil, err
		}
		return downloadCore(next.String(), redirects-1)
	}
	if status != http.StatusOK {
		_, _ = io.Copy(io.Discard, response.Body)
		return nil, fmt.Errorf("libretro answered %d", status)
	}
	return io.ReadAll(response.Body)
}

// ensureCore makes sure the core is in that RetroArch's cores folder,
// downloading it only when it is missing. The download is the one slow network
// call in this service and has a two-minute timeout, like core-download.js.
func ensureCore(retroArch *detectedEmulator, core string) (string, error) {
	if retroArch == nil || core == "" {
		return "", errors.New("There is no RetroArch to put a core in.")
	}
	if present := findCore(retroArch, core); present != "" {
		return present, nil
	}

	failures := []string{}
	for _, name := range coreNames(core) {
		archive, err := downloadCore(fmt.Sprintf("%s/%s.zip", coresBuild, coreFile(name)), coreDownloadMax)
		if err != nil {
			failures = append(failures, fmt.Sprintf("%s: %s", name, err.Error()))
			continue
		}
		dll, err := dllFromZip(archive)
		if err != nil {
			return "", fmt.Errorf("The %s core archive could not be read: %s", name, err.Error())
		}
		target := filepath.Join(retroArch.InstallDir, "cores", coreFile(name))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return "", err
		}
		partial := target + ".part"
		if err := os.WriteFile(partial, dll, 0o644); err != nil {
			return "", err
		}
		if err := os.Rename(partial, target); err != nil {
			_ = os.Remove(partial)
			return "", err
		}
		return target, nil
	}

	return "", fmt.Errorf("The %s core could not be downloaded (%s).", core, strings.Join(failures, "; "))
}
