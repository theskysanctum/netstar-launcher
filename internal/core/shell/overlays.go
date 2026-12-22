package shell

import (
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/toasts"
	"github.com/theskysanctum/netstar-launcher/internal/pad"
	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

const (
	statusAudio         = "audio"
	statusWifi          = "wifi"
	statusBluetooth     = "bluetooth"
	statusNotifications = "notifications"
)

type menuRow struct {
	ID             string
	Section        string
	Label          string
	Icon           string
	NeedsGame      bool
	NeedsRetroarch bool
	NeedsWireless  bool
}

var menuRows = []menuRow{
	{ID: "resume", Section: "Game", Label: "Resume", Icon: "play_arrow"},
	{ID: "exit-game", Section: "Game", Label: "Exit game", Icon: "power_settings_new", NeedsGame: true},
	{ID: "save-state", Section: "Game", Label: "Save state", Icon: "save", NeedsRetroarch: true},
	{ID: "load-state", Section: "Game", Label: "Load state", Icon: "restore", NeedsRetroarch: true},
	{ID: "media-playpause", Section: "Media", Label: "Play / Pause", Icon: "pause"},
	{ID: "media-next", Section: "Media", Label: "Next track", Icon: "skip_next"},
	{ID: "media-prev", Section: "Media", Label: "Previous track", Icon: "skip_previous"},
	{ID: "pointer", Section: "System", Label: "Controller pointer", Icon: "sports_esports"},
	{ID: "controller-off", Section: "System", Label: "Turn off controller", Icon: "power_settings_new", NeedsWireless: true},
	{ID: "volume-up", Section: "System", Label: "Volume up", Icon: "volume_up"},
	{ID: "volume-down", Section: "System", Label: "Volume down", Icon: "volume_down"},
	{ID: "volume-mute", Section: "System", Label: "Mute", Icon: "volume_off"},
	{ID: "restart", Section: "System", Label: "Restart NetStar Launcher", Icon: "restart_alt"},
}

// What each guide card row sends through the platform input injector. The
// values are the Windows virtual-key codes the old helper sent; the injector
// turns them into the OS's media and volume keys.
var guideKeys = map[string]int{
	"media-playpause": 0xB3,
	"media-next":      0xB0,
	"media-prev":      0xB1,
	"volume-up":       0xAF,
	"volume-down":     0xAE,
	"volume-mute":     0xAD,
}

const (
	keyboardNavFirst  = 400 * time.Millisecond
	keyboardNavRepeat = 120 * time.Millisecond
	keyboardMoveStep  = 14
	keyboardDeadzone  = 0.2
	keyboardZoomMin   = 0.6
	keyboardZoomMax   = 2.0
	menuNavFirst      = 380 * time.Millisecond
	menuNavRepeat     = 140 * time.Millisecond
	menuDirDeadzone   = 0.55
	guideRefocusWait  = 250 * time.Millisecond
	guideExitWait     = 900 * time.Millisecond
	retroSaveKey      = 0x71
	retroLoadKey      = 0x73
	retroSaveWait     = 3 * time.Second
	retroPollWait     = 250 * time.Millisecond
)

type menuNav struct {
	Type  string `json:"type"`
	Delta int    `json:"delta,omitempty"`
}

// NotificationsState returns the notification history for the quick controls
// notifications panel.
func (s *Shell) NotificationsState() map[string]any {
	return s.toasts.State()
}

// NotificationsSeen marks the whole notification history as read.
func (s *Shell) NotificationsSeen() map[string]any {
	return s.toasts.Seen()
}

// NotificationsDismiss removes one notification from the history.
func (s *Shell) NotificationsDismiss(id int) map[string]any {
	return s.toasts.Dismiss(id)
}

// NotificationsClear empties the notification history.
func (s *Shell) NotificationsClear() map[string]any {
	return s.toasts.ClearHistory()
}

// NotificationsActivate runs a history row's action and dismisses it.
func (s *Shell) NotificationsActivate(id int) map[string]any {
	return s.toasts.Activate(id)
}

// NotificationsReply sends a reply to a phone notification that came from
// NetStar Remote.
func (s *Shell) NotificationsReply(id int, text string) map[string]any {
	title, replyTo, found := s.toasts.Find(id)
	if !found || replyTo == nil {
		return map[string]any{"ok": false, "reason": "There is nothing to reply to."}
	}
	remoteID := stringOr(replyTo["id"], "")
	if remoteID == "" {
		return map[string]any{"ok": false, "reason": "There is nothing to reply to."}
	}
	if s.phone == nil {
		return map[string]any{"ok": false, "reason": "NetStar Remote is not running."}
	}
	return s.phone.Reply(remoteID, title, strings.TrimSpace(text))
}

func normalizeStatusKind(kind string) string {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case statusAudio:
		return statusAudio
	case statusWifi:
		return statusWifi
	case statusBluetooth:
		return statusBluetooth
	case statusNotifications:
		return statusNotifications
	default:
		return statusAudio
	}
}

func (s *Shell) statusIsOpen() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.statusKind != ""
}

func (s *Shell) menuIsOpen() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.menuOpen
}

// OpenStatus opens one quick controls panel over the desktop.
func (s *Shell) OpenStatus(kind string) map[string]any {
	kind = normalizeStatusKind(kind)
	if s.keyboardIsOpen() {
		s.CloseKeyboard()
	}
	if s.menuIsOpen() {
		s.CloseMenu()
	}
	s.mu.Lock()
	s.statusKind = kind
	show := s.ShowStatusWindow
	s.mu.Unlock()
	if show != nil {
		show(kind)
	}
	s.emit("status:visible", true)
	return map[string]any{"ok": true, "open": true, "panel": kind}
}

// ToggleStatus opens a quick controls panel, or closes it when the same panel
// is already open.
func (s *Shell) ToggleStatus(kind string) map[string]any {
	kind = normalizeStatusKind(kind)
	s.mu.Lock()
	same := s.statusKind == kind
	s.mu.Unlock()
	if same {
		return s.CloseStatus()
	}
	return s.OpenStatus(kind)
}

// CloseStatus closes the quick controls panel.
func (s *Shell) CloseStatus() map[string]any {
	s.mu.Lock()
	if s.statusKind == "" {
		s.mu.Unlock()
		return map[string]any{"ok": true}
	}
	s.statusKind = ""
	hide := s.CloseStatusWindow
	s.mu.Unlock()
	s.emit("status:visible", false)
	if hide != nil {
		hide()
	}
	return map[string]any{"ok": true}
}

// StatusWindowClosed is called when the quick controls window goes away. The
// kind check keeps a replaced window's closing hook from clearing the new one.
func (s *Shell) StatusWindowClosed(kind string) {
	s.mu.Lock()
	if s.statusKind == "" || (kind != "" && s.statusKind != kind) {
		s.mu.Unlock()
		return
	}
	s.statusKind = ""
	s.mu.Unlock()
	s.emit("status:visible", false)
}

// ShowSettings closes a quick controls panel and opens the launcher Settings
// sheet at the given section.
func (s *Shell) ShowSettings(section string) map[string]any {
	if strings.TrimSpace(section) == "" {
		section = statusWifi
	}
	s.CloseStatus()
	s.mu.Lock()
	open := s.OpenSettingsWindow
	s.mu.Unlock()
	if open == nil {
		return map[string]any{"ok": false, "error": "Settings is not available."}
	}
	open(section)
	return map[string]any{"ok": true}
}

func (s *Shell) overlaySnapshot() platform.Snapshot {
	if s.snapshotWindows != nil {
		return s.snapshotWindows()
	}
	return platform.SnapshotWindows()
}

func (s *Shell) overlayFocus(handle string) bool {
	if s.focusWindow != nil {
		return s.focusWindow(handle)
	}
	return platform.FocusWindow(handle)
}

func (s *Shell) overlayClose(handle string) error {
	if s.closeWindow != nil {
		return s.closeWindow(handle)
	}
	return platform.CloseWindow(handle)
}

func (s *Shell) guideForegroundWindow() (platform.Window, bool) {
	snapshot := s.overlaySnapshot()
	if !snapshot.OK || snapshot.Foreground == "" {
		return platform.Window{}, false
	}
	self := os.Getpid()
	for _, window := range snapshot.Windows {
		if window.Handle != snapshot.Foreground {
			continue
		}
		if window.PID == self || strings.TrimSpace(window.Title) == "" {
			return platform.Window{}, false
		}
		return window, true
	}
	return platform.Window{}, false
}

func guideRetroarchTarget(game platform.Window, ok bool) (string, string) {
	if !ok {
		return "", ""
	}
	base := strings.ToLower(filepath.Base(strings.ReplaceAll(game.Exe, `\`, "/")))
	if base != "retroarch.exe" && base != "retroarch" && base != "retroarch.app" {
		return "", ""
	}
	install := filepath.Dir(game.Exe)
	words := strings.Fields(game.Title)
	core := ""
	if len(words) > 1 {
		core = words[1]
	}
	return install, core
}

// OpenMenu opens the guide-button pause card over the foreground application.
func (s *Shell) OpenMenu() map[string]any {
	if s.keyboardIsOpen() {
		s.CloseKeyboard()
	}
	if s.statusIsOpen() {
		s.CloseStatus()
	}
	game, hasGame := s.guideForegroundWindow()
	retroInstall, retroCore := guideRetroarchTarget(game, hasGame)
	s.mu.Lock()
	if s.menuOpen {
		s.mu.Unlock()
		return map[string]any{"ok": true, "open": true}
	}
	s.menuOpen = true
	s.menuHasGame = hasGame
	s.menuGame = game
	s.menuRetroInstall = retroInstall
	s.menuRetroCore = retroCore
	s.menuHeldDir = ""
	s.menuHeldSide = ""
	s.menuHeldSince = time.Time{}
	s.menuHeldLast = time.Time{}
	s.menuSideSince = time.Time{}
	s.menuSideLast = time.Time{}
	show := s.ShowMenuWindow
	s.mu.Unlock()
	if show != nil {
		show()
	}
	state := s.MenuState()
	s.emit("menu:shown", nil)
	s.emit("menu:state", state)
	return map[string]any{"ok": true, "open": true}
}

// CloseMenu closes the guide pause card and hands focus back to the game.
func (s *Shell) CloseMenu() map[string]any {
	s.mu.Lock()
	if !s.menuOpen {
		s.mu.Unlock()
		return map[string]any{"ok": true, "open": false}
	}
	game := s.menuGame
	hasGame := s.menuHasGame
	s.menuOpen = false
	s.menuHasGame = false
	s.menuGame = platform.Window{}
	s.menuRetroInstall = ""
	s.menuRetroCore = ""
	hide := s.CloseMenuWindow
	s.mu.Unlock()
	if hide != nil {
		hide()
	}
	if hasGame && game.Handle != "" {
		go s.overlayFocus(game.Handle)
	}
	return map[string]any{"ok": true, "open": false}
}

// ToggleMenu opens or closes the guide pause card.
func (s *Shell) ToggleMenu() map[string]any {
	if s.menuIsOpen() {
		return s.CloseMenu()
	}
	return s.OpenMenu()
}

// MenuClose closes the guide pause card from the page.
func (s *Shell) MenuClose() map[string]any {
	return s.CloseMenu()
}

// MenuResize fits the card window to the rows the page measured.
func (s *Shell) MenuResize(height float64) map[string]any {
	h := int(math.Round(height))
	if h <= 0 {
		return map[string]any{"ok": false}
	}
	s.mu.Lock()
	resize := s.ResizeMenuWindow
	s.mu.Unlock()
	if resize != nil {
		resize(h)
	}
	return map[string]any{"ok": true}
}

func menuFloat(value any) float64 {
	switch v := value.(type) {
	case float64:
		return v
	case float32:
		return float64(v)
	case int:
		return float64(v)
	case int64:
		return float64(v)
	default:
		return 0
	}
}

func (s *Shell) menuVolumeDetail() string {
	level := s.AudioLevel(0)
	if level == nil {
		return ""
	}
	if ok, _ := level["ok"].(bool); !ok {
		return ""
	}
	if mute, _ := level["mute"].(bool); mute {
		return "Muted"
	}
	percent := int(math.Round(menuFloat(level["level"]) * 100))
	if percent < 0 {
		percent = 0
	}
	if percent > 100 {
		percent = 100
	}
	return fmt.Sprintf("%d%%", percent)
}

// MenuState returns the guide pause card rows and their current values.
func (s *Shell) MenuState() map[string]any {
	s.mu.Lock()
	open := s.menuOpen
	game := s.menuGame
	hasGame := s.menuHasGame
	hasRetro := s.menuRetroInstall != ""
	s.mu.Unlock()

	controller := s.pad.Controller()
	pointerOn := s.Pointer().Enabled
	volume := s.menuVolumeDetail()
	gameTitle := ""
	if hasGame {
		gameTitle = game.Title
	}
	items := make([]map[string]any, 0, len(menuRows))
	for _, row := range menuRows {
		enabled := true
		switch {
		case row.NeedsGame:
			enabled = hasGame
		case row.NeedsRetroarch:
			enabled = hasRetro
		case row.NeedsWireless:
			enabled = controller.Attached && controller.Transport == "Bluetooth"
		}
		item := map[string]any{
			"id":      row.ID,
			"section": row.Section,
			"label":   row.Label,
			"icon":    row.Icon,
			"enabled": enabled,
		}
		switch {
		case row.NeedsWireless:
			if !enabled {
				item["detail"] = "Wireless only"
			}
		case row.ID == "pointer":
			if pointerOn {
				item["detail"] = "On"
			} else {
				item["detail"] = "Off"
			}
		case strings.HasPrefix(row.ID, "volume-"):
			if volume != "" {
				item["detail"] = volume
			}
		}
		items = append(items, item)
	}
	return map[string]any{"open": open, "game": gameTitle, "items": items}
}

// MenuAction runs one guide pause card row.
func (s *Shell) MenuAction(id string) map[string]any {
	switch id {
	case "resume":
		s.CloseMenu()
		return map[string]any{"ok": true, "open": false}
	case "restart":
		s.CloseMenu()
		if s.d.Relaunch == nil {
			return map[string]any{"ok": false, "open": false, "error": "Restart is not available."}
		}
		relaunch := s.d.Relaunch
		time.AfterFunc(350*time.Millisecond, relaunch)
		return map[string]any{"ok": true, "open": false}
	case "exit-game":
		s.mu.Lock()
		game := s.menuGame
		hasGame := s.menuHasGame
		s.mu.Unlock()
		s.CloseMenu()
		if !hasGame {
			return map[string]any{"ok": false, "open": false}
		}
		go s.exitGameWindow(game)
		return map[string]any{"ok": true, "open": false}
	case "save-state", "load-state":
		s.mu.Lock()
		game := s.menuGame
		hasGame := s.menuHasGame
		install := s.menuRetroInstall
		core := s.menuRetroCore
		s.mu.Unlock()
		s.CloseMenu()
		if !hasGame || install == "" {
			return map[string]any{"ok": false, "open": false}
		}
		go s.retroStateAction(id == "save-state", game, install, core)
		return map[string]any{"ok": true, "open": false}
	case "controller-off":
		status := s.pad.Controller()
		if !status.Attached || status.Transport != "Bluetooth" {
			return s.MenuState()
		}
		s.CloseMenu()
		go s.turnOffController()
		return map[string]any{"ok": true, "open": false}
	case "pointer":
		current := s.Pointer()
		next := s.SetPointer(map[string]any{"enabled": !current.Enabled})
		text := "Off — the pad no longer moves the desktop pointer."
		if next.Enabled {
			text = "On — the stick moves the desktop pointer again."
		}
		s.toasts.Show(toasts.Input{Title: "Controller pointer", Text: text, Icon: "sports_esports"})
		return s.MenuState()
	}
	if vk, ok := guideKeys[id]; ok {
		if err := s.pad.InjectPhone("key", map[string]any{"vk": vk}); err != nil {
			return map[string]any{"ok": false, "open": true, "error": err.Error()}
		}
		return s.MenuState()
	}
	return map[string]any{"ok": false, "open": true}
}

func (s *Shell) exitGameWindow(game platform.Window) {
	gone := func() bool {
		snapshot := s.overlaySnapshot()
		if !snapshot.OK {
			return false
		}
		for _, window := range snapshot.Windows {
			if window.Handle == game.Handle || (game.PID != 0 && window.PID == game.PID) {
				return false
			}
		}
		return true
	}
	for attempt := 0; attempt < 2; attempt++ {
		wait := guideRefocusWait
		if attempt > 0 {
			wait = 400 * time.Millisecond
		}
		time.Sleep(wait)
		_ = s.overlayClose(game.Handle)
		time.Sleep(guideExitWait)
		if gone() {
			return
		}
	}
	if game.PID > 0 {
		if process, err := os.FindProcess(game.PID); err == nil {
			_ = process.Kill()
		}
		time.Sleep(700 * time.Millisecond)
	}
	closed := gone()
	text := "The game would not close."
	if closed {
		text = fmt.Sprintf("%s was closed the hard way — it was holding a dialog.", stringOr(game.Title, "The game"))
	}
	s.toasts.Show(toasts.Input{Title: "Exit game", Text: text, Icon: "power_settings_new"})
}

func (s *Shell) turnOffController() {
	result := map[string]any{"ok": false}
	off := s.SetBluetoothRadio(false)
	if ok, _ := off["ok"].(bool); !ok {
		result["error"] = stringOr(off["error"], "Bluetooth would not switch off.")
	} else {
		time.Sleep(1500 * time.Millisecond)
		on := s.SetBluetoothRadio(true)
		time.Sleep(800 * time.Millisecond)
		if ok, _ := on["ok"].(bool); ok {
			result["ok"] = true
		} else {
			result["error"] = stringOr(on["error"], "Bluetooth did not come back on.")
		}
	}
	text := "The pad is off. Press its PS button to turn it on again."
	if ok, _ := result["ok"].(bool); !ok {
		text = stringOr(result["error"], "The pad did not turn off.")
	}
	s.toasts.Show(toasts.Input{Title: "Controller", Text: text, Icon: "power_settings_new"})
}

func retroStatesFolder(installDir, core string) string {
	root := filepath.Join(installDir, "states")
	if core != "" {
		named := filepath.Join(root, core)
		if info, err := os.Stat(named); err == nil && info.IsDir() {
			return named
		}
	}
	return root
}

func retroWalk(folder string, depth int, visit func(string, os.FileInfo)) {
	entries, err := os.ReadDir(folder)
	if err != nil {
		return
	}
	for _, entry := range entries {
		full := filepath.Join(folder, entry.Name())
		if entry.IsDir() {
			if depth < 2 {
				retroWalk(full, depth+1, visit)
			}
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		visit(full, info)
	}
}

func retroNewestState(folder string) (time.Time, string) {
	var best time.Time
	name := ""
	retroWalk(folder, 0, func(full string, info os.FileInfo) {
		if info.ModTime().After(best) {
			best = info.ModTime()
			name = full
		}
	})
	return best, name
}

func retroHasState(folder string) bool {
	found := false
	retroWalk(folder, 0, func(full string, _ os.FileInfo) {
		if strings.EqualFold(filepath.Ext(full), ".state") {
			found = true
		}
	})
	return found
}

func (s *Shell) pressKeyToGame(game platform.Window, key int) bool {
	if !s.overlayFocus(game.Handle) {
		return false
	}
	time.Sleep(150 * time.Millisecond)
	return s.pad.InjectPhone("key", map[string]any{"vk": key}) == nil
}

func (s *Shell) retroStateAction(saving bool, game platform.Window, install, core string) {
	folder := retroStatesFolder(install, core)
	ok := false
	if saving {
		before, _ := retroNewestState(folder)
		if s.pressKeyToGame(game, retroSaveKey) {
			deadline := time.Now().Add(retroSaveWait)
			for time.Now().Before(deadline) {
				time.Sleep(retroPollWait)
				after, _ := retroNewestState(folder)
				if after.After(before) {
					ok = true
					break
				}
			}
		}
	} else if !retroHasState(folder) {
		s.toasts.Show(toasts.Input{Title: "Load state", Text: "No saved state for this game yet.", Icon: "restore"})
		return
	} else {
		ok = s.pressKeyToGame(game, retroLoadKey)
	}
	title := "Load state"
	icon := "restore"
	if saving {
		title = "Save state"
		icon = "save"
	}
	text := "Loaded from the current slot."
	if saving {
		text = "Saved to the current slot."
	}
	if !ok {
		text = "The game did not take the keyboard back."
		if saving && retroHasState(folder) {
			text = "RetroArch did not write a state."
		}
	}
	s.toasts.Show(toasts.Input{Title: title, Text: text, Icon: icon})
}

func keyboardModeOf(mode string) string {
	if strings.ToLower(strings.TrimSpace(mode)) == "pin" {
		return "pin"
	}
	return "text"
}

func (s *Shell) keyboardIsOpen() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.keyboardOpen
}

func (s *Shell) overlayPanelOpen() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.menuOpen || s.statusKind != ""
}

// ShowKeyboard opens the on-screen keyboard in the asked pad, or switches an
// open keyboard to that pad. An empty mode uses the pad the focused field
// asked for.
func (s *Shell) ShowKeyboard(mode string) map[string]any {
	requested := ""
	if m := strings.ToLower(strings.TrimSpace(mode)); m == "pin" || m == "text" {
		requested = m
	}
	s.mu.Lock()
	if requested == "" {
		requested = s.keyboardAsk
	}
	wanted := keyboardModeOf(requested)
	if s.keyboardOpen {
		if s.keyboardMode == wanted {
			s.mu.Unlock()
			return map[string]any{"ok": true, "open": true, "mode": wanted}
		}
		s.keyboardMode = wanted
		s.keyboardNav = ""
		s.keyboardNavAt = time.Time{}
		s.keyboardNintendoSet = false
		s.mu.Unlock()
		s.emit("keyboard:mode", wanted)
		s.emit("keyboard:action", "reset")
		s.emit("keyboard:hint", false)
		return map[string]any{"ok": true, "open": true, "mode": wanted}
	}
	s.mu.Unlock()

	if s.statusIsOpen() {
		s.CloseStatus()
	}
	if s.menuIsOpen() {
		s.CloseMenu()
	}

	s.mu.Lock()
	if s.keyboardOpen {
		wanted = s.keyboardMode
		s.mu.Unlock()
		return map[string]any{"ok": true, "open": true, "mode": wanted}
	}
	s.keyboardOpen = true
	s.keyboardMode = wanted
	s.keyboardNav = ""
	s.keyboardNavAt = time.Time{}
	s.keyboardL2 = false
	s.keyboardR2 = false
	s.keyboardNintendo = false
	s.keyboardNintendoSet = false
	show := s.ShowKeyboardWindow
	s.mu.Unlock()
	if show != nil {
		show(wanted)
	}
	s.emit("shell:keyboard", true)
	s.emit("keyboard:mode", wanted)
	s.emit("keyboard:action", "reset")
	s.emit("keyboard:hint", false)
	return map[string]any{"ok": true, "open": true, "mode": wanted}
}

// AskKeyboardPad remembers which pad the focused field wants. An open keyboard
// switches to that pad at once.
func (s *Shell) AskKeyboardPad(mode string) {
	wanted := keyboardModeOf(mode)
	s.mu.Lock()
	s.keyboardAsk = wanted
	if s.keyboardOpen && s.keyboardMode != wanted {
		s.keyboardMode = wanted
		s.keyboardNav = ""
		s.keyboardNavAt = time.Time{}
		s.keyboardNintendoSet = false
		s.mu.Unlock()
		s.emit("keyboard:mode", wanted)
		s.emit("keyboard:action", "reset")
		s.emit("keyboard:hint", false)
		return
	}
	s.mu.Unlock()
}

// ToggleKeyboard opens or closes the on-screen keyboard with the pad the
// focused field asked for.
func (s *Shell) ToggleKeyboard() map[string]any {
	s.mu.Lock()
	open := s.keyboardOpen
	ask := s.keyboardAsk
	s.mu.Unlock()
	if open {
		return s.CloseKeyboard()
	}
	return s.ShowKeyboard(ask)
}

// CloseKeyboard closes the on-screen keyboard.
func (s *Shell) CloseKeyboard() map[string]any {
	s.mu.Lock()
	if !s.keyboardOpen {
		s.mu.Unlock()
		return map[string]any{"ok": true}
	}
	s.keyboardOpen = false
	s.keyboardNav = ""
	s.keyboardNavAt = time.Time{}
	hide := s.HideKeyboardWindow
	s.mu.Unlock()
	s.emit("shell:keyboard", false)
	if hide != nil {
		hide()
	}
	return map[string]any{"ok": true}
}

// KeyboardClose closes the on-screen keyboard from its page.
func (s *Shell) KeyboardClose() map[string]any {
	return s.CloseKeyboard()
}

// KeyboardState returns the on-screen keyboard state for its page.
func (s *Shell) KeyboardState() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	nintendo := false
	if s.keyboardNintendoSet {
		nintendo = s.keyboardNintendo
	}
	return map[string]any{
		"open":     s.keyboardOpen,
		"mode":     s.keyboardMode,
		"nintendo": nintendo,
		"zoom":     s.keyboardZoom,
	}
}

func (s *Shell) keyboardInput(kind string, data map[string]any) map[string]any {
	if !s.keyboardIsOpen() {
		return map[string]any{"ok": false, "error": "The on-screen keyboard is not open."}
	}
	if err := s.pad.InjectPhone(kind, data); err != nil {
		return map[string]any{"ok": false, "error": err.Error()}
	}
	return map[string]any{"ok": true}
}

// KeyboardType types text into the focused window.
func (s *Shell) KeyboardType(text string) map[string]any {
	return s.keyboardInput("type", map[string]any{"text": text})
}

// KeyboardKey sends one key press to the focused window.
func (s *Shell) KeyboardKey(vk int) map[string]any {
	return s.keyboardInput("key", map[string]any{"vk": vk})
}

// KeyboardCombo sends one key press with modifiers to the focused window.
func (s *Shell) KeyboardCombo(vk int, modifiers []int) map[string]any {
	return s.keyboardInput("combo", map[string]any{"vk": vk, "modifiers": modifiers})
}

func keyboardStepZoom(zoom, delta float64) (float64, bool) {
	next := math.Round((zoom+delta)*10) / 10
	if next < keyboardZoomMin {
		next = keyboardZoomMin
	}
	if next > keyboardZoomMax {
		next = keyboardZoomMax
	}
	if next == zoom {
		return zoom, false
	}
	return next, true
}

// handlePadSample runs the overlay pad navigation for one controller sample.
// It is called from the pad service's button loop.
func (s *Shell) handlePadSample(sample *pad.Sample, now time.Time) {
	if sample == nil {
		s.mu.Lock()
		s.padButtons = [pad.ButtonCount]bool{}
		s.mu.Unlock()
		return
	}
	var pressed [pad.ButtonCount]bool
	var current [pad.ButtonCount]bool
	s.mu.Lock()
	for i := 0; i < pad.ButtonCount; i++ {
		on := sample.Button(i)
		pressed[i] = on && !s.padButtons[i]
		current[i] = on
	}
	s.padButtons = current
	keyboardOpen := s.keyboardOpen
	menuOpen := s.menuOpen
	statusOpen := s.statusKind != ""
	s.mu.Unlock()

	switch {
	case keyboardOpen:
		s.keyboardPadTick(sample, pressed, now)
	case menuOpen:
		s.menuPadTick(sample, pressed, now)
	case statusOpen:
		s.statusPadTick(pressed)
	case pressed[pad.ButtonL3]:
		controller := s.pad.Controller()
		if !controller.Suspended && !s.pad.Owner.State().OwnerFront {
			s.ToggleKeyboard()
		}
	}
}

func (s *Shell) keyboardPadTick(sample *pad.Sample, pressed [pad.ButtonCount]bool, now time.Time) {
	var actions []string
	var hintSet, hint bool
	var zoomTo float64
	var zoomChanged bool
	var moveX, moveY int
	var closeAfter bool
	var resizeFn func(float64)
	var moveFn func(int, int)

	s.mu.Lock()
	if !s.keyboardOpen {
		s.mu.Unlock()
		return
	}
	mode := s.keyboardMode
	l2 := sample.Axes[pad.AxisLeftTrigger] > 16384
	r2 := sample.Axes[pad.AxisRightTrigger] > 16384
	l2Pressed := l2 && !s.keyboardL2
	r2Pressed := r2 && !s.keyboardR2
	if !s.keyboardNintendoSet || sample.Nintendo != s.keyboardNintendo {
		s.keyboardNintendo = sample.Nintendo
		s.keyboardNintendoSet = true
		hintSet = true
		hint = sample.Nintendo
	}
	if mode == "pin" {
		top := pad.ButtonNorth
		left := pad.ButtonWest
		if sample.Nintendo {
			top = pad.ButtonWest
			left = pad.ButtonNorth
		}
		if pressed[pad.ButtonUp] {
			actions = append(actions, "type:1")
		}
		if pressed[pad.ButtonLeft] {
			actions = append(actions, "type:2")
		}
		if pressed[pad.ButtonDown] {
			actions = append(actions, "type:3")
		}
		if pressed[pad.ButtonRight] {
			actions = append(actions, "type:4")
		}
		if l2Pressed {
			actions = append(actions, "type:5")
		}
		if r2Pressed {
			actions = append(actions, "type:6")
		}
		if pressed[pad.ButtonL1] {
			actions = append(actions, "type:7")
		}
		if pressed[pad.ButtonR1] {
			actions = append(actions, "type:8")
		}
		if pressed[top] {
			actions = append(actions, "type:9")
		}
		if pressed[left] {
			actions = append(actions, "type:0")
		}
		if pressed[pad.ButtonBack] {
			actions = append(actions, "backspace")
		}
		if pressed[pad.ButtonSouth] {
			actions = append(actions, "enter")
		}
	} else {
		heldDir := ""
		for _, candidate := range []struct {
			button int
			name   string
		}{
			{pad.ButtonUp, "up"}, {pad.ButtonDown, "down"},
			{pad.ButtonLeft, "left"}, {pad.ButtonRight, "right"},
		} {
			if sample.Button(candidate.button) {
				heldDir = candidate.name
				break
			}
		}
		if heldDir != "" {
			if s.keyboardNav != heldDir {
				s.keyboardNav = heldDir
				s.keyboardNavAt = now.Add(keyboardNavFirst)
				actions = append(actions, heldDir)
			} else if !now.Before(s.keyboardNavAt) {
				s.keyboardNavAt = now.Add(keyboardNavRepeat)
				actions = append(actions, heldDir)
			}
		} else {
			s.keyboardNav = ""
		}
		if pressed[pad.ButtonSouth] {
			actions = append(actions, "accept")
		}
		if pressed[pad.ButtonWest] {
			actions = append(actions, "backspace")
		}
		if pressed[pad.ButtonNorth] {
			actions = append(actions, "space")
		}
		if pressed[pad.ButtonR3] {
			actions = append(actions, "shift")
		}
		if pressed[pad.ButtonL1] {
			actions = append(actions, "nextWord")
		}
		if pressed[pad.ButtonR1] {
			actions = append(actions, "predict")
		}
		if l2Pressed {
			if next, changed := keyboardStepZoom(s.keyboardZoom, -0.1); changed {
				s.keyboardZoom = next
				zoomTo = next
				zoomChanged = true
			}
		}
		if r2Pressed {
			if next, changed := keyboardStepZoom(s.keyboardZoom, 0.1); changed {
				s.keyboardZoom = next
				zoomTo = next
				zoomChanged = true
			}
		}
	}
	s.keyboardL2 = l2
	s.keyboardR2 = r2
	closeAfter = pressed[pad.ButtonEast] || pressed[pad.ButtonL3]

	// The right stick drags the keyboard window around the screen.
	x := float64(sample.Axes[pad.AxisRightX]) / 32767
	y := float64(sample.Axes[pad.AxisRightY]) / 32767
	travel := math.Hypot(x, y)
	if !closeAfter && travel >= keyboardDeadzone {
		scale := math.Min(1, (travel-keyboardDeadzone)/(1-keyboardDeadzone)) / travel
		step := float64(keyboardMoveStep)
		moveX = int(math.Round(x * scale * step))
		moveY = int(math.Round(y * scale * step))
	}
	resizeFn = s.ResizeKeyboardWindow
	moveFn = s.MoveKeyboardWindow
	s.mu.Unlock()

	if hintSet {
		s.emit("keyboard:hint", hint)
	}
	for _, action := range actions {
		s.emit("keyboard:action", action)
	}
	if zoomChanged && resizeFn != nil {
		resizeFn(zoomTo)
	}
	if !closeAfter && (moveX != 0 || moveY != 0) && moveFn != nil {
		moveFn(moveX, moveY)
	}
	if closeAfter {
		s.CloseKeyboard()
	}
}

func menuDirection(sample *pad.Sample, upButton, downButton int, vertical bool) string {
	if vertical {
		x := float64(sample.Axes[pad.AxisLeftY]) / 32767
		if sample.Button(upButton) || x < -menuDirDeadzone {
			return "up"
		}
		if sample.Button(downButton) || x > menuDirDeadzone {
			return "down"
		}
		return ""
	}
	x := float64(sample.Axes[pad.AxisLeftX]) / 32767
	if sample.Button(upButton) || x < -menuDirDeadzone {
		return "left"
	}
	if sample.Button(downButton) || x > menuDirDeadzone {
		return "right"
	}
	return ""
}

func (s *Shell) menuPadTick(sample *pad.Sample, pressed [pad.ButtonCount]bool, now time.Time) {
	var navs []menuNav
	closeAfter := false
	s.mu.Lock()
	if !s.menuOpen {
		s.mu.Unlock()
		return
	}
	vertical := menuDirection(sample, pad.ButtonUp, pad.ButtonDown, true)
	if vertical != s.menuHeldDir {
		s.menuHeldDir = vertical
		s.menuHeldSince = now
		s.menuHeldLast = now
		if vertical != "" {
			delta := 1
			if vertical == "up" {
				delta = -1
			}
			navs = append(navs, menuNav{Type: "move", Delta: delta})
		}
	} else if vertical != "" && now.Sub(s.menuHeldSince) >= menuNavFirst && now.Sub(s.menuHeldLast) >= menuNavRepeat {
		s.menuHeldLast = now
		delta := 1
		if vertical == "up" {
			delta = -1
		}
		navs = append(navs, menuNav{Type: "move", Delta: delta})
	}
	side := menuDirection(sample, pad.ButtonLeft, pad.ButtonRight, false)
	if side != s.menuHeldSide {
		s.menuHeldSide = side
		s.menuSideSince = now
		s.menuSideLast = now
		if side != "" {
			delta := 1
			if side == "left" {
				delta = -1
			}
			navs = append(navs, menuNav{Type: "move", Delta: delta})
		}
	} else if side != "" && now.Sub(s.menuSideSince) >= menuNavFirst && now.Sub(s.menuSideLast) >= menuNavRepeat {
		s.menuSideLast = now
		delta := 1
		if side == "left" {
			delta = -1
		}
		navs = append(navs, menuNav{Type: "move", Delta: delta})
	}
	if pressed[pad.ButtonSouth] {
		navs = append(navs, menuNav{Type: "confirm"})
	}
	if pressed[pad.ButtonEast] {
		closeAfter = true
	}
	s.mu.Unlock()
	for _, nav := range navs {
		s.emit("menu:nav", nav)
	}
	if closeAfter {
		s.CloseMenu()
	}
}

func (s *Shell) statusPadTick(pressed [pad.ButtonCount]bool) {
	var actions []string
	if pressed[pad.ButtonUp] {
		actions = append(actions, "up")
	}
	if pressed[pad.ButtonDown] {
		actions = append(actions, "down")
	}
	if pressed[pad.ButtonLeft] {
		actions = append(actions, "left")
	}
	if pressed[pad.ButtonRight] {
		actions = append(actions, "right")
	}
	if pressed[pad.ButtonSouth] {
		actions = append(actions, "accept")
	}
	for _, action := range actions {
		s.emit("status:nav", action)
	}
	if pressed[pad.ButtonEast] {
		s.CloseStatus()
	}
}
