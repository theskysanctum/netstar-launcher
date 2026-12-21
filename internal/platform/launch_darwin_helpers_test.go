package platform

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestIsAppBundlePath(t *testing.T) {
	cases := map[string]bool{
		"/Applications/Game.app":                    true,
		"/Applications/Game.app/":                   true,
		"/Applications/My Game.APP":                 true,
		"/Applications/Game.app/Contents/MacOS/App": false,
		"/Applications/Game":                        false,
		"":                                          false,
	}
	for path, want := range cases {
		if got := isAppBundlePath(path); got != want {
			t.Fatalf("isAppBundlePath(%q) = %v, want %v", path, got, want)
		}
	}
}

func TestDarwinLaunchInvocation(t *testing.T) {
	name, args := darwinLaunchInvocation("/Applications/My Game.app/", nil)
	if name != "open" || strings.Join(args, "|") != "-na|/Applications/My Game.app" {
		t.Fatalf("bundle launch = %s %#v", name, args)
	}
	name, args = darwinLaunchInvocation("/Applications/RetroArch.app", []string{"-f", "/Roms/Game.sfc"})
	want := []string{"-na", "/Applications/RetroArch.app", "--args", "-f", "/Roms/Game.sfc"}
	if name != "open" || strings.Join(args, "|") != strings.Join(want, "|") {
		t.Fatalf("bundle launch with args = %s %#v, want open %#v", name, args, want)
	}
	name, args = darwinLaunchInvocation("/usr/local/bin/emu", []string{"-f", "rom"})
	if name != "/usr/local/bin/emu" || strings.Join(args, "|") != "-f|rom" {
		t.Fatalf("plain launch = %s %#v", name, args)
	}
}

func TestDarwinAppCandidates(t *testing.T) {
	candidates := darwinAppCandidates("Brave Browser.app", "/Users/example")
	want := []string{
		filepath.Join("/Applications", "Brave Browser.app"),
		filepath.Join("/Users/example", "Applications", "Brave Browser.app"),
	}
	if strings.Join(candidates, "|") != strings.Join(want, "|") {
		t.Fatalf("darwinAppCandidates = %#v, want %#v", candidates, want)
	}
	withoutHome := darwinAppCandidates("Brave Browser.app", "")
	if len(withoutHome) != 1 || withoutHome[0] != want[0] {
		t.Fatalf("darwinAppCandidates without home = %#v", withoutHome)
	}
}
