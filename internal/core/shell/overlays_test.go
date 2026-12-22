package shell

import (
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/toasts"
	"github.com/theskysanctum/netstar-launcher/internal/pad"
	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

type overlayInjector struct {
	mu    sync.Mutex
	texts []string
	keys  []string
}

func (f *overlayInjector) Available() (bool, string)  { return true, "" }
func (f *overlayInjector) RequestAccess() bool        { return true }
func (f *overlayInjector) MoveMouse(dx, dy int) error { return nil }
func (f *overlayInjector) MouseButton(button string, down bool) error {
	return nil
}
func (f *overlayInjector) Wheel(amount int, horizontal bool) error { return nil }
func (f *overlayInjector) TypeText(text string) error {
	f.mu.Lock()
	f.texts = append(f.texts, text)
	f.mu.Unlock()
	return nil
}
func (f *overlayInjector) KeyPress(vk int, modifiers ...int) error {
	f.mu.Lock()
	f.keys = append(f.keys, fmt.Sprintf("%d:%v", vk, modifiers))
	f.mu.Unlock()
	return nil
}

type overlayRecorder struct {
	mu           sync.Mutex
	events       []string
	statusShown  []string
	statusHidden int
	settings     string
	menuShown    int
	menuHidden   int
	menuHeights  []int
	kbShown      []string
	kbHidden     int
	kbResizes    []float64
	kbMoves      [][2]int
}

func (r *overlayRecorder) emit(name string, data any) {
	r.mu.Lock()
	defer r.mu.Unlock()
	switch value := data.(type) {
	case string:
		r.events = append(r.events, name+"="+value)
	case bool:
		if value {
			r.events = append(r.events, name+"=true")
		} else {
			r.events = append(r.events, name+"=false")
		}
	default:
		r.events = append(r.events, name)
	}
}

func (r *overlayRecorder) hasEvent(want string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, event := range r.events {
		if event == want {
			return true
		}
	}
	return false
}

func (r *overlayRecorder) countEvents(name string) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	count := 0
	for _, event := range r.events {
		if event == name || strings.HasPrefix(event, name+"=") {
			count++
		}
	}
	return count
}

func newOverlayShell(t *testing.T) (*Shell, *overlayRecorder) {
	t.Helper()
	rec := &overlayRecorder{}
	s := newTestShell(t, &launchRecorder{})
	s.EmitEvent = rec.emit
	s.ShowStatusWindow = func(kind string) {
		rec.mu.Lock()
		rec.statusShown = append(rec.statusShown, kind)
		rec.mu.Unlock()
	}
	s.CloseStatusWindow = func() {
		rec.mu.Lock()
		rec.statusHidden++
		rec.mu.Unlock()
	}
	s.OpenSettingsWindow = func(section string) {
		rec.mu.Lock()
		rec.settings = section
		rec.mu.Unlock()
	}
	s.ShowMenuWindow = func() {
		rec.mu.Lock()
		rec.menuShown++
		rec.mu.Unlock()
	}
	s.CloseMenuWindow = func() {
		rec.mu.Lock()
		rec.menuHidden++
		rec.mu.Unlock()
	}
	s.ResizeMenuWindow = func(height int) {
		rec.mu.Lock()
		rec.menuHeights = append(rec.menuHeights, height)
		rec.mu.Unlock()
	}
	s.ShowKeyboardWindow = func(mode string) {
		rec.mu.Lock()
		rec.kbShown = append(rec.kbShown, mode)
		rec.mu.Unlock()
	}
	s.HideKeyboardWindow = func() {
		rec.mu.Lock()
		rec.kbHidden++
		rec.mu.Unlock()
	}
	s.ResizeKeyboardWindow = func(zoom float64) {
		rec.mu.Lock()
		rec.kbResizes = append(rec.kbResizes, zoom)
		rec.mu.Unlock()
	}
	s.MoveKeyboardWindow = func(dx, dy int) {
		rec.mu.Lock()
		rec.kbMoves = append(rec.kbMoves, [2]int{dx, dy})
		rec.mu.Unlock()
	}
	s.snapshotWindows = func() platform.Snapshot { return platform.Snapshot{OK: true, Windows: []platform.Window{}} }
	s.focusWindow = func(string) bool { return true }
	s.closeWindow = func(string) error { return nil }
	return s, rec
}

func TestNotificationHistoryMethods(t *testing.T) {
	s, _ := newOverlayShell(t)
	defer s.toasts.Clear()
	first := s.toasts.Show(toasts.Input{Title: "First", Text: "One", Icon: "notifications"})
	second := s.toasts.Show(toasts.Input{Title: "Second", Text: "Two", Icon: "notifications"})

	state := s.NotificationsState()
	items, _ := state["items"].([]map[string]any)
	if len(items) != 2 || state["unread"] != 2 {
		t.Fatalf("initial notifications state = %#v", state)
	}
	if items[0]["title"] != "Second" || items[1]["title"] != "First" {
		t.Fatalf("notification order = %#v", items)
	}

	seen := s.NotificationsSeen()
	if seen["unread"] != 0 {
		t.Fatalf("seen state = %#v", seen)
	}
	if reply := s.NotificationsReply(second, "hi"); reply["ok"] != false || reply["reason"] == "" {
		t.Fatalf("reply without phone target = %#v", reply)
	}
	activated := s.NotificationsActivate(second)
	if len(activated["items"].([]map[string]any)) != 1 {
		t.Fatalf("activate did not dismiss: %#v", activated)
	}
	dismissed := s.NotificationsDismiss(first)
	if len(dismissed["items"].([]map[string]any)) != 0 {
		t.Fatalf("dismiss left items: %#v", dismissed)
	}

	s.toasts.Show(toasts.Input{Title: "Third", Text: "Three", Icon: "notifications"})
	cleared := s.NotificationsClear()
	if len(cleared["items"].([]map[string]any)) != 0 {
		t.Fatalf("clear left items: %#v", cleared)
	}
}

func TestStatusPanelsAndSettingsBridge(t *testing.T) {
	s, rec := newOverlayShell(t)

	if got := s.OpenStatus("wifi"); got["ok"] != true || got["panel"] != "wifi" {
		t.Fatalf("OpenStatus wifi = %#v", got)
	}
	if len(rec.statusShown) != 1 || rec.statusShown[0] != "wifi" || !rec.hasEvent("status:visible=true") {
		t.Fatalf("status show = %#v events=%v", rec.statusShown, rec.events)
	}
	if got := s.ToggleStatus("notifications"); got["panel"] != "notifications" || len(rec.statusShown) != 2 {
		t.Fatalf("ToggleStatus notifications = %#v shown=%v", got, rec.statusShown)
	}
	if got := s.ToggleStatus("notifications"); got["ok"] != true || rec.statusHidden != 1 {
		t.Fatalf("ToggleStatus close = %#v hidden=%d", got, rec.statusHidden)
	}
	if !rec.hasEvent("status:visible=false") {
		t.Fatalf("missing hidden event: %v", rec.events)
	}
	s.OpenStatus("audio")
	if got := s.ShowSettings("bluetooth"); got["ok"] != true || rec.settings != "bluetooth" || rec.statusHidden != 2 {
		t.Fatalf("ShowSettings = %#v settings=%q hidden=%d", got, rec.settings, rec.statusHidden)
	}
	// A replaced window's closing hook must not clear the new panel.
	s.OpenStatus("wifi")
	s.OpenStatus("audio")
	s.StatusWindowClosed("wifi")
	if !s.statusIsOpen() {
		t.Fatal("old window closing hook cleared the new status panel")
	}
	s.StatusWindowClosed("audio")
	if s.statusIsOpen() {
		t.Fatal("status panel stayed open after its window closed")
	}
}

func busyMacroGame() (platform.Snapshot, platform.Window) {
	game := platform.Window{
		Handle: "555", PID: 4242, Exe: `C:\Games\RetroArch\retroarch.exe`,
		Process: "retroarch", Title: "retroarch snes Game",
	}
	return platform.Snapshot{OK: true, Foreground: "555", Windows: []platform.Window{game}}, game
}

func TestGuideMenuStateActionsAndCallbacks(t *testing.T) {
	s, rec := newOverlayShell(t)
	snapshot, _ := busyMacroGame()
	s.snapshotWindows = func() platform.Snapshot { return snapshot }
	focused := make(chan string, 4)
	s.focusWindow = func(handle string) bool {
		focused <- handle
		return true
	}
	injector := &overlayInjector{}
	s.pad.SetInjector(injector)

	if got := s.ToggleMenu(); got["open"] != true || rec.menuShown != 1 {
		t.Fatalf("ToggleMenu = %#v shown=%d", got, rec.menuShown)
	}
	state := s.MenuState()
	if state["open"] != true || state["game"] != "retroarch snes Game" {
		t.Fatalf("MenuState = %#v", state)
	}
	items, _ := state["items"].([]map[string]any)
	if len(items) != 13 {
		t.Fatalf("menu item count = %d", len(items))
	}
	byID := map[string]map[string]any{}
	for _, item := range items {
		byID[item["id"].(string)] = item
	}
	if byID["exit-game"]["enabled"] != true || byID["save-state"]["enabled"] != true || byID["load-state"]["enabled"] != true {
		t.Fatalf("game rows should be enabled: %#v %#v %#v", byID["exit-game"], byID["save-state"], byID["load-state"])
	}
	if byID["controller-off"]["enabled"] != false || byID["controller-off"]["detail"] != "Wireless only" {
		t.Fatalf("controller-off row = %#v", byID["controller-off"])
	}
	if byID["pointer"]["detail"] != "On" {
		t.Fatalf("pointer row = %#v", byID["pointer"])
	}

	// Pointer row toggles and reports the new value.
	pointerState := s.MenuAction("pointer")
	pointerItems := pointerState["items"].([]map[string]any)
	var pointerDetail any
	for _, item := range pointerItems {
		if item["id"] == "pointer" {
			pointerDetail = item["detail"]
		}
	}
	if pointerDetail != "Off" || pointerState["open"] != true {
		t.Fatalf("pointer toggle = %#v", pointerState)
	}

	// Media and volume rows send the OS media keys through the injector.
	for _, id := range []string{"media-playpause", "media-next", "media-prev", "volume-up", "volume-down", "volume-mute"} {
		got := s.MenuAction(id)
		if got["open"] != true {
			t.Fatalf("MenuAction(%s) = %#v", id, got)
		}
	}
	wantKeys := []string{"179:[]", "176:[]", "177:[]", "175:[]", "174:[]", "173:[]"}
	if strings.Join(injector.keys, ",") != strings.Join(wantKeys, ",") {
		t.Fatalf("media keys = %v, want %v", injector.keys, wantKeys)
	}

	if got := s.MenuResize(510); got["ok"] != true || len(rec.menuHeights) != 1 || rec.menuHeights[0] != 510 {
		t.Fatalf("MenuResize = %#v heights=%v", got, rec.menuHeights)
	}
	if got := s.MenuAction("resume"); got["open"] != false || rec.menuHidden != 1 {
		t.Fatalf("resume = %#v hidden=%d", got, rec.menuHidden)
	}
	select {
	case handle := <-focused:
		if handle != "555" {
			t.Fatalf("focus handed to %q, want game window", handle)
		}
	case <-time.After(time.Second):
		t.Fatal("closing the menu did not hand focus back to the game")
	}
	if s.MenuState()["open"] != false {
		t.Fatal("menu is still open after resume")
	}
}

func TestKeyboardShowAskCloseAndTyping(t *testing.T) {
	s, rec := newOverlayShell(t)
	injector := &overlayInjector{}
	s.pad.SetInjector(injector)

	if got := s.KeyboardType("x"); got["ok"] != false {
		t.Fatalf("typing with keyboard closed = %#v", got)
	}
	if got := s.ShowKeyboard("text"); got["ok"] != true || got["mode"] != "text" || len(rec.kbShown) != 1 {
		t.Fatalf("ShowKeyboard = %#v shown=%v", got, rec.kbShown)
	}
	if !rec.hasEvent("shell:keyboard=true") || !rec.hasEvent("keyboard:mode=text") || !rec.hasEvent("keyboard:action=reset") {
		t.Fatalf("open events = %v", rec.events)
	}
	// Naming the same mode while open leaves the keyboard as it is.
	recBefore := rec.countEvents("keyboard:action")
	s.ShowKeyboard("text")
	if len(rec.kbShown) != 1 || rec.countEvents("keyboard:action") != recBefore {
		t.Fatalf("reopening same mode changed state: shown=%v events=%v", rec.kbShown, rec.events)
	}
	// A field asking for PIN while open switches in place.
	s.AskKeyboardPad("pin")
	if s.KeyboardState()["mode"] != "pin" || len(rec.kbShown) != 1 {
		t.Fatalf("AskKeyboardPad pin = %#v shown=%v", s.KeyboardState(), rec.kbShown)
	}
	if !rec.hasEvent("keyboard:mode=pin") {
		t.Fatalf("missing pin mode event: %v", rec.events)
	}
	s.ShowKeyboard("text")
	if s.KeyboardState()["mode"] != "text" {
		t.Fatalf("ShowKeyboard text did not switch mode: %#v", s.KeyboardState())
	}

	if got := s.KeyboardType("hello"); got["ok"] != true {
		t.Fatalf("KeyboardType = %#v", got)
	}
	if got := s.KeyboardKey(13); got["ok"] != true {
		t.Fatalf("KeyboardKey = %#v", got)
	}
	if got := s.KeyboardCombo(65, []int{17, 18}); got["ok"] != true {
		t.Fatalf("KeyboardCombo = %#v", got)
	}
	if strings.Join(injector.texts, ",") != "hello" {
		t.Fatalf("typed texts = %v", injector.texts)
	}
	if strings.Join(injector.keys, ",") != "13:[],65:[17 18]" {
		t.Fatalf("typed keys = %v", injector.keys)
	}

	if got := s.CloseKeyboard(); got["ok"] != true || rec.kbHidden != 1 {
		t.Fatalf("CloseKeyboard = %#v hidden=%d", got, rec.kbHidden)
	}
	if !rec.hasEvent("shell:keyboard=false") {
		t.Fatalf("missing keyboard close event: %v", rec.events)
	}
	s.CloseKeyboard()
	if rec.kbHidden != 1 {
		t.Fatalf("second close hid again: %d", rec.kbHidden)
	}
	// L3 / the shortcut uses the pad the focused field last asked for.
	s.AskKeyboardPad("pin")
	if got := s.ToggleKeyboard(); got["open"] != true || got["mode"] != "pin" {
		t.Fatalf("ToggleKeyboard = %#v", got)
	}
	if len(rec.kbShown) != 2 || rec.kbShown[1] != "pin" {
		t.Fatalf("ToggleKeyboard shown = %v", rec.kbShown)
	}
}

func padSample(button int) *pad.Sample {
	sample := &pad.Sample{}
	if button >= 0 {
		sample.Buttons[button] = 1
	}
	return sample
}

func keyboardActions(rec *overlayRecorder) []string {
	rec.mu.Lock()
	defer rec.mu.Unlock()
	var actions []string
	for _, event := range rec.events {
		if strings.HasPrefix(event, "keyboard:action=") {
			actions = append(actions, strings.TrimPrefix(event, "keyboard:action="))
		}
	}
	return actions
}

func TestPadOpensAndDrivesKeyboard(t *testing.T) {
	s, rec := newOverlayShell(t)
	injector := &overlayInjector{}
	s.pad.SetInjector(injector)
	now := time.Unix(10000, 0)

	// L3 opens the keyboard with the field's asked pad.
	s.AskKeyboardPad("pin")
	s.handlePadSample(padSample(pad.ButtonL3), now)
	if !s.keyboardIsOpen() || s.KeyboardState()["mode"] != "pin" {
		t.Fatalf("L3 did not open pin keyboard: %#v", s.KeyboardState())
	}
	// Holding L3 must not close what it just opened.
	s.handlePadSample(padSample(pad.ButtonL3), now.Add(16*time.Millisecond))
	if !s.keyboardIsOpen() {
		t.Fatal("held L3 closed the keyboard")
	}
	// Releasing and pressing B closes it.
	s.handlePadSample(&pad.Sample{}, now.Add(32*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonEast), now.Add(48*time.Millisecond))
	if s.keyboardIsOpen() {
		t.Fatal("B did not close the keyboard")
	}
	s.handlePadSample(&pad.Sample{}, now.Add(64*time.Millisecond))

	// PIN mode types digits from the face buttons and D-pad.
	rec.events = nil
	s.ShowKeyboard("pin")
	s.handlePadSample(&pad.Sample{}, now.Add(100*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonUp), now.Add(120*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, now.Add(140*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonNorth), now.Add(160*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, now.Add(180*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonSouth), now.Add(200*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, now.Add(220*time.Millisecond))
	actions := strings.Join(keyboardActions(rec), ",")
	if actions != "reset,type:1,type:9,enter" {
		t.Fatalf("PIN actions = %q events=%v", actions, rec.events)
	}

	// Text mode D-pad repeats after the first delay, and A accepts.
	rec.events = nil
	s.ShowKeyboard("text")
	base := now.Add(1000 * time.Millisecond)
	s.handlePadSample(&pad.Sample{}, base)
	s.handlePadSample(padSample(pad.ButtonRight), base.Add(10*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonRight), base.Add(100*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonRight), base.Add(420*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, base.Add(450*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonSouth), base.Add(470*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, base.Add(490*time.Millisecond))
	actions = strings.Join(keyboardActions(rec), ",")
	if actions != "reset,right,right,accept" {
		t.Fatalf("text actions = %q", actions)
	}

	// Triggers zoom the window; the right stick moves it.
	rec.events = nil
	rec.kbResizes = nil
	rec.kbMoves = nil
	zoomSample := &pad.Sample{}
	zoomSample.Axes[pad.AxisRightTrigger] = 20000
	s.handlePadSample(zoomSample, base.Add(520*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, base.Add(540*time.Millisecond))
	if len(rec.kbResizes) != 1 || rec.kbResizes[0] != 1.1 {
		t.Fatalf("R2 zoom resizes = %v", rec.kbResizes)
	}
	moveSample := &pad.Sample{}
	moveSample.Axes[pad.AxisRightX] = 32767
	s.handlePadSample(moveSample, base.Add(560*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, base.Add(580*time.Millisecond))
	if len(rec.kbMoves) == 0 || rec.kbMoves[0][0] <= 0 {
		t.Fatalf("right stick moves = %v", rec.kbMoves)
	}
}

func TestPadDrivesMenuAndStatusPanels(t *testing.T) {
	s, rec := newOverlayShell(t)
	snapshot, _ := busyMacroGame()
	s.snapshotWindows = func() platform.Snapshot { return snapshot }
	focused := make(chan string, 2)
	s.focusWindow = func(handle string) bool {
		focused <- handle
		return true
	}
	now := time.Unix(20000, 0)

	// Guide card moves with the pad, confirms with A and closes with B.
	s.ToggleMenu()
	rec.events = nil
	s.handlePadSample(padSample(pad.ButtonDown), now)
	rec.mu.Lock()
	if len(rec.events) != 1 || rec.events[0] != "menu:nav" {
		rec.mu.Unlock()
		t.Fatalf("menu nav events = %v", rec.events)
	}
	rec.mu.Unlock()
	s.handlePadSample(&pad.Sample{}, now.Add(16*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonSouth), now.Add(32*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, now.Add(48*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonEast), now.Add(64*time.Millisecond))
	if rec.countEvents("menu:nav") != 2 {
		t.Fatalf("menu nav count = %d events=%v", rec.countEvents("menu:nav"), rec.events)
	}
	if s.MenuState()["open"] != false || rec.menuHidden != 1 {
		t.Fatalf("menu after B = %#v hidden=%d", s.MenuState(), rec.menuHidden)
	}
	select {
	case <-focused:
	case <-time.After(time.Second):
		t.Fatal("menu close did not focus the game")
	}
	s.handlePadSample(&pad.Sample{}, now.Add(80*time.Millisecond))

	// Quick controls focus controls with the pad and close with B.
	s.OpenStatus("notifications")
	rec.events = nil
	s.handlePadSample(padSample(pad.ButtonRight), now.Add(100*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, now.Add(116*time.Millisecond))
	s.handlePadSample(padSample(pad.ButtonSouth), now.Add(132*time.Millisecond))
	s.handlePadSample(&pad.Sample{}, now.Add(148*time.Millisecond))
	rec.mu.Lock()
	got := append([]string(nil), rec.events...)
	rec.mu.Unlock()
	if strings.Join(got, ",") != "status:nav=right,status:nav=accept" {
		t.Fatalf("status nav events = %v", got)
	}
	s.handlePadSample(padSample(pad.ButtonEast), now.Add(164*time.Millisecond))
	if s.statusIsOpen() || rec.statusHidden != 1 {
		t.Fatalf("status after B open=%v hidden=%d", s.statusIsOpen(), rec.statusHidden)
	}
}
