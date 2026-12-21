package pad

import (
	"log"
	"math"
	"sync"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

const (
	pointerTickMS        = 16
	pointerScrollUnits   = 6.0
	pointerScrollRise    = 0.22
	pointerScrollFall    = 0.4
	pointerScrollCoast   = 0.72
	pointerScrollReverse = 0.55
	pointerScrollMax     = 120
	triggerOn            = 0.5
	triggerRelease       = 0.08
	triggerMargin        = 0.1
	triggerRestMax       = 0.7
	triggerLearn         = 0.02
	fullscreenCheckMS    = 500
	touchpadPixels       = 900.0

	vkAlt   = 0x12
	vkLeft  = 0x25
	vkRight = 0x27
)

// PointerOptions connects the pointer mapping to the bridge, the injector
// and the launcher's own state. Nil callbacks are treated as false/empty.
type PointerOptions struct {
	Injector          platform.Injector
	Store             *PointerStore
	Read              func() *Sample
	LauncherOpen      func() bool
	KeyboardOpen      func() bool
	PanelOpen         func() bool
	OnLauncherNav     func(direction string)
	OnLauncherKind    func(direction string)
	IsBraveForeground func() bool
	IsFullscreen      func() bool
}

// PointerStep is what one sample asks the pointer mapping to do.
type PointerStep struct {
	Dx         int
	Dy         int
	ScrollX    float64
	ScrollY    float64
	LeftLevel  float64
	RightLevel float64
	Left       bool
	Right      bool
	Back       bool
	Forward    bool
}

type pointerTouch struct {
	x float32
	y float32
}

// Pointer is the desktop pointer and controller shortcut mapping ported from
// electron/pointer.js.
type Pointer struct {
	mu       sync.Mutex
	opts     PointerOptions
	settings PointerSettings
	running  bool
	stopCh   chan struct{}
	done     chan struct{}

	padOwned     bool
	leftDown     bool
	rightDown    bool
	triggerLeft  bool
	triggerRight bool
	triggerRestL float64
	triggerRestR float64
	triggerReady bool
	padName      string
	lastButtons  [ButtonCount]int
	touchpadPos  *pointerTouch
	scrollX      float64
	scrollY      float64
	scrollCarryX float64
	scrollCarryY float64
	fullscreenAt time.Time
	fullscreen   bool
	failure      string
	now          func() time.Time
}

// NewPointer creates a pointer mapping. Call Start to run its 16 ms ticker.
func NewPointer(opts PointerOptions) *Pointer {
	if opts.Store == nil {
		opts.Store = NewPointerStore("")
	}
	return &Pointer{opts: opts, settings: opts.Store.Get(), now: time.Now}
}

// Start checks the injector and starts the 16 ms mapping loop. When input
// injection is unavailable the failure is reported and the loop is not run.
func (p *Pointer) Start() map[string]any {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.running {
		return p.statusLocked()
	}
	p.settings = p.opts.Store.Get()
	if p.opts.Injector == nil {
		p.failure = "mouse and keyboard input unavailable: no input injector"
		return p.statusLocked()
	}
	if ok, reason := p.opts.Injector.Available(); !ok {
		p.failure = "mouse and keyboard input unavailable: " + reason
		return p.statusLocked()
	}
	p.failure = ""
	p.running = true
	p.stopCh = make(chan struct{})
	p.done = make(chan struct{})
	stop := p.stopCh
	done := p.done
	go func() {
		p.loop(stop)
		close(done)
	}()
	return p.statusLocked()
}

func (p *Pointer) loop(stop chan struct{}) {
	ticker := time.NewTicker(pointerTickMS * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-stop:
			return
		case <-ticker.C:
			p.tick()
		}
	}
}

// Stop ends the loop and lets go of any held button.
func (p *Pointer) Stop() {
	p.mu.Lock()
	if !p.running {
		p.mu.Unlock()
		return
	}
	p.running = false
	close(p.stopCh)
	done := p.done
	p.releaseLocked()
	p.mu.Unlock()
	if done != nil {
		<-done
	}
}

func (p *Pointer) statusLocked() map[string]any {
	return map[string]any{
		"running":  p.running,
		"failure":  p.failure,
		"padOwned": p.padOwned,
		"settings": p.settings,
	}
}

// Status returns running, failure, padOwned and settings.
func (p *Pointer) Status() map[string]any {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.statusLocked()
}

// Failure returns the last failure text, or "".
func (p *Pointer) Failure() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.failure
}

// ApplySettings applies cleaned settings to the next tick.
func (p *Pointer) ApplySettings(settings PointerSettings) {
	p.mu.Lock()
	p.settings = settings
	p.mu.Unlock()
}

// SetPadOwned puts the mapping aside while a pad owner has the controller.
// A held mouse button is let go first.
func (p *Pointer) SetPadOwned(on bool) {
	p.mu.Lock()
	if p.padOwned == on {
		p.mu.Unlock()
		return
	}
	p.padOwned = on
	if on {
		p.releaseLocked()
	}
	p.mu.Unlock()
}

func (p *Pointer) injectErrLocked(err error) bool {
	if err == nil {
		return false
	}
	if p.failure == "" {
		p.failure = err.Error()
		log.Printf("Pointer: %s", p.failure)
	}
	return true
}

func (p *Pointer) sendMoveLocked(dx, dy int) bool {
	if dx == 0 && dy == 0 {
		return false
	}
	return p.injectErrLocked(p.opts.Injector.MoveMouse(dx, dy))
}

func (p *Pointer) setButtonLocked(which string, wanted bool) bool {
	var field *bool
	down := true
	if which == "left" {
		field = &p.leftDown
	} else {
		field = &p.rightDown
	}
	if wanted == *field {
		return false
	}
	if !wanted {
		down = false
	}
	if err := p.opts.Injector.MouseButton(which, down); err != nil {
		if p.injectErrLocked(err) {
			return true
		}
	}
	*field = wanted
	return false
}

// releaseLocked lets go of anything held so turning the mapping off mid-drag
// never leaves a mouse button down.
func (p *Pointer) releaseLocked() {
	if p.failure == "" {
		p.setButtonLocked("left", false)
		p.setButtonLocked("right", false)
	} else {
		p.leftDown = false
		p.rightDown = false
	}
	p.triggerLeft = false
	p.triggerRight = false
	p.triggerReady = false
	p.lastButtons = [ButtonCount]int{}
	p.touchpadPos = nil
	p.scrollX = 0
	p.scrollY = 0
	p.scrollCarryX = 0
	p.scrollCarryY = 0
}

func shapedStick(axisX, axisY float64, deadzone, curve float64) (float64, float64) {
	x := axisX / 32767
	y := axisY / 32767
	magnitude := math.Hypot(x, y)
	if magnitude == 0 || magnitude <= deadzone {
		return 0, 0
	}
	travel := math.Min(1, (magnitude-deadzone)/math.Max(0.01, 1-deadzone))
	shaped := math.Pow(travel, curve)
	return (x / magnitude) * shaped, (y / magnitude) * shaped
}

// Plan turns one sample and settings into this tick's pointer intent. It is
// exported so tests and other input consumers can check the mapping.
func Plan(sample Sample, settings PointerSettings) PointerStep {
	deadzone := settings.Deadzone
	if deadzone == 0 {
		deadzone = 0.15
	}
	curve := settings.Curve
	if curve == 0 {
		curve = 1.3
	}
	leftX, leftY := shapedStick(float64(sample.Axes[AxisLeftX]), float64(sample.Axes[AxisLeftY]), deadzone, curve)
	rightX, rightY := shapedStick(float64(sample.Axes[AxisRightX]), float64(sample.Axes[AxisRightY]), deadzone, 1)
	leftLevel := math.Max(0, math.Min(1, float64(sample.Axes[AxisRightTrigger])/32767))
	rightLevel := math.Max(0, math.Min(1, float64(sample.Axes[AxisLeftTrigger])/32767))
	speed := float64(settings.Speed)
	scroll := float64(settings.Scroll)
	if scroll == 0 {
		scroll = pointerScrollUnits
	}
	return PointerStep{
		Dx:         int(math.Round(leftX * speed)),
		Dy:         int(math.Round(leftY * speed)),
		ScrollX:    rightX * scroll,
		ScrollY:    -rightY * scroll,
		LeftLevel:  leftLevel,
		RightLevel: rightLevel,
		Left:       leftLevel > triggerOn,
		Right:      rightLevel > triggerOn,
		Back:       sample.Buttons[ButtonL1] != 0,
		Forward:    sample.Buttons[ButtonR1] != 0,
	}
}

func triggerThreshold(rest float64) float64 {
	return math.Min(0.85, math.Max(triggerOn, rest+triggerMargin))
}

func triggerPressed(level, rest float64, held bool) bool {
	threshold := triggerThreshold(rest)
	if held {
		return level > math.Max(0, threshold-triggerRelease)
	}
	return level > threshold
}

func learnTrigger(rest, level float64, held bool) float64 {
	if held {
		return rest
	}
	sample := math.Min(level, triggerRestMax)
	return rest + (sample-rest)*triggerLearn
}

// EaseScroll is the wheel ramp from electron/pointer.js: spin up while the
// stick is held, coast a little when let go, stop on a reversal.
func EaseScroll(current, target, spin float64) float64 {
	if target == 0 {
		coasted := current * pointerScrollCoast
		if math.Abs(coasted) < 0.04 {
			return 0
		}
		return coasted
	}
	rise := spin
	if rise == 0 {
		rise = pointerScrollRise
	}
	rate := rise
	switch {
	case current*target < 0:
		rate = math.Min(1, rise*(pointerScrollReverse/pointerScrollRise))
	case math.Abs(target) > math.Abs(current):
		rate = rise
	default:
		rate = math.Min(1, rise*(pointerScrollFall/pointerScrollRise))
	}
	next := current + (target-current)*rate
	if math.Abs(next) < 0.02 {
		return 0
	}
	return next
}

func takeWheel(current, carry *float64) int {
	total := *current + *carry
	whole := math.Trunc(total)
	*carry = total - whole
	return clampInt(int(whole), -pointerScrollMax, pointerScrollMax)
}

func (p *Pointer) suppressedLocked(now time.Time) bool {
	if !p.fullscreenAt.IsZero() && now.Sub(p.fullscreenAt) < fullscreenCheckMS*time.Millisecond {
		return p.fullscreen
	}
	p.fullscreenAt = now
	launcher := false
	if p.opts.LauncherOpen != nil {
		launcher = p.opts.LauncherOpen()
	}
	fullscreen := false
	if !launcher && p.opts.IsFullscreen != nil {
		fullscreen = p.opts.IsFullscreen()
	}
	p.fullscreen = fullscreen
	return p.fullscreen
}

// touchpadStepLocked returns whether the touchpad click is held.
func (p *Pointer) touchpadStepLocked(sample *Sample) bool {
	touchpad := sample.Touchpad
	if touchpad == nil {
		p.touchpadPos = nil
		return false
	}
	click := touchpad.Click
	if !touchpad.Down {
		p.touchpadPos = nil
		return click
	}
	if p.touchpadPos != nil {
		dx := int(math.Round(float64(touchpad.X-p.touchpadPos.x) * touchpadPixels))
		dy := int(math.Round(float64(touchpad.Y-p.touchpadPos.y) * touchpadPixels))
		if dx != 0 || dy != 0 {
			p.sendMoveLocked(dx, dy)
		}
	}
	p.touchpadPos = &pointerTouch{x: touchpad.X, y: touchpad.Y}
	return click
}

// tick runs one 16 ms mapping pass.
func (p *Pointer) tick() {
	var read *Sample
	if p.opts.Read != nil {
		read = p.opts.Read()
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.failure != "" || (p.stopCh != nil && !p.running) {
		return
	}
	launcher := false
	if p.opts.LauncherOpen != nil {
		launcher = p.opts.LauncherOpen()
	}
	keyboardOpen := p.opts.KeyboardOpen != nil && p.opts.KeyboardOpen()
	panelOpen := p.opts.PanelOpen != nil && p.opts.PanelOpen()
	owned := p.padOwned && !launcher
	now := p.now()
	if !p.settings.Enabled || read == nil || keyboardOpen || panelOpen || owned || p.suppressedLocked(now) {
		p.releaseLocked()
		if read == nil {
			p.triggerReady = false
			p.padName = ""
		}
		return
	}
	sample := *read
	step := Plan(sample, p.settings)
	if p.sendMoveLocked(step.Dx, step.Dy) {
		return
	}
	p.scrollX = EaseScroll(p.scrollX, step.ScrollX, p.settings.Spin)
	p.scrollY = EaseScroll(p.scrollY, step.ScrollY, p.settings.Spin)
	wheelY := takeWheel(&p.scrollY, &p.scrollCarryY)
	wheelX := takeWheel(&p.scrollX, &p.scrollCarryX)
	if wheelY != 0 {
		if p.injectErrLocked(p.opts.Injector.Wheel(wheelY, false)) {
			return
		}
	}
	if wheelX != 0 {
		if p.injectErrLocked(p.opts.Injector.Wheel(wheelX, true)) {
			return
		}
	}

	if !p.triggerReady || p.padName != sample.Name {
		p.padName = sample.Name
		p.triggerRestL = math.Min(triggerRestMax, step.LeftLevel)
		p.triggerRestR = math.Min(triggerRestMax, step.RightLevel)
		p.triggerReady = true
	}
	leftTrigger := triggerPressed(step.LeftLevel, p.triggerRestL, p.triggerLeft)
	rightTrigger := triggerPressed(step.RightLevel, p.triggerRestR, p.triggerRight)
	p.triggerRestL = learnTrigger(p.triggerRestL, step.LeftLevel, leftTrigger)
	p.triggerRestR = learnTrigger(p.triggerRestR, step.RightLevel, rightTrigger)
	triggerStepLeft := leftTrigger && !p.triggerLeft
	triggerStepRight := rightTrigger && !p.triggerRight
	p.triggerLeft = leftTrigger
	p.triggerRight = rightTrigger

	faceLeft := sample.Buttons[ButtonSouth] != 0
	faceRight := sample.Buttons[ButtonEast] != 0
	touchpadClick := p.touchpadStepLocked(&sample)
	if p.setButtonLocked("left", faceLeft || touchpadClick) {
		return
	}
	if p.setButtonLocked("right", faceRight) {
		return
	}

	back := step.Back && p.lastButtons[ButtonL1] == 0
	forward := step.Forward && p.lastButtons[ButtonR1] == 0
	if launcher {
		if back && p.opts.OnLauncherNav != nil {
			p.opts.OnLauncherNav("left")
		}
		if forward && p.opts.OnLauncherNav != nil {
			p.opts.OnLauncherNav("right")
		}
		if triggerStepLeft && p.opts.OnLauncherKind != nil {
			p.opts.OnLauncherKind("right")
		}
		if triggerStepRight && p.opts.OnLauncherKind != nil {
			p.opts.OnLauncherKind("left")
		}
	} else if p.opts.IsBraveForeground != nil && p.opts.IsBraveForeground() {
		if back {
			p.injectErrLocked(p.opts.Injector.KeyPress(vkLeft, vkAlt))
		}
		if forward {
			p.injectErrLocked(p.opts.Injector.KeyPress(vkRight, vkAlt))
		}
	}
	p.lastButtons = sample.Buttons
}
