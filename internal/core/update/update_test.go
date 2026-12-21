package update

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/theskysanctum/netstar-launcher/internal/core/buildinfo"
)

func releaseJSON(assets string) string {
	return `[{"tag_name":"build-57","name":"Build 57","html_url":"https://github.com/theskysanctum/netstar-launcher/releases/tag/build-57","published_at":"2026-12-19T00:00:00Z","assets":[` + assets + `]},{"tag_name":"build-56","name":"Build 56","html_url":"https://example.invalid/build-56","assets":[]}]`
}

func assetJSON(name, url string, size int64) string {
	return fmt.Sprintf(`{"name":%q,"browser_download_url":%q,"size":%d,"digest":""}`, name, url, size)
}

func testService(t *testing.T, serverURL, platform, arch string, current int) *Service {
	t.Helper()
	s := &Service{
		Current:     buildinfo.Info{Build: fmt.Sprintf("build-%d", current), Number: current},
		Platform:    platform,
		Arch:        arch,
		ReleasesURL: serverURL,
		TempRoot:    t.TempDir(),
	}
	s.Client = &http.Client{}
	return s
}

func TestCheckPicksSetupForWindows(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("User-Agent"); got != "NetStar-Launcher" {
			t.Errorf("User-Agent = %q", got)
		}
		fmt.Fprint(w, releaseJSON(strings.Join([]string{
			assetJSON("netstar-launcher_0.1.0_amd64.deb", "https://example.invalid/a.deb", 10),
			assetJSON("netstar-launcher.dmg", "https://example.invalid/a.dmg", 10),
			assetJSON("NetStar-Launcher-Setup-0.1.0.exe", "https://example.invalid/electron-setup.exe", 10),
			assetJSON("NetStar-Launcher-Wails-Setup-0.1.0.exe", "https://example.invalid/setup.exe", 1234),
		}, ",")))
	}))
	defer server.Close()
	s := testService(t, server.URL, "windows", "amd64", 50)
	res := s.Check()
	if !res.OK || res.Error != "" || !res.Newer {
		t.Fatalf("Check() = %+v", res)
	}
	if res.Latest == nil || res.Latest.Number != 57 || res.Latest.Tag != "build-57" {
		t.Fatalf("Latest = %+v", res.Latest)
	}
	if res.Latest.Setup == nil || res.Latest.Setup.Name != "NetStar-Launcher-Wails-Setup-0.1.0.exe" || res.Latest.Setup.Size != 1234 {
		t.Fatalf("Setup = %+v", res.Latest.Setup)
	}
	m := res.Map()
	if m["ok"] != true || m["newer"] != true {
		t.Fatalf("Map() = %+v", m)
	}
	latest := m["latest"].(map[string]any)
	setup := latest["setup"].(map[string]any)
	if setup["url"] != "https://example.invalid/setup.exe" {
		t.Fatalf("setup map = %+v", setup)
	}
}

func TestCheckIgnoresElectronSetup(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, releaseJSON(assetJSON("NetStar-Launcher-Setup-0.1.0.exe", "https://example.invalid/electron.exe", 10)))
	}))
	defer server.Close()
	res := testService(t, server.URL, "windows", "amd64", 1).Check()
	if !res.OK || res.Latest == nil || res.Latest.Setup != nil || res.Latest.Asset != nil {
		t.Fatalf("Check() should not pick the Electron setup: %+v", res)
	}
	latest := res.Map()["latest"].(map[string]any)
	if latest["setup"] != nil {
		t.Fatalf("Map() latest setup = %v, want nil", latest["setup"])
	}
}

func TestCheckPicksPackageForLinuxAndMac(t *testing.T) {
	assets := strings.Join([]string{
		assetJSON("NetStar-Launcher-Setup-0.1.0.exe", "https://example.invalid/setup.exe", 10),
		assetJSON("netstar-launcher-0.1.0.aarch64.rpm", "https://example.invalid/arm.rpm", 10),
		assetJSON("netstar-launcher_0.1.0_amd64.deb", "https://example.invalid/amd64.deb", 10),
		assetJSON("netstar-launcher_0.1.0_arm64.deb", "https://example.invalid/arm.deb", 10),
		assetJSON("netstar-launcher-0.1.0.x86_64.rpm", "https://example.invalid/x86.rpm", 10),
		assetJSON("netstar-launcher.app.zip", "https://example.invalid/app.zip", 10),
		assetJSON("netstar-launcher.dmg", "https://example.invalid/app.dmg", 10),
	}, ",")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, releaseJSON(assets))
	}))
	defer server.Close()

	linux := testService(t, server.URL, "linux", "amd64", 57)
	res := linux.Check()
	if !res.OK || res.Newer || res.Latest == nil || res.Latest.Setup != nil {
		t.Fatalf("linux Check() = %+v", res)
	}
	if res.Latest.Asset == nil || res.Latest.Asset.Name != "netstar-launcher_0.1.0_amd64.deb" {
		t.Fatalf("linux asset = %+v", res.Latest.Asset)
	}
	if _, hasSetup := res.Map()["latest"].(map[string]any)["setup"]; !hasSetup {
		t.Fatalf("linux map should carry setup: null")
	}

	linuxArm := testService(t, server.URL, "linux", "arm64", 1)
	if got := linuxArm.Check().Latest.Asset; got == nil || got.Name != "netstar-launcher_0.1.0_arm64.deb" {
		t.Fatalf("linux arm64 asset = %+v", got)
	}

	mac := testService(t, server.URL, "darwin", "arm64", 1)
	macRes := mac.Check()
	if !macRes.OK || !macRes.Newer || macRes.Latest.Setup != nil {
		t.Fatalf("mac Check() = %+v", macRes)
	}
	if macRes.Latest.Asset == nil || macRes.Latest.Asset.Name != "netstar-launcher.dmg" {
		t.Fatalf("mac asset = %+v", macRes.Latest.Asset)
	}
}

func TestCheckErrors(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/500":
			http.Error(w, "no", http.StatusInternalServerError)
		case "/bad":
			fmt.Fprint(w, "{")
		default:
			fmt.Fprint(w, `[{"tag_name":"android-1.0","assets":[]}]`)
		}
	}))
	defer server.Close()

	if res := testService(t, server.URL+"/500", "windows", "amd64", 1).Check(); res.OK || res.Error != "GitHub answered 500." {
		t.Fatalf("500: %+v", res)
	}
	if res := testService(t, server.URL+"/bad", "windows", "amd64", 1).Check(); res.OK || res.Error == "" {
		t.Fatalf("bad JSON: %+v", res)
	}
	if res := testService(t, server.URL+"/none", "windows", "amd64", 1).Check(); res.OK || res.Error != "No NetStar Launcher build release was found." {
		t.Fatalf("no release: %+v", res)
	}
}

func TestDownloadVerifiesInstaller(t *testing.T) {
	payload := []byte("MZfake installer bytes")
	sum := sha256.Sum256(payload)
	digest := "sha256:" + hex.EncodeToString(sum[:])
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/web.exe":
			fmt.Fprint(w, "<html>not an installer</html>")
		case "/short.exe":
			w.Header().Set("Content-Length", "100")
			w.Write([]byte("MZx"))
		default:
			w.Write(payload)
		}
	}))
	defer server.Close()
	s := testService(t, server.URL, "windows", "amd64", 1)
	s.Client = &http.Client{}

	file, err := s.download(&Asset{Name: "Setup.exe", URL: server.URL + "/setup.exe", Size: int64(len(payload)), Digest: digest}, nil)
	if err != nil {
		t.Fatalf("download() error: %v", err)
	}
	got, err := os.ReadFile(file)
	if err != nil || string(got) != string(payload) {
		t.Fatalf("downloaded file = %q, %v", got, err)
	}

	_, err = s.download(&Asset{Name: "Setup.exe", URL: server.URL + "/setup.exe", Size: int64(len(payload)), Digest: "sha256:" + strings.Repeat("0", 64)}, nil)
	if err == nil || !strings.Contains(err.Error(), "does not match") {
		t.Fatalf("bad digest error = %v", err)
	}
	listing, _ := os.ReadDir(s.setupFolder())
	if len(listing) != 0 {
		t.Fatalf("a failed download left files: %v", listing)
	}

	_, err = s.download(&Asset{Name: "web.exe", URL: server.URL + "/web.exe", Size: 10}, nil)
	if err == nil || !strings.Contains(err.Error(), "web page") {
		t.Fatalf("web page error = %v", err)
	}
	_, err = s.download(&Asset{Name: "short.exe", URL: server.URL + "/short.exe", Size: 100}, nil)
	if err == nil || !strings.Contains(err.Error(), "stopped before the end") {
		t.Fatalf("short download error = %v", err)
	}
	_, err = s.download(&Asset{Name: "big.exe", URL: server.URL + "/setup.exe", Size: MaxArtifactSize + 1}, nil)
	if err == nil || !strings.Contains(err.Error(), "larger than") {
		t.Fatalf("oversize error = %v", err)
	}
}

func TestVerifyDigest(t *testing.T) {
	sum := sha256.Sum256([]byte("data"))
	hexSum := hex.EncodeToString(sum[:])
	if err := verifyDigest("", sum[:]); err != nil {
		t.Fatalf("empty digest: %v", err)
	}
	if err := verifyDigest("sha256:"+hexSum, sum[:]); err != nil {
		t.Fatalf("good digest: %v", err)
	}
	for _, bad := range []string{"md5:abc", "sha256:123", "sha256:" + strings.Repeat("z", 64), "sha256:" + strings.Repeat("0", 64)} {
		if err := verifyDigest(bad, sum[:]); err == nil {
			t.Fatalf("verifyDigest(%q) passed", bad)
		}
	}
}

func TestInstallUnsupportedPlatform(t *testing.T) {
	s := testService(t, "http://127.0.0.1:1", "linux", "amd64", 1)
	res := s.Install(nil)
	if res.OK || !strings.Contains(res.Error, "download page") {
		t.Fatalf("linux Install() = %+v", res)
	}
}

func TestInstallWindowsStartsHelper(t *testing.T) {
	payload := []byte("MZsetup")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/setup.exe" {
			w.Write(payload)
			return
		}
		fmt.Fprint(w, releaseJSON(assetJSON("NetStar-Launcher-Wails-Setup-0.1.0.exe", "http://"+r.Host+"/setup.exe", int64(len(payload)))))
	}))
	defer server.Close()

	oldSpawn := spawnHelper
	t.Cleanup(func() { spawnHelper = oldSpawn })
	var gotVBS string
	spawnHelper = func(vbs string) error {
		gotVBS = vbs
		data, err := os.ReadFile(vbs)
		if err != nil {
			return err
		}
		// The helper writes this line as soon as it runs; the launcher waits for it.
		logFile := filepath.Join(filepath.Dir(vbs), "update.log")
		if !strings.Contains(string(data), "WScript.Shell") {
			return fmt.Errorf("hidden launcher has no WScript.Shell: %s", data)
		}
		return os.WriteFile(logFile, []byte("12:00:00 helper started\n"), 0o600)
	}

	s := testService(t, server.URL, "windows", "amd64", 10)
	var phases []string
	res := s.Install(func(message map[string]any) {
		if phase, ok := message["phase"].(string); ok {
			phases = append(phases, phase)
		}
	})
	if !res.OK || res.Error != "" || res.Install != 57 {
		t.Fatalf("Install() = %+v", res)
	}
	if res.Setup == "" {
		t.Fatalf("Install() returned no setup path")
	}
	if _, err := os.Stat(res.Setup); err != nil {
		t.Fatalf("setup file missing: %v", err)
	}
	if !strings.Contains(gotVBS, "install-hidden.vbs") {
		t.Fatalf("hidden launcher path = %q", gotVBS)
	}
	if len(phases) < 2 || phases[0] != "download" || phases[len(phases)-1] != "install" {
		t.Fatalf("status phases = %v", phases)
	}
	data, err := os.ReadFile(filepath.Join(s.setupFolder(), "install-update.ps1"))
	if err != nil {
		t.Fatalf("helper script missing: %v", err)
	}
	for _, want := range []string{"helper started", "/SILENT", "/SUPPRESSMSGBOXES", "StartCopy $Previous $PreviousFolder", "netstar-launcher.exe"} {
		if !strings.Contains(string(data), want) {
			t.Fatalf("helper script lacks %q", want)
		}
	}
}

func TestInstallBusy(t *testing.T) {
	s := testService(t, "http://127.0.0.1:1", "windows", "amd64", 1)
	s.busy = true
	res := s.Install(nil)
	if res.OK || !strings.Contains(res.Error, "already being installed") {
		t.Fatalf("busy Install() = %+v", res)
	}
}

func TestLaunchTarget(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "netstar-launcher.exe")
	programFiles := filepath.Join(dir, "Program Files")
	dev := launchTargetFor(exe, programFiles)
	if dev.Exe != filepath.Join(programFiles, "NetStar Launcher", "netstar-launcher.exe") {
		t.Fatalf("dev Exe = %q", dev.Exe)
	}
	if dev.PreviousExe != exe || dev.PreviousDir != dir {
		t.Fatalf("dev previous = %+v", dev)
	}
	if err := os.WriteFile(filepath.Join(dir, "unins000.exe"), []byte("MZ"), 0o600); err != nil {
		t.Fatal(err)
	}
	installed := launchTargetFor(exe, programFiles)
	if installed.Exe != exe || installed.Dir != dir {
		t.Fatalf("installed target = %+v", installed)
	}
}

func TestBuildHiddenLauncher(t *testing.T) {
	target := launchTarget{Exe: `C:\Program Files\NetStar Launcher\netstar-launcher.exe`, Dir: `C:\Program Files\NetStar Launcher`, PreviousExe: `C:\Apps\netstar-launcher.exe`, PreviousDir: `C:\Apps`}
	vbs := buildHiddenLauncher(`C:\Temp\netstar-update\install-update.ps1`, `C:\Temp\netstar-update\Setup.exe`, target, 4321)
	for _, want := range []string{"Dim sh", `CreateObject("WScript.Shell")`, `, 0, False`, `-LauncherPid`, `4321`, `-Setup`, `-PreviousFolder`} {
		if !strings.Contains(vbs, want) {
			t.Fatalf("VBS lacks %q: %s", want, vbs)
		}
	}
	if !strings.Contains(vbs, `sh.Run """powershell.exe""`) {
		t.Fatalf("VBS does not quote the command line for WScript: %s", vbs)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestDownloadShortBody(t *testing.T) {
	s := testService(t, "http://127.0.0.1:1", "windows", "amd64", 1)
	s.Client = &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		return &http.Response{
			StatusCode:    http.StatusOK,
			ContentLength: 50,
			Body:          io.NopCloser(strings.NewReader("MZshort")),
			Header:        make(http.Header),
		}, nil
	})}
	_, err := s.download(&Asset{Name: "Setup.exe", URL: "http://example.invalid/setup.exe", Size: 50}, nil)
	if err == nil || !strings.Contains(err.Error(), "stopped before the end") {
		t.Fatalf("error = %v", err)
	}
}
