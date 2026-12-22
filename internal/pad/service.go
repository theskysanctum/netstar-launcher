package pad

import (
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

const (
	ownerWatchMS     = 700
	controllerPollMS = 16
)

// RuntimeCallbacks connects the pad service to the Wails shell and the OS.
type RuntimeCallbacks struct {
	Injector          platform.Injector
	VendorDir         string
	Windowed          bool
	EmitEvent         func(name string, data any)
	LauncherOpen      func() bool
	ToggleWindow      func()
	KeyboardOpen      func() bool
	PanelOpen         func() bool
	Fullscreen        func() bool
	IsBraveForeground func() bool
	Windows           func() platform.Snapshot
	// PlayerOpen reports whether the film player window has the pad; while
	// it is open the pad drives the film instead of the launcher.
	PlayerOpen   func() bool
	PlayerAction func(action string)
	PlayerClose  func()
	// OnGuide is called when the Guide button is pressed. The pad service
	// still emits shell:guide for pages that listen for it.
	OnGuide func()
	// PadSample is called with every controller sample read by the button
	// loop, for pad-driven overlays (guide card, quick controls, keyboard).
	PadSample func(sample *Sample, now time.Time)
	// ControllerChanged is called when a controller attaches or disconnects.
	ControllerChanged func()
}

// Service owns the runtime pad layer: the settings stores, guard, ownership
// state machine, bridge, feed, pointer mapping and phone input injection.
type Service struct {
	profileDir string

	PointerStore *PointerStore
	Leds         *LedStore
	Triggers     *TriggerStore
	Guard        *Guard
	Owner        *OwnerMachine

	mu        sync.Mutex
	callbacks RuntimeCallbacks
	started   bool
	stopCh    chan struct{}
	wg        sync.WaitGroup
	bridge    *Bridge
	feed      *Feed
	pointer   *Pointer
	injector  platform.Injector

	lastQuiet     bool
	lastBridgeOut bool
}

// NewService creates the pad service for a profile folder. Stores load from
// the folder lazily; the bridge and tickers start only on Start.
func NewService(profileDir string) *Service {
	return &Service{
		profileDir:   profileDir,
		PointerStore: NewPointerStore(profileDir),
		Leds:         NewLedStore(profileDir),
		Triggers:     NewTriggerStore(profileDir),
		Guard:        NewGuard(profileDir, platform.ResolveShortcut),
		Owner:        NewOwnerMachine(0),
	}
}

// SetEmulatorNames tells the owner machine which executable names belong to
// emulators.
func (s *Service) SetEmulatorNames(names []string) {
	s.Owner.SetEmulatorNames(names)
}

// SetSelfPID tells the owner machine this process's PID so its own windows
// are never taken for a game.
func (s *Service) SetSelfPID(pid int) {
	s.Owner.mu.Lock()
	s.Owner.selfPID = pid
	s.Owner.mu.Unlock()
}

func (s *Service) callbackWindows() platform.Snapshot {
	s.mu.Lock()
	fn := s.callbacks.Windows
	s.mu.Unlock()
	if fn != nil {
		return fn()
	}
	return platform.SnapshotWindows()
}

func (s *Service) callbackEmit(name string, data any) {
	s.mu.Lock()
	fn := s.callbacks.EmitEvent
	s.mu.Unlock()
	if fn != nil {
		fn(name, data)
	}
}

// Start loads the native libraries, starts the controller bridge, loopback
// feed, pointer mapping and the owner watch. It returns the starting status
// of each part for logs and tests.
func (s *Service) Start(callbacks RuntimeCallbacks) map[string]any {
	s.mu.Lock()
	if s.started {
		s.mu.Unlock()
		return map[string]any{"running": true}
	}
	if callbacks.Injector == nil {
		callbacks.Injector = platform.NewInjector()
	}
	if callbacks.Fullscreen == nil {
		callbacks.Fullscreen = platform.FullscreenAppInFront
	}
	if callbacks.IsBraveForeground == nil {
		callbacks.IsBraveForeground = defaultBraveForeground
	}
	s.callbacks = callbacks
	s.injector = callbacks.Injector
	s.Owner.mu.Lock()
	if s.Owner.selfPID == 0 {
		s.Owner.selfPID = currentPID()
	}
	s.Owner.mu.Unlock()

	bridge := NewBridge(s.profileDir, callbacks.VendorDir)
	bridge.mu.Lock()
	bridge.suspended = true // never plug the pad in before the owner watch decides
	bridge.mu.Unlock()
	bridge.SetOnController(func(key string) {
		if bridge.Status().Key != key {
			return
		}
		leds := s.Leds.Get(key)
		bridge.SetLeds(ledToMap(leds))
		triggers := s.Triggers.Get()
		bridge.SetTriggers(triggersToMap(triggers))
		if callbacks.ControllerChanged != nil {
			callbacks.ControllerChanged()
		}
	})
	bridge.SetOnDisconnect(func() {
		if callbacks.ControllerChanged != nil {
			callbacks.ControllerChanged()
		}
	})
	s.bridge = bridge
	feed := NewFeed(s.profileDir, bridge.FeedSample, bridge.PadFeedInfo)
	s.feed = feed
	pointer := NewPointer(PointerOptions{
		Injector: callbacks.Injector,
		Store:    s.PointerStore,
		Read:     bridge.Read,
		LauncherOpen: func() bool {
			return callbacks.LauncherOpen != nil && callbacks.LauncherOpen()
		},
		KeyboardOpen: func() bool {
			return callbacks.KeyboardOpen != nil && callbacks.KeyboardOpen()
		},
		PanelOpen: func() bool {
			return callbacks.PanelOpen != nil && callbacks.PanelOpen()
		},
		OnLauncherNav: func(direction string) {
			s.callbackEmit("shell:tab-step", direction)
		},
		OnLauncherKind: func(direction string) {
			s.callbackEmit("shell:kind-step", direction)
		},
		IsBraveForeground: callbacks.IsBraveForeground,
		IsFullscreen:      callbacks.Fullscreen,
	})
	s.pointer = pointer
	s.started = true
	s.stopCh = make(chan struct{})
	stop := s.stopCh
	s.lastQuiet = false
	s.lastBridgeOut = false
	s.mu.Unlock()

	bridgeStatus := bridge.Start()
	if bridgeStatus.Failure != "" {
		log.Printf("Controller bridge off: %s", bridgeStatus.Failure)
	} else {
		log.Printf("Controller bridge ready")
	}
	feedResult := feed.Start()
	pointerStatus := pointer.Start()
	if failure, _ := pointerStatus["failure"].(string); failure != "" {
		log.Printf("Controller pointer off: %s", failure)
	} else {
		log.Printf("Controller pointer ready")
	}
	log.Printf("Controller Start button ready")

	s.wg.Add(2)
	go s.watchLoop(stop)
	go s.buttonLoop(stop)
	s.watchOnce()

	return map[string]any{
		"bridge":  bridgeStatus,
		"feed":    feedResult,
		"pointer": pointerStatus,
	}
}

func currentPID() int { return processID() }

func defaultBraveForeground() bool {
	exe := platform.ForegroundExe()
	if exe == "" {
		return false
	}
	base := strings.ToLower(filepathBase(exe))
	base = strings.TrimSuffix(base, ".exe")
	return base == "brave" || strings.HasPrefix(base, "brave-") ||
		strings.HasPrefix(base, "brave.") || strings.HasPrefix(base, "brave ")
}

// Stop ends the watch, controller polling, pointer mapping, bridge and feed.
func (s *Service) Stop() {
	s.mu.Lock()
	if !s.started {
		s.mu.Unlock()
		return
	}
	s.started = false
	close(s.stopCh)
	bridge := s.bridge
	feed := s.feed
	pointer := s.pointer
	s.mu.Unlock()

	s.wg.Wait()
	if pointer != nil {
		pointer.Stop()
	}
	if bridge != nil {
		bridge.Stop()
	}
	if feed != nil {
		feed.Stop()
	}
}

func (s *Service) watchLoop(stop chan struct{}) {
	defer s.wg.Done()
	ticker := time.NewTicker(ownerWatchMS * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-stop:
			return
		case <-ticker.C:
			s.watchOnce()
		}
	}
}

// watchOnce runs one owner-state pass and asserts every output, so a pad that
// was lost to a driver hiccup gets its state back on the next pass.
func (s *Service) watchOnce() {
	s.mu.Lock()
	started := s.started
	bridge := s.bridge
	feed := s.feed
	pointer := s.pointer
	s.mu.Unlock()
	if !started {
		return
	}
	snapshot := s.callbackWindows()
	state := s.Owner.Evaluate(snapshot, s.Guard)

	if feed != nil {
		feed.SetPadOwner(state.FeedOwner)
	}
	s.mu.Lock()
	opened := state.Quiet != s.lastQuiet
	bridgeChanged := state.BridgeOut != s.lastBridgeOut
	if opened {
		s.lastQuiet = state.Quiet
	}
	if bridgeChanged {
		s.lastBridgeOut = state.BridgeOut
	}
	s.mu.Unlock()
	if bridgeChanged {
		if state.BridgeOut {
			log.Printf("Controller bridge: this game reads the controller itself, so the virtual pad is out")
		} else {
			log.Printf("Controller bridge: virtual pad back")
		}
	}
	if pointer != nil {
		pointer.SetPadOwned(state.Quiet)
	}
	if bridge != nil {
		bridge.SetBridgeSuspended(state.BridgeOut)
	}
	if opened && state.Quiet && state.BridgeOut && state.GameOpen {
		for _, delay := range []time.Duration{1500 * time.Millisecond, 4000 * time.Millisecond, 8000 * time.Millisecond} {
			time.AfterFunc(delay, func() {
				s.mu.Lock()
				started := s.started
				bridge := s.bridge
				s.mu.Unlock()
				if started && bridge != nil {
					bridge.Relight()
				}
			})
		}
	}
}

func (s *Service) buttonLoop(stop chan struct{}) {
	defer s.wg.Done()
	ticker := time.NewTicker(controllerPollMS * time.Millisecond)
	defer ticker.Stop()
	lastStart := false
	lastGuide := false
	var playerPad playerPadState
	for {
		select {
		case <-stop:
			return
		case <-ticker.C:
			s.mu.Lock()
			bridge := s.bridge
			callbacks := s.callbacks
			s.mu.Unlock()
			if bridge == nil {
				continue
			}
			sample := bridge.Read()
			now := time.Now()
			if callbacks.PlayerOpen != nil && callbacks.PlayerOpen() {
				playerPad.step(sample, now, callbacks.PlayerAction, callbacks.PlayerClose)
				lastStart = false
				lastGuide = false
				continue
			}
			playerPad = playerPadState{}
			if sample == nil {
				if callbacks.PadSample != nil {
					callbacks.PadSample(nil, now)
				}
				lastStart = false
				lastGuide = false
				continue
			}
			if callbacks.PadSample != nil {
				callbacks.PadSample(sample, now)
			}
			guide := sample.Buttons[ButtonGuide] != 0
			if guide && !lastGuide {
				if callbacks.OnGuide != nil {
					callbacks.OnGuide()
				}
				if callbacks.EmitEvent != nil {
					callbacks.EmitEvent("shell:guide", nil)
				}
			}
			lastGuide = guide
			start := sample.Buttons[ButtonStart] != 0
			if start && !lastStart && callbacks.ToggleWindow != nil {
				open := callbacks.LauncherOpen != nil && callbacks.LauncherOpen()
				if open || callbacks.Windowed || callbacks.Fullscreen == nil || !callbacks.Fullscreen() {
					callbacks.ToggleWindow()
				}
			}
			lastStart = start
		}
	}
}

// Pointer returns the cleaned pointer settings.
func (s *Service) Pointer() PointerSettings {
	return s.PointerStore.Get()
}

// SetPointer saves the merged pointer settings and applies them at once.
func (s *Service) SetPointer(input map[string]any) PointerSettings {
	next := s.PointerStore.Set(input)
	s.mu.Lock()
	pointer := s.pointer
	s.mu.Unlock()
	if pointer != nil {
		pointer.ApplySettings(next)
	}
	return next
}

func (s *Service) controllerKey() string {
	s.mu.Lock()
	bridge := s.bridge
	s.mu.Unlock()
	if bridge == nil {
		return ""
	}
	return bridge.Status().Key
}

// Leds returns the saved lights for the current controller, or the fallback.
func (s *Service) LedsFor(key string) Leds { return s.Leds.Get(key) }

// CurrentLeds returns the saved lights for the connected controller.
func (s *Service) CurrentLeds() Leds { return s.Leds.Get(s.controllerKey()) }

// SetLeds saves the lights for the current controller and applies them.
func (s *Service) SetLeds(input map[string]any) Leds {
	key := s.controllerKey()
	saved := s.Leds.Set(input, key)
	s.mu.Lock()
	bridge := s.bridge
	s.mu.Unlock()
	if bridge != nil && bridge.Status().Key == key {
		bridge.SetLeds(ledToMap(saved))
	}
	return saved
}

// LedCaps reports whether the pad mirrors its player dots.
func (s *Service) LedCaps() map[string]any {
	s.mu.Lock()
	bridge := s.bridge
	s.mu.Unlock()
	if bridge == nil {
		return map[string]any{"mirrored": false}
	}
	return bridge.LedCaps()
}

// CurrentTriggers returns the saved trigger presets.
func (s *Service) CurrentTriggers() Triggers { return s.Triggers.Get() }

// SetTriggers saves both trigger presets and applies them.
func (s *Service) SetTriggers(input map[string]any) Triggers {
	saved := s.Triggers.Set(input)
	s.mu.Lock()
	bridge := s.bridge
	s.mu.Unlock()
	if bridge != nil {
		bridge.SetTriggers(triggersToMap(saved))
	}
	return saved
}

// Controller returns the bridge status.
func (s *Service) Controller() ControllerStatus {
	s.mu.Lock()
	bridge := s.bridge
	s.mu.Unlock()
	if bridge == nil {
		return ControllerStatus{}
	}
	return bridge.Status()
}

// Batteries returns the controller charge readings.
func (s *Service) Batteries() []Battery {
	s.mu.Lock()
	bridge := s.bridge
	s.mu.Unlock()
	if bridge == nil {
		return []Battery{}
	}
	return bridge.Batteries()
}

// ReadSample returns the latest controller reading, or nil when the bridge is off.
func (s *Service) ReadSample() *Sample {
	s.mu.Lock()
	bridge := s.bridge
	s.mu.Unlock()
	if bridge == nil {
		return nil
	}
	return bridge.Read()
}

// SetInjector replaces the input injector, mainly for tests that must not
// send input to the desktop.
func (s *Service) SetInjector(injector platform.Injector) {
	s.mu.Lock()
	s.injector = injector
	s.mu.Unlock()
}

// PhonePad sends one phone pad state to the virtual pad.
func (s *Service) PhonePad(state map[string]any) map[string]any {
	s.mu.Lock()
	bridge := s.bridge
	s.mu.Unlock()
	if bridge == nil {
		return map[string]any{"ok": false, "error": "The controller bridge is not running."}
	}
	return bridge.PhonePad(state)
}

// OwnPadIndex returns the bridge pad's place in RetroArch's controller list.
func (s *Service) OwnPadIndex() int {
	s.mu.Lock()
	bridge := s.bridge
	s.mu.Unlock()
	if bridge == nil {
		return 1
	}
	return bridge.OwnPadIndex()
}

// ArmGuard starts watching for a guarded PC game's windows.
func (s *Service) ArmGuard(label, target string) { s.Guard.Arm(label, target) }

// CancelGuard removes the most recent guard after a failed launch.
func (s *Service) CancelGuard() { s.Guard.Cancel() }

// ForgetGuard removes a game from the guard and releases its windows.
func (s *Service) ForgetGuard(target string) { s.Guard.Forget(target) }

// InjectPhone sends a phone gesture through the OS input injector.
func (s *Service) InjectPhone(kind string, data map[string]any) error {
	s.mu.Lock()
	injector := s.injector
	s.mu.Unlock()
	if injector == nil {
		injector = platform.NewInjector()
		s.mu.Lock()
		s.injector = injector
		s.mu.Unlock()
	}
	if ok, reason := injector.Available(); !ok {
		return errors.New(reason)
	}
	if data == nil {
		data = map[string]any{}
	}
	switch kind {
	case "move":
		dx, _ := intValue(data["dx"])
		dy, _ := intValue(data["dy"])
		return injector.MoveMouse(dx, dy)
	case "mouse":
		button := stringValue(data["button"], "left")
		down, _ := data["down"].(bool)
		return injector.MouseButton(button, down)
	case "click":
		button := stringValue(data["button"], "left")
		if err := injector.MouseButton(button, true); err != nil {
			return err
		}
		return injector.MouseButton(button, false)
	case "wheel":
		amount, _ := intValue(data["amount"])
		return injector.Wheel(amount, false)
	case "type":
		text := stringValue(data["text"], "")
		return injector.TypeText(text)
	case "key":
		vk, _ := intValue(data["vk"])
		return injector.KeyPress(vk)
	case "combo":
		vk, _ := intValue(data["vk"])
		var modifiers []int
		switch list := data["modifiers"].(type) {
		case []int:
			modifiers = append(modifiers, list...)
		case []any:
			for _, item := range list {
				if mod, ok := intValue(item); ok {
					modifiers = append(modifiers, mod)
				}
			}
		}
		return injector.KeyPress(vk, modifiers...)
	}
	return fmt.Errorf("unknown input kind %q", kind)
}

func stringValue(value any, fallback string) string {
	if text, ok := value.(string); ok && text != "" {
		return text
	}
	return fallback
}
