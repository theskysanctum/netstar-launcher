//go:build smoke

package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/theskysanctum/netstar-launcher/internal/core/shell"
	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

// smokeHarnessJS is added to the status, menu and keyboard pages by the smoke
// asset handler. The smoke runner sends Wails events with an action name; the
// page harness calls the real page bridge (window.netstar or window.keyboard)
// and records the result with SmokeRecord. Wails events are used instead of
// ExecJS because ExecJS can block the UI thread when it is called from the
// smoke goroutine.
const smokeHarnessJS = `'use strict'
;(() => {
  const path = location.pathname
  const role = path.startsWith('/src/status/')
    ? 'status'
    : path.startsWith('/src/menu/')
      ? 'menu'
      : path.startsWith('/src/keyboard/')
        ? 'keyboard'
        : ''
  if (!role || !window.NetStarWails) return
  const wails = window.NetStarWails
  const record = (key, value) => {
    wails.call('SmokeRecord', key, String(value)).catch(() => {})
  }
  const mode = () =>
    document.body && document.body.classList.contains('pin') ? 'pin' : 'text'
  const handlers = {
    status: {
      state: () =>
        window.netstar.notificationsState().then((state) => {
          const items = (state && state.items) || []
          record('statusBridge', 'ready')
          record('statusItems', items.length)
          record(
            'statusSeen',
            items.length > 0 && items.every((item) => item && item.seen) ? '1' : '0',
          )
        }),
      poll: () =>
        window.netstar
          .notificationsState()
          .then((state) => record('statusPoll', ((state && state.items) || []).length)),
      close: () => window.netstar.closeStatus(),
    },
    menu: {
      state: () =>
        window.netstar.menuState().then((state) => {
          record('menuBridge', 'ready')
          record('menuItems', ((state && state.items) || []).length)
          record('menuOpen', state && state.open ? 'true' : 'false')
        }),
      resize: () =>
        Promise.resolve(window.netstar.menuResize(520))
          .then(() => record('menuResize', 'ok'))
          .catch(() => record('menuResize', 'error')),
      close: () =>
        Promise.resolve(window.netstar.menuClose())
          .then(() => record('menuClose', 'ok'))
          .catch(() => record('menuClose', 'error')),
    },
    keyboard: {
      state: () => {
        record('keyboardBridge', window.keyboard ? 'ready' : 'missing')
        record('keyboardMode', mode())
      },
      mode: () => record('keyboardMode', mode()),
      type: () =>
        Promise.resolve(window.keyboard.type(''))
          .then((result) => record('keyboardType', result && result.ok === true ? 'ok' : 'error'))
          .catch(() => record('keyboardType', 'error')),
      close: () =>
        Promise.resolve(window.keyboard.close())
          .then(() => record('keyboardClose', 'ok'))
          .catch(() => record('keyboardClose', 'error')),
    },
  }
  wails
    .loadRuntime()
    .then((runtime) => {
      runtime.Events.On('smoke:exec', (event) => {
        const action = event && event.data && event.data.action
        const handler = handlers[role][action]
        if (!handler) return
        try {
          Promise.resolve(handler()).catch(() => record(role + 'Error', action))
        } catch (error) {
          record(role + 'Error', action)
        }
      })
      wails.call('SmokeRecord', 'page:' + role, 'loaded').catch(() => {})
    })
    .catch(() => {})
})()
`

func init() {
	smokePageScript = smokeHarnessJS
}

// startSmoke runs the UI smoke checks when NETSTAR_SMOKE=1 is set. The smoke
// build is a separate binary: production builds do not include this file or
// the Smoke* Shell methods.
func startSmoke(service *shell.Shell, r *runner) {
	if os.Getenv("NETSTAR_SMOKE") == "" {
		return
	}
	go runSmoke(service, r)
}

func smokeWait(condition func() bool, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if condition() {
			return true
		}
		time.Sleep(200 * time.Millisecond)
	}
	return condition()
}

func (r *runner) smokeHasMenu() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.menuWin != nil
}

func (r *runner) smokeHasStatus() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.statusWin != nil
}

func (r *runner) smokeHasKeyboard() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.keyboardWin != nil
}

// smokeEmit sends one page action event to an overlay window.
func (r *runner) smokeEmit(target, action string) bool {
	r.mu.Lock()
	var win overlayWindow
	switch target {
	case "status":
		win = r.statusWin
	case "menu":
		win = r.menuWin
	case "keyboard":
		win = r.keyboardWin
	}
	r.mu.Unlock()
	if win == nil {
		return false
	}
	win.Emit("smoke:exec", map[string]any{"action": action})
	return true
}

func (r *runner) smokePageReady(service *shell.Shell, target string, timeout time.Duration) bool {
	return smokeWait(func() bool {
		return service.SmokeRecords()["page:"+target] == "loaded"
	}, timeout)
}

func runSmoke(service *shell.Shell, r *runner) {
	out := os.Getenv("NETSTAR_SMOKE_OUT")
	lines := make([]string, 0, 24)
	passed := true
	record := func(format string, args ...any) {
		line := fmt.Sprintf(format, args...)
		lines = append(lines, line)
		log.Printf("smoke: %s", line)
	}
	fail := func(format string, args ...any) {
		passed = false
		record("FAIL "+format, args...)
	}
	finish := func() {
		status := "PASS"
		if !passed {
			status = "FAIL"
		}
		text := status + "\n" + strings.Join(lines, "\n") + "\n"
		if out != "" {
			_ = os.WriteFile(out, []byte(text), 0o644)
		}
		log.Printf("smoke: %s", status)
		time.Sleep(400 * time.Millisecond)
		service.Quit()
	}

	profileDir := filepath.Dir(service.Info().Profile)
	record("profile=%s", profileDir)
	time.Sleep(4 * time.Second)

	// 1. The published site-logo bundle downloads into a fresh profile.
	iconsDir := filepath.Join(profileDir, "site-icons")
	iconCount := func() int {
		entries, err := os.ReadDir(iconsDir)
		if err != nil {
			return 0
		}
		count := 0
		for _, entry := range entries {
			if !entry.IsDir() && entry.Name() != ".ready" {
				count++
			}
		}
		return count
	}
	marker := filepath.Join(iconsDir, ".ready")
	iconsReady := smokeWait(func() bool {
		if _, err := os.Stat(marker); err != nil {
			return false
		}
		return iconCount() > 0
	}, 120*time.Second)
	count := iconCount()
	if iconsReady && count >= 500 {
		record("siteIcons=%d", count)
	} else {
		fail("site-icons bundle not downloaded (ready=%v files=%d)", iconsReady, count)
	}

	// 2. Notification history panel in a quick controls window.
	created := service.SmokeNotify("Smoke test", "Notification history path")
	noticeID, _ := created["id"].(int)
	record("notify id=%v", created["id"])
	if noticeID == 0 {
		if f, ok := created["id"].(float64); ok {
			noticeID = int(f)
		}
	}
	service.OpenStatus("notifications")
	if !smokeWait(func() bool { return r.smokeHasStatus() }, 8*time.Second) {
		fail("notifications window was not created")
	} else if !r.smokePageReady(service, "status", 10*time.Second) {
		fail("notification history page did not load (page=%s)", service.SmokeRecords()["page:status"])
		service.CloseStatus()
	} else {
		record("status page loaded")
		r.smokeEmit("status", "state")
		seen := smokeWait(func() bool {
			records := service.SmokeRecords()
			state := service.NotificationsState()
			items, _ := state["items"].([]map[string]any)
			itemSeen := false
			for _, item := range items {
				if idValue, ok := item["id"].(int); ok && idValue == noticeID {
					itemSeen, _ = item["seen"].(bool)
				}
			}
			return records["statusBridge"] == "ready" && records["statusItems"] == "1" && records["statusSeen"] == "1" && itemSeen
		}, 6*time.Second)
		records := service.SmokeRecords()
		if seen {
			record("status panel: bridge=%s items=%s seen=1", records["statusBridge"], records["statusItems"])
		} else {
			fail("notification history page path did not run (bridge=%s items=%s seen=%v)", records["statusBridge"], records["statusItems"], records["statusSeen"])
		}
		// Reload state via the page itself, then close the panel from its bridge.
		r.smokeEmit("status", "poll")
		if !smokeWait(func() bool { return service.SmokeRecords()["statusPoll"] == "1" }, 4*time.Second) {
			fail("notification history page poll did not return (poll=%s)", service.SmokeRecords()["statusPoll"])
		} else {
			record("status poll from page bridge ok")
		}
		r.smokeEmit("status", "close")
		if !smokeWait(func() bool { return !r.smokeHasStatus() }, 5*time.Second) {
			fail("status window did not close from its bridge")
		} else {
			record("status closed from page bridge")
		}
		if dismiss := service.NotificationsDismiss(noticeID); dismiss == nil {
			fail("NotificationsDismiss returned nil")
		}
		if state := service.NotificationsState(); len(state["items"].([]map[string]any)) != 0 {
			fail("notification history still has items after dismiss")
		}
	}

	// 3. Guide pause card window and page bridge.
	record("menu: opening")
	service.ToggleMenu()
	if !smokeWait(func() bool { return r.smokeHasMenu() }, 8*time.Second) {
		fail("guide card window was not created")
	} else if !r.smokePageReady(service, "menu", 10*time.Second) {
		fail("guide card page did not load (page=%s)", service.SmokeRecords()["page:menu"])
		service.CloseMenu()
	} else {
		record("menu page loaded")
		r.smokeEmit("menu", "state")
		menuOK := smokeWait(func() bool {
			records := service.SmokeRecords()
			return records["menuBridge"] == "ready" && records["menuItems"] == "13" && records["menuOpen"] == "true"
		}, 6*time.Second)
		records := service.SmokeRecords()
		if menuOK {
			record("menu panel: bridge=%s items=%s", records["menuBridge"], records["menuItems"])
		} else {
			fail("guide card page path did not run (bridge=%s items=%s open=%s)", records["menuBridge"], records["menuItems"], records["menuOpen"])
		}
		if menuOK {
			r.smokeEmit("menu", "resize")
			resized := smokeWait(func() bool { return service.SmokeRecords()["menuResize"] == "ok" }, 4*time.Second)
			time.Sleep(500 * time.Millisecond)
			r.mu.Lock()
			menuWin := r.menuWin
			menuHeight := r.menuHeight
			r.mu.Unlock()
			menuBounds := application.Rect{}
			if menuWin != nil {
				menuBounds = menuWin.Bounds()
			}
			if !resized || menuHeight != 520 || menuBounds.Height == 0 {
				fail("menu resize did not run (call=%s height=%d bounds=%dx%d)", service.SmokeRecords()["menuResize"], menuHeight, menuBounds.Width, menuBounds.Height)
			} else {
				record("menu bounds=%dx%d", menuBounds.Width, menuBounds.Height)
			}
			record("menu: close sent")
			r.smokeEmit("menu", "close")
			closed := smokeWait(func() bool { return service.MenuState()["open"] == false }, 5*time.Second)
			if !closed {
				records := service.SmokeRecords()
				fail("menu window did not close from its bridge (call=%s open=%v)", records["menuClose"], service.MenuState()["open"])
			} else {
				record("menu closed from page bridge")
			}
		} else {
			service.CloseMenu()
		}
	}

	// 4. On-screen keyboard window, pad switch and typing bridge.
	record("keyboard: opening")
	beforeFocus := platform.SnapshotWindows().Foreground
	service.AskKeyboardPad("text")
	service.ShowKeyboard("text")
	record("keyboard: shown")
	afterFocus := platform.SnapshotWindows().Foreground
	r.mu.Lock()
	keyboardWin := r.keyboardWin
	r.mu.Unlock()
	keyboardHandle := ""
	if keyboardWin != nil {
		keyboardHandle = fmt.Sprintf("%d", uintptr(keyboardWin.NativeWindow()))
	}
	if keyboardHandle != "" && afterFocus == keyboardHandle {
		fail("keyboard window took the foreground")
	} else if beforeFocus != afterFocus {
		fail("keyboard overlay changed the foreground window (%q -> %q)", beforeFocus, afterFocus)
	} else {
		record("keyboard kept foreground=%s", afterFocus)
	}
	if !smokeWait(func() bool { return r.smokeHasKeyboard() }, 8*time.Second) {
		fail("keyboard window was not created")
	} else if !r.smokePageReady(service, "keyboard", 10*time.Second) {
		fail("keyboard page did not load (page=%s)", service.SmokeRecords()["page:keyboard"])
		service.CloseKeyboard()
	} else {
		record("keyboard page loaded")
		r.smokeEmit("keyboard", "state")
		if !smokeWait(func() bool {
			records := service.SmokeRecords()
			return records["keyboardBridge"] == "ready" && records["keyboardMode"] == "text"
		}, 4*time.Second) {
			fail("keyboard page bridge did not start (bridge=%s mode=%s)", service.SmokeRecords()["keyboardBridge"], service.SmokeRecords()["keyboardMode"])
		}
		service.AskKeyboardPad("pin")
		r.smokeEmit("keyboard", "mode")
		keyboardOK := smokeWait(func() bool {
			records := service.SmokeRecords()
			return records["keyboardBridge"] == "ready" && records["keyboardMode"] == "pin"
		}, 5*time.Second)
		records := service.SmokeRecords()
		if keyboardOK {
			record("keyboard panel: bridge=%s mode=%s", records["keyboardBridge"], records["keyboardMode"])
		} else {
			fail("keyboard page path did not run (bridge=%s mode=%s)", records["keyboardBridge"], records["keyboardMode"])
		}
		// Empty text exercises the page's typing bridge without sending keys to the desktop.
		r.smokeEmit("keyboard", "type")
		smokeWait(func() bool { return service.SmokeRecords()["keyboardType"] != "" }, 4*time.Second)
		if service.SmokeRecords()["keyboardType"] == "ok" {
			record("keyboard type bridge ok")
		} else {
			fail("keyboard typing bridge failed (%s)", service.SmokeRecords()["keyboardType"])
		}
		r.smokeEmit("keyboard", "close")
		if !smokeWait(func() bool {
			state := service.KeyboardState()
			return state["open"] == false
		}, 5*time.Second) {
			fail("keyboard did not close from its bridge")
		} else {
			record("keyboard closed from page bridge")
		}
	}

	finish()
}
