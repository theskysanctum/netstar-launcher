package shell

import (
	"strings"
	"testing"
)

func TestInfoCarriesBuildAndWebsite(t *testing.T) {
	s := newTestShell(t, &launchRecorder{})
	info := s.Info()
	if info.Build.Build == "" {
		t.Fatalf("Info().Build is empty")
	}
	if info.Website == "" || !strings.HasPrefix(info.Website, "https://") {
		t.Fatalf("Info().Website = %q", info.Website)
	}
	if info.Engine != "Wails v3" {
		t.Fatalf("Info().Engine = %q", info.Engine)
	}
}

func TestOpenExternalChecksAddress(t *testing.T) {
	s := newTestShell(t, &launchRecorder{})
	var opened []string
	s.d.OpenURL = func(url string) error {
		opened = append(opened, url)
		return nil
	}
	if result := s.OpenExternal("https://theskysanctum.com/netstar-launcher/"); result["ok"] != true {
		t.Fatalf("https OpenExternal() = %v", result)
	}
	if len(opened) != 1 || opened[0] != "https://theskysanctum.com/netstar-launcher/" {
		t.Fatalf("opened = %v", opened)
	}
	for _, bad := range []string{"", "file:///C:/Windows/win.ini", "javascript:alert(1)", "cmd.exe", "https://"} {
		if result := s.OpenExternal(bad); result["ok"] != false {
			t.Fatalf("OpenExternal(%q) = %v", bad, result)
		}
	}
	if len(opened) != 1 {
		t.Fatalf("bad addresses were opened: %v", opened)
	}
}

func TestCheckUpdateReturnsAnswerShape(t *testing.T) {
	s := newTestShell(t, &launchRecorder{})
	// A server that is not there answers with ok false, not a panic.
	s.update.ReleasesURL = "http://127.0.0.1:1/releases"
	result := s.CheckUpdate()
	if _, ok := result["ok"]; !ok {
		t.Fatalf("CheckUpdate() = %v", result)
	}
}
