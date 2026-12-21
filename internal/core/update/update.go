// Package update checks GitHub for the newest build release and installs it
// on Windows with a hidden helper that outlives the launcher. It is the Go
// port of electron/update.js: the page's update pane uses the same answer
// shape and the same helper behavior.
package update

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/buildinfo"
)

const (
	// ReleasesURL is the GitHub releases feed the check reads.
	ReleasesURL = "https://api.github.com/repos/theskysanctum/netstar-launcher/releases?per_page=10"
	// MaxArtifactSize bounds what an update may download (300 MiB).
	MaxArtifactSize = 300 << 20
	updateFolder    = "netstar-update"
)

var (
	buildTagPattern = regexp.MustCompile(`^build-(\d+)`)
	errBusy         = errors.New("An update is already being installed.")
	// spawnHelper starts the hidden VBS helper. Tests replace it.
	spawnHelper = defaultSpawnHelper
)

// Asset is one downloadable file on a release.
type Asset struct {
	Name   string `json:"name"`
	URL    string `json:"url"`
	Size   int64  `json:"size"`
	Digest string `json:"digest,omitempty"`
}

// Latest describes the newest build release.
type Latest struct {
	Tag         string `json:"tag"`
	Name        string `json:"name"`
	URL         string `json:"url"`
	Number      int    `json:"number"`
	PublishedAt string `json:"publishedAt"`
	Setup       *Asset `json:"setup"`
	Asset       *Asset `json:"asset"`
}

// Result is the answer of a check or install. Map gives the page the same
// keys Electron's update.js returns.
type Result struct {
	OK      bool
	Error   string
	Current buildinfo.Info
	Latest  *Latest
	Newer   bool
	Setup   string
	Install int
}

// Map turns a result into the map the Wails bridge and the page read.
func (r Result) Map() map[string]any {
	out := map[string]any{
		"ok":      r.OK,
		"current": r.Current,
		"newer":   r.Newer,
	}
	if r.Error != "" {
		out["error"] = r.Error
	}
	if r.Latest != nil {
		latest := map[string]any{
			"tag":         r.Latest.Tag,
			"name":        r.Latest.Name,
			"url":         r.Latest.URL,
			"number":      r.Latest.Number,
			"publishedAt": r.Latest.PublishedAt,
			"setup":       nil,
		}
		if r.Latest.Setup != nil {
			latest["setup"] = assetMap(r.Latest.Setup)
		}
		if r.Latest.Asset != nil {
			latest["asset"] = assetMap(r.Latest.Asset)
		}
		out["latest"] = latest
	}
	if r.Setup != "" {
		out["setup"] = r.Setup
	}
	if r.Install > 0 {
		out["install"] = r.Install
	}
	return out
}

func assetMap(asset *Asset) map[string]any {
	return map[string]any{"name": asset.Name, "url": asset.URL, "size": asset.Size}
}

// Service checks and installs updates for one build.
type Service struct {
	Current     buildinfo.Info
	Platform    string
	Arch        string
	ReleasesURL string
	Client      *http.Client
	TempRoot    string
	Quit        func()

	mu   sync.Mutex
	busy bool
}

// New returns an update service for the running launcher.
func New(current buildinfo.Info) *Service {
	return &Service{
		Current:     current,
		Platform:    runtime.GOOS,
		Arch:        runtime.GOARCH,
		ReleasesURL: ReleasesURL,
		Client:      &http.Client{Timeout: 10 * time.Minute},
	}
}

type release struct {
	TagName     string        `json:"tag_name"`
	Name        string        `json:"name"`
	HTMLURL     string        `json:"html_url"`
	PublishedAt string        `json:"published_at"`
	Assets      []releaseItem `json:"assets"`
}

type releaseItem struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
	Size               int64  `json:"size"`
	Digest             string `json:"digest"`
}

func (s *Service) httpClient() *http.Client {
	if s.Client != nil {
		return s.Client
	}
	return http.DefaultClient
}

func (s *Service) platform() string {
	if s.Platform != "" {
		return s.Platform
	}
	return runtime.GOOS
}

func (s *Service) arch() string {
	if s.Arch != "" {
		return s.Arch
	}
	return runtime.GOARCH
}

// Check asks GitHub for the newest build-N release and picks the file for
// this OS. Only Windows carries a Wails setup the launcher installs by
// itself; the old Electron setup on a build release is not picked, so the
// Wails shell never replaces itself with the other package. Linux and macOS
// answer with the release page so the page offers its download button.
func (s *Service) Check() Result {
	res := Result{Current: s.Current}
	endpoint := s.ReleasesURL
	if endpoint == "" {
		endpoint = ReleasesURL
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		res.Error = err.Error()
		return res
	}
	req.Header.Set("User-Agent", "NetStar-Launcher")
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := s.httpClient().Do(req)
	if err != nil {
		res.Error = err.Error()
		return res
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		res.Error = fmt.Sprintf("GitHub answered %d.", resp.StatusCode)
		return res
	}
	var releases []release
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&releases); err != nil {
		res.Error = "GitHub's release list could not be read."
		return res
	}
	newest, number, ok := newestBuild(releases)
	if !ok {
		res.Error = "No NetStar Launcher build release was found."
		return res
	}
	asset := selectAsset(newest.Assets, s.platform(), s.arch())
	latest := &Latest{
		Tag:         newest.TagName,
		Name:        newest.Name,
		URL:         newest.HTMLURL,
		Number:      number,
		PublishedAt: newest.PublishedAt,
	}
	if latest.Name == "" {
		latest.Name = newest.TagName
	}
	if latest.URL == "" {
		latest.URL = buildinfo.ReleasesURL
	}
	if asset != nil {
		picked := &Asset{
			Name:   filepath.Base(asset.Name),
			URL:    asset.BrowserDownloadURL,
			Size:   asset.Size,
			Digest: asset.Digest,
		}
		latest.Asset = picked
		if s.platform() == "windows" {
			latest.Setup = picked
		}
	}
	res.OK = true
	res.Latest = latest
	res.Newer = number > s.Current.Number
	return res
}

func newestBuild(releases []release) (release, int, bool) {
	for _, item := range releases {
		match := buildTagPattern.FindStringSubmatch(strings.TrimSpace(item.TagName))
		if len(match) != 2 {
			continue
		}
		number, _ := strconv.Atoi(match[1])
		if number <= 0 {
			continue
		}
		return item, number, true
	}
	return release{}, 0, false
}

// selectAsset picks the file that belongs to this OS and architecture.
func selectAsset(items []releaseItem, platform, arch string) *releaseItem {
	switch platform {
	case "windows":
		// Only the Wails setup is installed by the Wails shell. Releases made
		// before the switch also carry the Electron setup; picking that one
		// would swap this install for the Electron app.
		return pick(items, func(name string) bool {
			lower := strings.ToLower(name)
			return strings.HasSuffix(lower, ".exe") && strings.Contains(lower, "wails")
		}, func(name string) int {
			if strings.Contains(strings.ToLower(name), "setup") {
				return 0
			}
			return 1
		})
	case "linux":
		archNames := archAliases(arch)
		preferred := []string{".deb", ".rpm"}
		for _, ext := range preferred {
			if found := pick(items, func(name string) bool {
				lower := strings.ToLower(name)
				return strings.HasSuffix(lower, ext) && containsAny(lower, archNames)
			}, nil); found != nil {
				return found
			}
		}
		return nil
	case "darwin":
		archNames := archAliases(arch)
		preferred := []string{".dmg", ".zip"}
		// Prefer a file that names the architecture and then a universal one.
		for _, ext := range preferred {
			if found := pick(items, func(name string) bool {
				lower := strings.ToLower(name)
				if !strings.HasSuffix(lower, ext) {
					return false
				}
				if containsAny(lower, archNames) || strings.Contains(lower, "universal") {
					return true
				}
				return !containsOtherArch(lower, archNames)
			}, nil); found != nil {
				return found
			}
		}
		return nil
	default:
		return nil
	}
}

func pick(items []releaseItem, match func(string) bool, rank func(string) int) *releaseItem {
	var best *releaseItem
	bestRank := 1 << 30
	for i := range items {
		name := items[i].Name
		if items[i].BrowserDownloadURL == "" || !match(name) {
			continue
		}
		score := 0
		if rank != nil {
			score = rank(name)
		}
		if best == nil || score < bestRank {
			best = &items[i]
			bestRank = score
		}
	}
	return best
}

func archAliases(arch string) []string {
	switch strings.ToLower(arch) {
	case "amd64", "x86_64", "x64":
		return []string{"amd64", "x86_64", "x64"}
	case "arm64", "aarch64":
		return []string{"arm64", "aarch64"}
	case "386", "x86", "i386":
		return []string{"386", "i386", "i686", "x86"}
	default:
		return []string{strings.ToLower(arch)}
	}
}

func containsAny(text string, values []string) bool {
	for _, value := range values {
		if value != "" && strings.Contains(text, value) {
			return true
		}
	}
	return false
}

func containsOtherArch(text string, aliases []string) bool {
	if containsAny(text, aliases) {
		return false
	}
	return containsAny(text, []string{"amd64", "x86_64", "arm64", "aarch64", "x64"})
}

// Install downloads the newest Windows setup, starts the hidden helper and
// returns ok. The caller quits the launcher only when this answers ok; the
// helper waits for that exit and starts the old copy again if the setup fails.
func (s *Service) Install(onStatus func(map[string]any)) Result {
	s.mu.Lock()
	if s.busy {
		s.mu.Unlock()
		return Result{OK: false, Error: errBusy.Error()}
	}
	s.busy = true
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		s.busy = false
		s.mu.Unlock()
	}()

	if s.platform() != "windows" {
		return Result{OK: false, Error: "Updates install automatically on Windows. Use the download page to get the new build."}
	}
	found := s.Check()
	if !found.OK {
		return Result{OK: false, Error: found.Error}
	}
	if !found.Newer {
		return Result{OK: false, Error: "This is already the newest build."}
	}
	if found.Latest == nil || found.Latest.Setup == nil {
		return Result{OK: false, Error: "That release has no installer to download."}
	}
	if onStatus != nil {
		onStatus(map[string]any{
			"phase":    "download",
			"name":     found.Latest.Setup.Name,
			"received": int64(0),
			"total":    found.Latest.Setup.Size,
		})
	}
	setupPath, err := s.download(found.Latest.Setup, onStatus)
	if err != nil {
		return Result{OK: false, Error: err.Error()}
	}
	folder := s.setupFolder()
	helper := filepath.Join(folder, "install-update.ps1")
	if err := os.WriteFile(helper, []byte(helperScript), 0o600); err != nil {
		return Result{OK: false, Error: "The update helper could not be written: " + err.Error()}
	}
	target := s.launchTarget()
	if onStatus != nil {
		onStatus(map[string]any{"phase": "install", "name": found.Latest.Setup.Name})
	}
	logFile := filepath.Join(folder, "update.log")
	_ = os.Remove(logFile)
	hidden := filepath.Join(folder, "install-hidden.vbs")
	if err := os.WriteFile(hidden, []byte(buildHiddenLauncher(helper, setupPath, target, os.Getpid())), 0o600); err != nil {
		return Result{OK: false, Error: "The update launcher could not be written: " + err.Error()}
	}
	if err := spawnHelper(hidden); err != nil {
		return Result{OK: false, Error: "The update helper did not start, so NetStar Launcher stays open. " + err.Error()}
	}
	if !helperIsUp(logFile) {
		return Result{OK: false, Error: "The update helper did not stay up, so NetStar Launcher stays open."}
	}
	return Result{OK: true, Setup: setupPath, Install: found.Latest.Number}
}

func (s *Service) setupFolder() string {
	root := s.TempRoot
	if root == "" {
		root = os.TempDir()
	}
	return filepath.Join(root, updateFolder)
}

// download saves the installer under the temp update folder and checks it:
// the size must match, the file must start with MZ and, when GitHub gives a
// digest, its SHA-256 must match.
func (s *Service) download(asset *Asset, onStatus func(map[string]any)) (string, error) {
	if asset == nil || asset.URL == "" {
		return "", errors.New("That release has no installer to download.")
	}
	if asset.Size > MaxArtifactSize {
		return "", errors.New("The installer is larger than the update limit.")
	}
	name := filepath.Base(strings.TrimSpace(asset.Name))
	if name == "" || name == "." || name == string(filepath.Separator) {
		return "", errors.New("The installer has no file name.")
	}
	folder := s.setupFolder()
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return "", err
	}
	file := filepath.Join(folder, name)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, asset.URL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "NetStar-Launcher")
	resp, err := s.httpClient().Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("GitHub answered %d for the installer.", resp.StatusCode)
	}
	total := resp.ContentLength
	if total <= 0 {
		total = asset.Size
	}
	if total > MaxArtifactSize {
		return "", errors.New("The installer is larger than the update limit.")
	}
	out, err := os.OpenFile(file, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return "", err
	}
	success := false
	defer func() {
		_ = out.Close()
		if !success {
			_ = os.Remove(file)
		}
	}()
	hash := sha256.New()
	buffer := make([]byte, 32*1024)
	var received int64
	told := time.Time{}
	for {
		n, readErr := resp.Body.Read(buffer)
		if n > 0 {
			received += int64(n)
			if received > MaxArtifactSize {
				return "", errors.New("The installer is larger than the update limit.")
			}
			if _, err := out.Write(buffer[:n]); err != nil {
				return "", err
			}
			hash.Write(buffer[:n])
			if onStatus != nil && time.Since(told) > 250*time.Millisecond {
				told = time.Now()
				onStatus(map[string]any{
					"phase":    "download",
					"name":     name,
					"received": received,
					"total":    total,
				})
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			if errors.Is(readErr, io.ErrUnexpectedEOF) {
				return "", errors.New("The installer download stopped before the end.")
			}
			return "", readErr
		}
	}
	if err := out.Close(); err != nil {
		return "", err
	}
	if total > 0 && received != total {
		return "", errors.New("The installer download stopped before the end.")
	}
	ok, err := looksLikeProgram(file)
	if err != nil {
		return "", err
	}
	if !ok {
		return "", errors.New("GitHub answered with a web page instead of the installer.")
	}
	if err := verifyDigest(asset.Digest, hash.Sum(nil)); err != nil {
		return "", err
	}
	success = true
	return file, nil
}

func verifyDigest(digest string, sum []byte) error {
	digest = strings.TrimSpace(digest)
	if digest == "" {
		return nil
	}
	lower := strings.ToLower(digest)
	if !strings.HasPrefix(lower, "sha256:") {
		return errors.New("The installer digest uses an unsupported hash.")
	}
	want := strings.TrimPrefix(lower, "sha256:")
	if len(want) != sha256.Size*2 {
		return errors.New("The installer digest is not valid.")
	}
	if _, err := hex.DecodeString(want); err != nil {
		return errors.New("The installer digest is not valid.")
	}
	got := hex.EncodeToString(sum)
	if got != want {
		return errors.New("The installer does not match its GitHub checksum.")
	}
	return nil
}

func looksLikeProgram(file string) (bool, error) {
	f, err := os.Open(file)
	if err != nil {
		return false, err
	}
	defer f.Close()
	var head [2]byte
	n, err := io.ReadFull(f, head[:])
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return false, err
	}
	return n == 2 && head[0] == 0x4d && head[1] == 0x5a, nil
}

type launchTarget struct {
	Exe         string
	Dir         string
	PreviousExe string
	PreviousDir string
}

// launchTarget is where the setup puts the launcher. An installed copy sits
// beside unins000.exe; a development checkout leaves the setup's default
// folder as the new home. previous is the running copy, started again if the
// setup does not go through.
func (s *Service) launchTarget() launchTarget {
	exe, _ := os.Executable()
	programFiles := os.Getenv("ProgramFiles")
	if programFiles == "" {
		programFiles = `C:\Program Files`
	}
	return launchTargetFor(exe, programFiles)
}

func launchTargetFor(exe, programFiles string) launchTarget {
	here := filepath.Dir(exe)
	if exe != "" && fileExists(filepath.Join(here, "unins000.exe")) {
		return launchTarget{
			Exe:         filepath.Join(here, "netstar-launcher.exe"),
			Dir:         here,
			PreviousExe: exe,
			PreviousDir: here,
		}
	}
	dir := filepath.Join(programFiles, "NetStar Launcher")
	return launchTarget{
		Exe:         filepath.Join(dir, "netstar-launcher.exe"),
		Dir:         dir,
		PreviousExe: exe,
		PreviousDir: here,
	}
}

func fileExists(path string) bool {
	if path == "" {
		return false
	}
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func helperIsUp(logFile string) bool {
	for i := 0; i < 40; i++ {
		data, err := os.ReadFile(logFile)
		if err == nil && strings.Contains(string(data), "helper started") {
			return true
		}
		time.Sleep(200 * time.Millisecond)
	}
	return false
}

func buildHiddenLauncher(helper, setup string, target launchTarget, pid int) string {
	command := []string{
		"powershell.exe",
		"-NoProfile",
		"-NonInteractive",
		"-ExecutionPolicy",
		"Bypass",
		"-WindowStyle",
		"Hidden",
		"-File", helper,
		"-LauncherPid", strconv.Itoa(pid),
		"-Setup", setup,
		"-Launch", target.Exe,
		"-Folder", target.Dir,
		"-Previous", target.PreviousExe,
		"-PreviousFolder", target.PreviousDir,
	}
	quoted := make([]string, 0, len(command))
	for _, part := range command {
		quoted = append(quoted, `"`+part+`"`)
	}
	line := strings.ReplaceAll(strings.Join(quoted, " "), `"`, `""`)
	return "Dim sh\r\nSet sh = CreateObject(\"WScript.Shell\")\r\nsh.Run \"" + line + "\", 0, False\r\n"
}
