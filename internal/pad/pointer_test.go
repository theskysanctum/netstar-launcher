package pad

import (
	"errors"
	"fmt"
	"math"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeInjector struct {
	mu          sync.Mutex
	unavailable string
	available   bool
	moveErr     error
	clickErr    error
	moves       [][2]int
	buttons     []string
	wheels      []string
	texts       []string
	keys        []string
	access      int
}

func newFakeInjector() *fakeInjector {
	return &fakeInjector{available: true}
}

func (f *fakeInjector) Available() (bool, string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.unavailable != "" {
		return false, f.unavailable
	}
	return f.available, ""
}

func (f *fakeInjector) RequestAccess() bool {
	f.mu.Lock()
	f.access++
	f.mu.Unlock()
	return f.available
}

func (f *fakeInjector) MoveMouse(dx, dy int) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.moveErr != nil {
		return f.moveErr
	}
	f.moves = append(f.moves, [2]int{dx, dy})
	return nil
}

func (f *fakeInjector) MouseButton(button string, down bool) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.clickErr != nil {
		return f.clickErr
	}
	state := "up"
	if down {
		state = "down"
	}
	f.buttons = append(f.buttons, button+":"+state)
	return nil
}

func (f *fakeInjector) Wheel(amount int, horizontal bool) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	axis := "v"
	if horizontal {
		axis = "h"
	}
	f.wheels = append(f.wheels, fmt.Sprintf("%s:%d", axis, amount))
	return nil
}

func (f *fakeInjector) TypeText(text string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.texts = append(f.texts, text)
	return nil
}

func (f *fakeInjector) KeyPress(vk int, modifiers ...int) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.keys = append(f.keys, fmt.Sprintf("%d:%v", vk, modifiers))
	return nil
}

func (f *fakeInjector) snapshot() (moves [][2]int, buttons, wheels, texts, keys []string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([][2]int(nil), f.moves...), append([]string(nil), f.buttons...), append([]string(nil), f.wheels...), append([]string(nil), f.texts...), append([]string(nil), f.keys...)
}

type pointerRig struct {
	pointer    *Pointer
	injector   *fakeInjector
	read       *Sample
	launcher   bool
	keyboard   bool
	panel      bool
	brave      bool
	fullscreen bool
	nav        []string
	kinds      []string
	now        time.Time
}

func newPointerRig(t *testing.T) *pointerRig {
	t.Helper()
	rig := &pointerRig{
		injector: newFakeInjector(),
		now:      time.Unix(10000, 0),
	}
	store := NewPointerStore(t.TempDir())
	opts := PointerOptions{
		Injector: rig.injector,
		Store:    store,
		Read: func() *Sample {
			return rig.read
		},
		LauncherOpen:      func() bool { return rig.launcher },
		KeyboardOpen:      func() bool { return rig.keyboard },
		PanelOpen:         func() bool { return rig.panel },
		OnLauncherNav:     func(direction string) { rig.nav = append(rig.nav, direction) },
		OnLauncherKind:    func(direction string) { rig.kinds = append(rig.kinds, direction) },
		IsBraveForeground: func() bool { return rig.brave },
		IsFullscreen:      func() bool { return rig.fullscreen },
	}
	rig.pointer = NewPointer(opts)
	rig.pointer.now = func() time.Time { return rig.now }
	return rig
}

func TestPlanSticksScrollAndTriggers(t *testing.T) {
	settings := DefaultPointer
	var sample Sample
	step := Plan(sample, settings)
	if step.Dx != 0 || step.Dy != 0 || step.ScrollX != 0 || step.ScrollY != 0 || step.Left || step.Right || step.Back || step.Forward {
		t.Fatalf("neutral step = %#v", step)
	}
	// Inside the radial dead zone there is no movement.
	sample.Axes[AxisLeftX] = 4000
	sample.Axes[AxisLeftY] = 4000
	if step = Plan(sample, settings); step.Dx != 0 || step.Dy != 0 {
		t.Fatalf("deadzone step = %#v", step)
	}
	// Full deflection moves by the configured speed; the response curve scales partial travel.
	sample.Axes[AxisLeftX] = 32767
	sample.Axes[AxisLeftY] = 0
	step = Plan(sample, settings)
	if step.Dx != 18 || step.Dy != 0 {
		t.Fatalf("full stick step = %#v", step)
	}
	sample.Axes[AxisLeftX] = 0
	sample.Axes[AxisLeftY] = 32767 // down
	step = Plan(sample, settings)
	if step.Dx != 0 || step.Dy != 18 {
		t.Fatalf("down stick step = %#v", step)
	}
	// The right stick scrolls; pushed right scrolls right and pushed down scrolls down (negative).
	sample = Sample{}
	sample.Axes[AxisRightX] = 32767
	step = Plan(sample, settings)
	if step.ScrollX != 6 || step.ScrollY != 0 {
		t.Fatalf("right scroll = %#v", step)
	}
	sample = Sample{}
	sample.Axes[AxisRightY] = 32767
	step = Plan(sample, settings)
	if step.ScrollX != 0 || step.ScrollY != -6 {
		t.Fatalf("down scroll = %#v", step)
	}
	// R2 is the left mouse trigger and L2 the right one.
	sample = Sample{}
	sample.Axes[AxisRightTrigger] = 32767
	sample.Axes[AxisLeftTrigger] = 16383 // just under half travel
	step = Plan(sample, settings)
	if step.LeftLevel != 1 || step.RightLevel > 0.5 || !step.Left || step.Right {
		t.Fatalf("trigger levels = %#v", step)
	}
	sample = Sample{}
	sample.Buttons[ButtonL1] = 1
	sample.Buttons[ButtonR1] = 1
	step = Plan(sample, settings)
	if !step.Back || !step.Forward {
		t.Fatalf("shoulders = %#v", step)
	}
	// Zero settings fall back to the stock dead zone, curve and scroll units.
	custom := PointerSettings{Speed: 18}
	sample = Sample{}
	sample.Axes[AxisLeftX] = 32767
	sample.Axes[AxisRightX] = 32767
	step = Plan(sample, custom)
	if step.Dx != 18 || step.ScrollX != 6 {
		t.Fatalf("fallback settings step = %#v", step)
	}
	// A larger dead zone blocks the same partial stick.
	sample = Sample{}
	sample.Axes[AxisLeftX] = 8000
	step = Plan(sample, PointerSettings{Speed: 18, Deadzone: 0.4, Curve: 1, Scroll: 6})
	if step.Dx != 0 {
		t.Fatalf("custom deadzone step = %#v", step)
	}
}

func TestEaseScrollWheelAndTriggers(t *testing.T) {
	// Spin up, ease off, coast and stop.
	if got := EaseScroll(0, 6, 0.22); got != 1.32 {
		t.Fatalf("rise = %v", got)
	}
	if got := EaseScroll(6, 3, 0.22); got < 4.79 || got > 4.81 {
		t.Fatalf("fall = %v", got)
	}
	if got := EaseScroll(6, -6, 0.22); got < -0.61 || got > -0.59 {
		t.Fatalf("reverse = %v", got)
	}
	if got := EaseScroll(0.01, 0, 0.22); got != 0 {
		t.Fatalf("coast stop = %v", got)
	}
	if got := EaseScroll(0.1, 0, 0.22); got != 0.072 {
		t.Fatalf("coast = %v", got)
	}
	if got := EaseScroll(0.3, 6, 0); got != 0.3+(6-0.3)*0.22 {
		t.Fatalf("default spin = %v", got)
	}

	scroll, carry := 6.8, 0.4
	if got := takeWheel(&scroll, &carry); got != 7 || carry < 0.19 || carry > 0.21 {
		t.Fatalf("takeWheel = %d carry=%v", got, carry)
	}
	scroll, carry = 500, 0
	if got := takeWheel(&scroll, &carry); got != 120 {
		t.Fatalf("takeWheel clamp = %d", got)
	}
	scroll, carry = -500, 0
	if got := takeWheel(&scroll, &carry); got != -120 {
		t.Fatalf("takeWheel negative clamp = %d", got)
	}

	if got := triggerThreshold(0); got != 0.5 {
		t.Fatalf("threshold rest 0 = %v", got)
	}
	if got := triggerThreshold(0.7); math.Abs(got-0.8) > 1e-9 {
		t.Fatalf("threshold rest .7 = %v", got)
	}
	if got := triggerThreshold(0.9); got != 0.85 {
		t.Fatalf("threshold cap = %v", got)
	}
	if !triggerPressed(0.6, 0, false) || triggerPressed(0.5, 0, false) {
		t.Fatal("trigger press threshold")
	}
	if !triggerPressed(0.43, 0, true) || triggerPressed(0.41, 0, true) {
		// held threshold is .5-.08=.42; .43 > .42, .41 is not.
		t.Fatal("trigger release hysteresis")
	}
	if got := learnTrigger(0.1, 0.9, true); got != 0.1 {
		t.Fatalf("learn while held = %v", got)
	}
	if got := learnTrigger(0.1, 0.9, false); got < 0.111 || got > 0.113 {
		t.Fatalf("learn sample = %v", got)
	}
}

func TestPointerMovementButtonsAndRelease(t *testing.T) {
	rig := newPointerRig(t)
	rig.read = &Sample{}
	rig.read.Axes[AxisLeftX] = 32767
	rig.pointer.tick()
	moves, buttons, _, _, _ := rig.injector.snapshot()
	if !reflect.DeepEqual(moves, [][2]int{{18, 0}}) || len(buttons) != 0 {
		t.Fatalf("move tick: moves=%v buttons=%v", moves, buttons)
	}

	// Face buttons hold the mouse buttons while held.
	rig.read = &Sample{}
	rig.read.Buttons[ButtonSouth] = 1
	rig.pointer.tick()
	_, buttons, _, _, _ = rig.injector.snapshot()
	if !reflect.DeepEqual(buttons, []string{"left:down"}) {
		t.Fatalf("left hold = %v", buttons)
	}
	rig.read.Buttons[ButtonSouth] = 0
	rig.pointer.tick()
	_, buttons, _, _, _ = rig.injector.snapshot()
	if !reflect.DeepEqual(buttons, []string{"left:down", "left:up"}) {
		t.Fatalf("left release = %v", buttons)
	}

	rig.read = &Sample{}
	rig.read.Buttons[ButtonEast] = 1
	rig.pointer.tick()
	rig.read.Buttons[ButtonEast] = 0
	rig.pointer.tick()
	_, buttons, _, _, _ = rig.injector.snapshot()
	want := []string{"left:down", "left:up", "right:down", "right:up"}
	if !reflect.DeepEqual(buttons, want) {
		t.Fatalf("right hold = %v, want %v", buttons, want)
	}

	// Triggers are not mouse buttons; outside the launcher they have no click action.
	rig = newPointerRig(t)
	rig.read = &Sample{}
	rig.read.Axes[AxisRightTrigger] = 32767
	rig.read.Axes[AxisLeftTrigger] = 32767
	rig.pointer.tick()
	_, buttons, _, _, _ = rig.injector.snapshot()
	if len(buttons) != 0 {
		t.Fatalf("triggers pressed mouse buttons: %v", buttons)
	}
	if len(rig.kinds) != 0 {
		t.Fatalf("triggers stepped kinds outside the launcher: %v", rig.kinds)
	}

	// In the launcher, trigger steps use hysteresis: a noisy release does not step again.
	rig = newPointerRig(t)
	rig.launcher = true
	rig.read = &Sample{}
	rig.read.Axes[AxisRightTrigger] = 32767
	rig.pointer.tick()
	rig.pointer.tick()
	if !reflect.DeepEqual(rig.kinds, []string{"right"}) {
		t.Fatalf("kind press = %v", rig.kinds)
	}
	rig.read.Axes[AxisRightTrigger] = 26000 // still above the release threshold
	rig.pointer.tick()
	rig.read.Axes[AxisRightTrigger] = 32767
	rig.pointer.tick()
	if !reflect.DeepEqual(rig.kinds, []string{"right"}) {
		t.Fatalf("noisy trigger stepped early: %v", rig.kinds)
	}
	rig.read.Axes[AxisRightTrigger] = 0
	rig.pointer.tick()
	rig.read.Axes[AxisRightTrigger] = 32767
	rig.pointer.tick()
	if !reflect.DeepEqual(rig.kinds, []string{"right", "right"}) {
		t.Fatalf("released trigger press = %v", rig.kinds)
	}
}

func TestPointerScrollAndTouchpad(t *testing.T) {
	rig := newPointerRig(t)
	rig.pointer.ApplySettings(PointerSettings{Enabled: true, Speed: 18, Deadzone: 0.15, Curve: 1.3, Scroll: 24, Spin: 1})
	rig.read = &Sample{}
	rig.read.Axes[AxisRightX] = 32767
	rig.pointer.tick()
	_, _, wheels, _, _ := rig.injector.snapshot()
	if !reflect.DeepEqual(wheels, []string{"h:24"}) {
		t.Fatalf("horizontal wheel = %v", wheels)
	}
	rig.read.Axes[AxisRightX] = 0
	rig.read.Axes[AxisRightY] = -32767 // up
	rig.pointer.tick()
	_, _, wheels, _, _ = rig.injector.snapshot()
	foundVertical := false
	for _, wheel := range wheels {
		if wheel == "v:24" {
			foundVertical = true
		}
	}
	if !foundVertical {
		t.Fatalf("vertical wheel = %v", wheels)
	}

	// Smooth scrolling accumulates carry until a whole notch exists.
	rig = newPointerRig(t)
	rig.pointer.ApplySettings(PointerSettings{Enabled: true, Speed: 18, Deadzone: 0.15, Curve: 1.3, Scroll: 6, Spin: 0.22})
	rig.read = &Sample{}
	rig.read.Axes[AxisRightY] = -32767 // up -> positive scroll
	for i := 0; i < 10; i++ {
		rig.pointer.tick()
	}
	_, _, wheels, _, _ = rig.injector.snapshot()
	if len(wheels) == 0 || !strings.HasPrefix(wheels[0], "v:") {
		t.Fatalf("ramped vertical wheels = %v", wheels)
	}

	// Touchpad drag moves the cursor and its click holds the left button.
	rig = newPointerRig(t)
	rig.read = &Sample{Touchpad: &Touchpad{Down: true, X: 0.1, Y: 0.1}}
	rig.pointer.tick()
	moves, buttons, _, _, _ := rig.injector.snapshot()
	if len(moves) != 0 || len(buttons) != 0 {
		t.Fatalf("first touch = moves=%v buttons=%v", moves, buttons)
	}
	rig.read = &Sample{Touchpad: &Touchpad{Down: true, X: 0.2, Y: 0.1, Click: true}}
	rig.pointer.tick()
	moves, buttons, _, _, _ = rig.injector.snapshot()
	if !reflect.DeepEqual(moves, [][2]int{{90, 0}}) {
		t.Fatalf("touch move = %v", moves)
	}
	if !reflect.DeepEqual(buttons, []string{"left:down"}) {
		t.Fatalf("touch click = %v", buttons)
	}
	// Lifting the finger keeps a held click until the click itself is released.
	rig.read = &Sample{Touchpad: &Touchpad{Down: false, Click: true}}
	rig.pointer.tick()
	_, buttons, _, _, _ = rig.injector.snapshot()
	if len(buttons) != 1 {
		t.Fatalf("touch click should stay held: %v", buttons)
	}
	rig.read = &Sample{Touchpad: &Touchpad{Down: false, Click: false}}
	rig.pointer.tick()
	_, buttons, _, _, _ = rig.injector.snapshot()
	if !reflect.DeepEqual(buttons, []string{"left:down", "left:up"}) {
		t.Fatalf("touch release = %v", buttons)
	}
}

func TestPointerLauncherNavigationAndBraveShortcuts(t *testing.T) {
	rig := newPointerRig(t)
	rig.launcher = true
	rig.read = &Sample{}
	rig.read.Buttons[ButtonL1] = 1
	rig.pointer.tick()
	rig.pointer.tick() // held: no second step
	if !reflect.DeepEqual(rig.nav, []string{"left"}) {
		t.Fatalf("L1 nav = %v", rig.nav)
	}
	rig.read.Buttons[ButtonL1] = 0
	rig.pointer.tick()
	rig.read.Buttons[ButtonR1] = 1
	rig.pointer.tick()
	if !reflect.DeepEqual(rig.nav, []string{"left", "right"}) {
		t.Fatalf("R1 nav = %v", rig.nav)
	}
	// R2 (right trigger) steps the kind chips right; L2 steps left.
	rig.read = &Sample{}
	rig.read.Axes[AxisRightTrigger] = 32767
	rig.pointer.tick()
	rig.pointer.tick()
	if !reflect.DeepEqual(rig.kinds, []string{"right"}) {
		t.Fatalf("R2 kind = %v", rig.kinds)
	}
	rig.read.Axes[AxisRightTrigger] = 0
	rig.pointer.tick()
	rig.read.Axes[AxisLeftTrigger] = 32767
	rig.pointer.tick()
	if !reflect.DeepEqual(rig.kinds, []string{"right", "left"}) {
		t.Fatalf("L2 kind = %v", rig.kinds)
	}

	// Outside the launcher, shoulders are Alt+Left / Alt+Right only while Brave is in front.
	rig = newPointerRig(t)
	rig.brave = true
	rig.read = &Sample{}
	rig.read.Buttons[ButtonL1] = 1
	rig.pointer.tick()
	rig.read.Buttons[ButtonL1] = 0
	rig.pointer.tick()
	rig.read.Buttons[ButtonR1] = 1
	rig.pointer.tick()
	_, _, _, _, keys := rig.injector.snapshot()
	if !reflect.DeepEqual(keys, []string{"37:[18]", "39:[18]"}) {
		t.Fatalf("brave shortcuts = %v", keys)
	}
	rig.brave = false
	rig.read.Buttons[ButtonR1] = 0
	rig.pointer.tick()
	rig.read.Buttons[ButtonL1] = 1
	rig.pointer.tick()
	_, _, _, _, keys = rig.injector.snapshot()
	if len(keys) != 2 {
		t.Fatalf("keys sent without Brave: %v", keys)
	}
}

func TestPointerSuppressionOwnershipAndFailure(t *testing.T) {
	// Pad owner puts the mapping aside and lets go of held buttons, except while
	// the launcher is open.
	rig := newPointerRig(t)
	rig.read = &Sample{}
	rig.read.Axes[AxisLeftX] = 32767
	rig.read.Buttons[ButtonSouth] = 1
	rig.pointer.tick()
	rig.pointer.SetPadOwned(true)
	_, buttons, _, _, _ := rig.injector.snapshot()
	if !reflect.DeepEqual(buttons, []string{"left:down", "left:up"}) {
		t.Fatalf("pad owner release = %v", buttons)
	}
	movesBefore, _, _, _, _ := rig.injector.snapshot()
	rig.pointer.tick()
	movesAfter, _, _, _, _ := rig.injector.snapshot()
	if len(movesAfter) != len(movesBefore) {
		t.Fatalf("pointer moved while pad owned: %v -> %v", movesBefore, movesAfter)
	}
	// Launcher open overrides the owner so the pad can drive the launcher.
	rig.launcher = true
	rig.pointer.tick()
	movesAfter, buttons, _, _, _ = rig.injector.snapshot()
	if len(movesAfter) != len(movesBefore)+1 || buttons[len(buttons)-1] != "left:down" {
		t.Fatalf("launcher over owner: moves=%v buttons=%v", movesAfter, buttons)
	}
	// Back to normal desktop with pad owned: held button released again.
	rig.launcher = false
	rig.pointer.SetPadOwned(false)
	rig.pointer.SetPadOwned(true)
	_, buttons, _, _, _ = rig.injector.snapshot()
	if buttons[len(buttons)-1] != "left:up" {
		t.Fatalf("owner transition did not release: %v", buttons)
	}

	// Keyboard and panel suppress the mapping and release held buttons.
	for _, mode := range []string{"keyboard", "panel"} {
		rig = newPointerRig(t)
		rig.read = &Sample{}
		rig.read.Axes[AxisLeftX] = 32767
		rig.read.Buttons[ButtonSouth] = 1
		rig.pointer.tick()
		if mode == "keyboard" {
			rig.keyboard = true
		} else {
			rig.panel = true
		}
		rig.pointer.tick()
		moves, buttons, _, _, _ := rig.injector.snapshot()
		if len(moves) != 1 || !reflect.DeepEqual(buttons, []string{"left:down", "left:up"}) {
			t.Fatalf("%s suppression: moves=%v buttons=%v", mode, moves, buttons)
		}
	}

	// Fullscreen suppression is checked at most every 500 ms.
	rig = newPointerRig(t)
	rig.fullscreen = true
	rig.read = &Sample{}
	rig.read.Axes[AxisLeftX] = 32767
	rig.pointer.tick()
	movesBefore, _, _, _, _ = rig.injector.snapshot()
	if len(movesBefore) != 0 {
		t.Fatalf("moved in fullscreen: %v", movesBefore)
	}
	rig.fullscreen = false
	rig.now = rig.now.Add(499 * time.Millisecond)
	rig.pointer.tick()
	movesAfter, _, _, _, _ = rig.injector.snapshot()
	if len(movesAfter) != 0 {
		t.Fatalf("fullscreen cache expired early: %v", movesAfter)
	}
	rig.now = rig.now.Add(2 * time.Millisecond)
	rig.pointer.tick()
	movesAfter, _, _, _, _ = rig.injector.snapshot()
	if len(movesAfter) != 1 {
		t.Fatalf("mapping did not resume after cache: %v", movesAfter)
	}

	// Disabled settings release held buttons and stop moving.
	rig = newPointerRig(t)
	rig.read = &Sample{}
	rig.read.Axes[AxisLeftX] = 32767
	rig.read.Buttons[ButtonSouth] = 1
	rig.pointer.tick()
	disabled := DefaultPointer
	disabled.Enabled = false
	rig.pointer.ApplySettings(disabled)
	rig.pointer.tick()
	disabledMoves, disabledButtons, _, _, _ := rig.injector.snapshot()
	if len(disabledMoves) != 1 || !reflect.DeepEqual(disabledButtons, []string{"left:down", "left:up"}) {
		t.Fatalf("disabled mapping: moves=%v buttons=%v", disabledMoves, disabledButtons)
	}

	// An injector error stops the mapping and records the reason.
	rig = newPointerRig(t)
	rig.injector.moveErr = errors.New("move blocked")
	rig.read = &Sample{}
	rig.read.Axes[AxisLeftX] = 32767
	rig.pointer.tick()
	status := rig.pointer.Status()
	if failure, _ := status["failure"].(string); failure != "move blocked" {
		t.Fatalf("status = %#v", status)
	}
	rig.injector.moveErr = nil
	rig.pointer.tick()
	stoppedMoves, _, _, _, _ := rig.injector.snapshot()
	if len(stoppedMoves) != 0 {
		t.Fatalf("pointer kept running after failure: %v", stoppedMoves)
	}
}

func TestPointerStartStopAndInjectorAvailability(t *testing.T) {
	rig := newPointerRig(t)
	rig.injector.unavailable = "Wayland session"
	status := rig.pointer.Start()
	if running, _ := status["running"].(bool); running {
		t.Fatalf("start should fail on Wayland: %#v", status)
	}
	if failure, _ := status["failure"].(string); !strings.Contains(failure, "Wayland session") {
		t.Fatalf("failure = %#v", status["failure"])
	}
	rig.injector.unavailable = ""
	status = rig.pointer.Start()
	if running, _ := status["running"].(bool); !running {
		t.Fatalf("start failed: %#v", status)
	}
	again := rig.pointer.Start()
	if running, _ := again["running"].(bool); !running {
		t.Fatalf("second start = %#v", again)
	}
	rig.pointer.SetPadOwned(true)
	rig.pointer.Stop()
	status = rig.pointer.Status()
	if running, _ := status["running"].(bool); running {
		t.Fatalf("still running after Stop: %#v", status)
	}
	rig.pointer.Stop()
	// A stopped pointer can start again.
	if status = rig.pointer.Start(); status["running"] != true {
		t.Fatalf("restart = %#v", status)
	}
	rig.pointer.Stop()

	// A missing injector is reported, not panicked on.
	p := NewPointer(PointerOptions{Store: NewPointerStore(t.TempDir())})
	status = p.Start()
	if running, _ := status["running"].(bool); running || !strings.Contains(status["failure"].(string), "no input injector") {
		t.Fatalf("nil injector start = %#v", status)
	}
}
