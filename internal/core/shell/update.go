package shell

import (
	"net/url"
	"strings"
	"time"
)

// CheckUpdate asks GitHub for the newest build release for this platform.
func (s *Shell) CheckUpdate() map[string]any {
	if s.update == nil {
		return map[string]any{"ok": false, "error": "The update check is not available."}
	}
	return s.update.Check().Map()
}

// InstallUpdate downloads and starts the Windows setup through the hidden
// helper. The launcher quits only after the helper is up; the helper brings
// it back when the setup is done or the old copy if the setup fails.
func (s *Shell) InstallUpdate() map[string]any {
	if s.update == nil {
		return map[string]any{"ok": false, "error": "Updates are not available."}
	}
	result := s.update.Install(func(message map[string]any) {
		s.emit("shell:update-status", message)
	})
	if result.OK && s.QuitApp != nil {
		go func() {
			time.Sleep(600 * time.Millisecond)
			s.Quit()
		}()
	}
	return result.Map()
}

// OpenExternal opens a web address in the default browser. Only http and
// https addresses are accepted, so the page cannot start a local program.
func (s *Shell) OpenExternal(address string) map[string]any {
	address = strings.TrimSpace(address)
	parsed, err := url.Parse(address)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return map[string]any{"ok": false, "error": "Only web addresses can be opened."}
	}
	open := s.d.OpenURL
	if open == nil {
		open = s.d.LaunchURL
	}
	if open == nil {
		return map[string]any{"ok": false, "error": "Opening a web page is not available."}
	}
	if err := open(parsed.String()); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{"ok": true}
}
