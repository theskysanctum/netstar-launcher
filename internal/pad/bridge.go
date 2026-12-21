package pad

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unsafe"
)

// Controller bridge constants, matching electron/gamepad.js.
const (
	sdlInitGamepad     = 0x2000
	vigemOK            = 0x20000000
	connectionWired    = 1
	bridgePollMS       = 8
	bridgeRescanMS     = 1000
	bridgeRefreshAfter = 1000 * time.Millisecond
	bridgeRefreshEvery = 3000 * time.Millisecond
	bridgeSnapshotMS   = 5000 * time.Millisecond
	bridgePhoneRelease = 1500 * time.Millisecond
	bridgeMaxPads      = 4
)

var (
	ledDelaysMS  = []time.Duration{500 * time.Millisecond, 2500 * time.Millisecond}
	dualsenseIDs = [][2]uint16{{0x054c, 0x0ce6}, {0x054c, 0x0df2}}
	powerStates  = []string{"unknown", "discharging", "wired", "charging", "full"}
)

// Bridge is the Go port of electron/gamepad.js: SDL3 reads the real
// controller, ViGEm exposes a virtual Xbox 360 pad on Windows, and HID writes
// DualSense lights and trigger effects through "secret" output reports.
type Bridge struct {
	profileDir string
	vendorDir  string

	mu            sync.Mutex
	api           *nativeAPI
	client        unsafe.Pointer
	target        unsafe.Pointer
	gamepad       unsafe.Pointer
	gamepadID     int32
	hasGamepadID  bool
	guid          string
	name          string
	key           string
	wired         bool
	nintendo      bool
	padType       int
	leds          Leds
	triggers      Triggers
	btSeq         int
	onController  func(key string)
	onDisconnect  func()
	ours          map[int32]bool
	snapshot      map[int32]bool
	snapshotUntil time.Time
	last          *Report
	timer         *time.Timer
	stopCh        chan struct{}
	nextScan      time.Time
	lostAt        time.Time
	refreshedAt   time.Time
	waiting       bool
	started       bool
	suspended     bool
	phoneTimer    *time.Timer
	failure       string
}

// NewBridge returns a controller bridge for profileDir. vendorDir is the
// folder holding SDL3/ViGEm/hidapi on Windows, or the preferred library folder
// on Linux and macOS; when empty the usual locations are searched.
func NewBridge(profileDir, vendorDir string) *Bridge {
	return &Bridge{
		profileDir: profileDir,
		vendorDir:  vendorDir,
		leds:       DefaultLeds,
		triggers:   DefaultTriggers,
		ours:       map[int32]bool{},
	}
}

func findVendorDir(explicit string) string {
	if strings.TrimSpace(explicit) != "" {
		return explicit
	}
	if env := strings.TrimSpace(os.Getenv("NETSTAR_VENDOR")); env != "" {
		return env
	}
	var candidates []string
	if cwd, err := os.Getwd(); err == nil {
		candidates = append(candidates, filepath.Join(cwd, "vendor"))
	}
	if exe, err := os.Executable(); err == nil {
		dir := filepath.Dir(exe)
		candidates = append(candidates,
			filepath.Join(dir, "vendor"),
			filepath.Join(dir, "..", "vendor"),
			filepath.Join(dir, "..", "..", "vendor"),
		)
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && info.IsDir() {
			return candidate
		}
	}
	return ""
}

// SetOnController registers the callback fired with the controller key when a
// different pad is picked.
func (b *Bridge) SetOnController(callback func(key string)) {
	b.mu.Lock()
	b.onController = callback
	b.mu.Unlock()
}

// SetOnDisconnect registers the callback fired once when the pad in use goes
// away.
func (b *Bridge) SetOnDisconnect(callback func()) {
	b.mu.Lock()
	b.onDisconnect = callback
	b.mu.Unlock()
}

// Start loads the native libraries, starts SDL and (on Windows) connects to
// ViGEmBus. On failure it returns the failure text in the status.
func (b *Bridge) Start() ControllerStatus {
	b.mu.Lock()
	if b.started {
		status := b.statusLocked()
		b.mu.Unlock()
		return status
	}
	b.mu.Unlock()

	vendor := findVendorDir(b.vendorDir)
	api, err := newNativeAPI(vendor)
	if err != nil {
		b.setFailure("controller libraries unavailable: " + err.Error())
		return b.Status()
	}
	api.sdlSetHint("SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS", "1")
	api.sdlSetHint("SDL_JOYSTICK_HIDAPI_SWITCH2", "1")
	api.sdlSetHint("SDL_JOYSTICK_HIDAPI_JOY_CONS", "1")
	api.sdlSetHint("SDL_JOYSTICK_HIDAPI_COMBINE_JOY_CONS", "1")
	api.sdlSetHint("SDL_JOYSTICK_HIDAPI_PS5_PLAYER_LED", "0")
	api.sdlSetHint("SDL_JOYSTICK_HIDAPI_SWITCH_PLAYER_LED", "0")
	if api.sdlInit(sdlInitGamepad) == 0 {
		b.setFailure("SDL3 could not start")
		return b.Status()
	}
	mappings := filepath.Join(vendor, "GameControllerDB", "gamecontrollerdb.txt")
	if info, err := os.Stat(mappings); err == nil && !info.IsDir() {
		if count := api.sdlAddMappings(mappings); count > 0 {
			log.Printf("Controller: loaded %d extra gamepad mappings", count)
		}
	}
	var client unsafe.Pointer
	if virtualPadSupported() {
		client = api.vigemAlloc()
		connected := ^uint32(0)
		if client != nil {
			connected = api.vigemConnect(client)
		}
		if client == nil || connected != vigemOK {
			if client != nil {
				api.vigemDisconnect(client)
				api.vigemFree(client)
			}
			api.sdlQuit()
			b.setFailure(fmt.Sprintf("ViGEmBus is not available (0x%x)", connected))
			return b.Status()
		}
	}

	b.mu.Lock()
	b.api = api
	b.vendorDir = vendor
	b.client = client
	b.started = true
	b.nextScan = time.Time{}
	b.stopCh = make(chan struct{})
	b.ours = map[int32]bool{}
	b.snapshot = nil
	b.last = nil
	stop := b.stopCh
	b.mu.Unlock()
	go b.loop(stop)
	return b.Status()
}

func (b *Bridge) setFailure(failure string) {
	b.mu.Lock()
	b.failure = failure
	b.mu.Unlock()
}

func (b *Bridge) loop(stop chan struct{}) {
	ticker := time.NewTicker(bridgePollMS * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-stop:
			return
		case <-ticker.C:
			b.tick()
		}
	}
}

// Stop clears the trigger effects, removes the virtual pad, closes SDL and
// disconnects from ViGEm. It leaves the failure text alone, as the JavaScript
// bridge does.
func (b *Bridge) Stop() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.stopLocked()
}

func (b *Bridge) stopLocked() {
	if b.stopCh != nil {
		select {
		case <-b.stopCh:
		default:
			close(b.stopCh)
		}
		b.stopCh = nil
	}
	if b.phoneTimer != nil {
		b.phoneTimer.Stop()
		b.phoneTimer = nil
	}
	if b.api != nil && b.gamepad != nil {
		b.clearTriggersLocked()
	}
	b.detachTargetLocked()
	b.closeGamepadLocked()
	if b.api != nil {
		if b.client != nil {
			b.api.vigemDisconnect(b.client)
			b.api.vigemFree(b.client)
		}
		b.api.sdlQuit()
	}
	b.client = nil
	b.api = nil
	b.started = false
	b.suspended = false
	b.ours = map[int32]bool{}
	b.snapshot = nil
	b.last = nil
}

// Status returns the current bridge state.
func (b *Bridge) Status() ControllerStatus {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.statusLocked()
}

func (b *Bridge) statusLocked() ControllerStatus {
	transport := ""
	if b.gamepad != nil {
		if b.wired {
			transport = "USB"
		} else {
			transport = "Bluetooth"
		}
	}
	connected := false
	if b.gamepad != nil && b.api != nil {
		connected = b.api.sdlGetGamepadConnectionState(b.gamepad) != 0
	}
	return ControllerStatus{
		Running:    b.started,
		Pad:        b.target != nil,
		Suspended:  b.suspended,
		Controller: b.name,
		Key:        b.key,
		GUID:       b.guid,
		Transport:  transport,
		Nintendo:   b.nintendo,
		Connected:  connected,
		Attached:   b.gamepad != nil,
		Phone:      b.phoneTimer != nil,
		Failure:    b.failure,
	}
}

// PhoneHolding reports whether the phone currently holds the virtual pad.
func (b *Bridge) PhoneHolding() bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.phoneTimer != nil
}

// Read returns the current controller sample for the pointer mapping, or nil
// when no controller is attached.
func (b *Bridge) Read() *Sample {
	b.mu.Lock()
	defer b.mu.Unlock()
	if !b.started || b.api == nil || b.gamepad == nil {
		return nil
	}
	b.api.sdlUpdateJoysticks()
	sample := b.readSampleLocked()
	sample.Name = b.name
	sample.Wired = b.wired
	sample.Nintendo = b.nintendo
	return &sample
}

// FeedSample returns the current sample, controller name and GUID for the
// loopback feed.
func (b *Bridge) FeedSample() (*Sample, string, string) {
	sample := b.Read()
	b.mu.Lock()
	guid := b.guid
	name := b.name
	b.mu.Unlock()
	return sample, name, guid
}

// PadFeedInfo returns the controller name and GUID published in
// pad-feed.json.
func (b *Bridge) PadFeedInfo() (string, string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.name, b.guid
}

func (b *Bridge) readSampleLocked() Sample {
	api := b.api
	gamepad := b.gamepad
	var sample Sample
	for index := 0; index < ButtonCount; index++ {
		if api.sdlGetGamepadButton(gamepad, int32(index)) != 0 {
			sample.Buttons[index] = 1
		}
	}
	sample.Axes = [AxisCount]int16{
		api.sdlGetGamepadAxis(gamepad, AxisLeftX),
		api.sdlGetGamepadAxis(gamepad, AxisLeftY),
		api.sdlGetGamepadAxis(gamepad, AxisRightX),
		api.sdlGetGamepadAxis(gamepad, AxisRightY),
		api.sdlGetGamepadAxis(gamepad, AxisLeftTrigger),
		api.sdlGetGamepadAxis(gamepad, AxisRightTrigger),
	}
	sample.Touchpad = b.readTouchpadLocked()
	return sample
}

func (b *Bridge) readTouchpadLocked() *Touchpad {
	api := b.api
	gamepad := b.gamepad
	if api.sdlGetNumGamepadTouchpads(gamepad) < 1 {
		return nil
	}
	click := api.sdlGetGamepadButton(gamepad, ButtonTouchpad) != 0
	var down uint8
	var x, y, pressure float32
	ok := api.sdlGetGamepadTouchpadFinger(gamepad, 0, 0, &down, &x, &y, &pressure)
	if ok == 0 {
		return &Touchpad{Down: false, X: 0, Y: 0, Pressure: 0, Click: click}
	}
	return &Touchpad{Down: down != 0, X: x, Y: y, Pressure: pressure, Click: click}
}

type pickedGamepad struct {
	id     int32
	handle unsafe.Pointer
	wired  bool
	padTyp int
}

func (b *Bridge) pickGamepadLocked(ids []int32) *pickedGamepad {
	api := b.api
	opened := make([]*pickedGamepad, 0, len(ids))
	for _, id := range ids {
		if b.ours[id] {
			continue
		}
		handle := api.sdlOpenGamepad(id)
		if handle == nil {
			continue
		}
		opened = append(opened, &pickedGamepad{
			id:     id,
			handle: handle,
			wired:  api.sdlGetGamepadConnectionState(handle) == connectionWired,
			padTyp: int(api.sdlGetGamepadType(handle)),
		})
	}
	if len(opened) == 0 {
		return nil
	}
	var chosen *pickedGamepad
	for _, item := range opened {
		if item.wired && item.padTyp == 10 {
			chosen = item
			break
		}
	}
	if chosen == nil {
		for _, item := range opened {
			if item.wired {
				chosen = item
				break
			}
		}
	}
	if chosen == nil {
		for _, item := range opened {
			if item.padTyp == 10 {
				chosen = item
				break
			}
		}
	}
	if chosen == nil {
		chosen = opened[0]
	}
	for _, item := range opened {
		if item != chosen {
			api.sdlCloseGamepad(item.handle)
		}
	}
	return chosen
}

func (b *Bridge) closeGamepadLocked() {
	if b.api != nil && b.gamepad != nil {
		b.api.sdlCloseGamepad(b.gamepad)
	}
	b.gamepad = nil
	b.gamepadID = 0
	b.hasGamepadID = false
	b.name = ""
	b.key = ""
	b.guid = ""
	b.wired = false
	b.nintendo = false
	b.padType = 0
}

func (b *Bridge) learnOwnPadLocked(ids []int32, now time.Time) {
	if b.snapshot == nil {
		return
	}
	if now.After(b.snapshotUntil) {
		b.snapshot = nil
		return
	}
	fresh := make([]int32, 0)
	for _, id := range ids {
		if !b.snapshot[id] {
			fresh = append(fresh, id)
		}
	}
	if len(fresh) == 0 {
		return
	}
	b.snapshot = nil
	for _, id := range fresh {
		b.ours[id] = true
	}
	if b.hasGamepadID && b.ours[b.gamepadID] {
		b.closeGamepadLocked()
		b.detachTargetLocked()
	}
}

func (b *Bridge) attachTargetLocked(now time.Time) {
	if !virtualPadSupported() || b.api == nil || b.client == nil || b.target != nil {
		return
	}
	api := b.api
	target := api.vigemTargetX360Alloc()
	if target == nil {
		return
	}
	ids := api.gamepadIDs()
	snapshot := make(map[int32]bool, len(ids))
	for _, id := range ids {
		snapshot[id] = true
	}
	b.snapshot = snapshot
	b.snapshotUntil = now.Add(bridgeSnapshotMS)
	result := api.vigemTargetAdd(b.client, target)
	if result != vigemOK {
		api.vigemTargetFree(target)
		b.failure = fmt.Sprintf("could not plug in the virtual pad (0x%x)", result)
		return
	}
	b.target = target
	b.last = nil
	b.failure = ""
}

func (b *Bridge) detachTargetLocked() {
	if b.api == nil || b.target == nil {
		return
	}
	if b.client != nil {
		b.api.vigemTargetRemove(b.client, b.target)
	}
	b.api.vigemTargetFree(b.target)
	b.target = nil
	b.last = nil
}

// SetBridgeSuspended takes the virtual pad away while an emulator reads the
// controller itself, and plugs it back when the emulator is gone.
func (b *Bridge) SetBridgeSuspended(on bool) ControllerStatus {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.suspended == on {
		return b.statusLocked()
	}
	b.suspended = on
	if on {
		b.detachTargetLocked()
	} else if b.gamepad != nil {
		b.attachTargetLocked(time.Now())
	}
	return b.statusLocked()
}

// OwnPadIndex returns the place the bridge's own virtual pad takes in SDL's
// controller list, which is the index RetroArch must ask for.
func (b *Bridge) OwnPadIndex() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	if !b.started || b.api == nil {
		return 0
	}
	if !virtualPadSupported() {
		// Linux and macOS have no virtual pad: RetroArch uses the real
		// controller's own index instead.
		return 0
	}
	ids := b.api.gamepadIDs()
	for index, id := range ids {
		if b.ours[id] {
			return index
		}
	}
	if len(ids) == 0 {
		return 0
	}
	return len(ids) - 1
}

func (b *Bridge) restartInputLocked(now time.Time) {
	if b.api == nil || !b.started {
		return
	}
	if b.lostAt.IsZero() {
		b.lostAt = now
	}
	if now.Sub(b.lostAt) < bridgeRefreshAfter {
		return
	}
	if !b.refreshedAt.IsZero() && now.Sub(b.refreshedAt) < bridgeRefreshEvery {
		return
	}
	b.refreshedAt = now
	if !b.waiting {
		b.waiting = true
		log.Printf("Controller bridge: waiting for a controller")
	}
	b.api.sdlQuit()
	b.api.sdlSetHint("SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS", "1")
	b.api.sdlSetHint("SDL_JOYSTICK_HIDAPI_SWITCH2", "1")
	b.api.sdlSetHint("SDL_JOYSTICK_HIDAPI_JOY_CONS", "1")
	b.api.sdlSetHint("SDL_JOYSTICK_HIDAPI_COMBINE_JOY_CONS", "1")
	b.api.sdlSetHint("SDL_JOYSTICK_HIDAPI_PS5_PLAYER_LED", "0")
	b.api.sdlSetHint("SDL_JOYSTICK_HIDAPI_SWITCH_PLAYER_LED", "0")
	if b.api.sdlInit(sdlInitGamepad) == 0 {
		b.failure = "SDL3 could not restart"
		return
	}
	mappings := filepath.Join(b.vendorDir, "GameControllerDB", "gamecontrollerdb.txt")
	if info, err := os.Stat(mappings); err == nil && !info.IsDir() {
		if count := b.api.sdlAddMappings(mappings); count > 0 {
			log.Printf("Controller: loaded %d extra gamepad mappings", count)
		}
	}
	b.ours = map[int32]bool{}
	b.snapshot = nil
}

// scanLocked discovers controllers and keeps the chosen one open. It returns
// the key of a newly picked controller and whether a disconnect was seen.
func (b *Bridge) scanLocked(now time.Time) (controllerKey string, disconnected bool) {
	if now.Before(b.nextScan) {
		return "", false
	}
	b.nextScan = now.Add(bridgeRescanMS * time.Millisecond)
	api := b.api
	ids := api.gamepadIDs()
	b.learnOwnPadLocked(ids, now)
	for id := range b.ours {
		found := false
		for _, present := range ids {
			if present == id {
				found = true
				break
			}
		}
		if !found {
			delete(b.ours, id)
		}
	}
	pick := b.pickGamepadLocked(ids)
	if pick == nil {
		phone := b.phoneTimer != nil
		if !phone && (b.gamepad != nil || b.target != nil) {
			log.Printf("Controller: disconnected")
			disconnected = true
		}
		b.closeGamepadLocked()
		if !phone {
			b.detachTargetLocked()
			b.restartInputLocked(now)
		}
		return "", disconnected
	}
	b.lostAt = time.Time{}
	b.refreshedAt = time.Time{}
	b.waiting = false

	if !b.hasGamepadID || b.gamepadID != pick.id {
		b.closeGamepadLocked()
		b.gamepad = pick.handle
		b.gamepadID = pick.id
		b.hasGamepadID = true
		b.wired = pick.wired
		b.padType = int(api.sdlGetGamepadType(pick.handle))
		b.name = cString(api.sdlGetGamepadName(pick.handle))
		b.guid = api.guidOf(pick.handle)
		serial := cString(api.sdlGetGamepadSerial(pick.handle))
		vendor := api.sdlGetGamepadVendor(pick.handle)
		product := api.sdlGetGamepadProduct(pick.handle)
		b.key = ControllerKey(vendor, product, serial, b.name, b.padType)
		b.nintendo = UsesNintendoLabels(b.padType, b.name)
		transport := "Bluetooth"
		if pick.wired {
			transport = "USB"
		}
		layout := ""
		if b.nintendo {
			layout = " (Nintendo layout)"
		}
		display := b.name
		if display == "" {
			display = "gamepad"
		}
		log.Printf("Controller: %s over %s%s - key %s", display, transport, layout, b.key)
		controllerKey = b.key
		rgb := ledsRGB(b.leds)
		api.sdlSetGamepadLED(pick.handle, rgb[0], rgb[1], rgb[2])
		b.scheduleLightsLocked()
	} else {
		api.sdlCloseGamepad(pick.handle)
		b.wired = pick.wired
	}
	if b.target == nil && !b.suspended {
		b.attachTargetLocked(now)
	}
	return controllerKey, false
}

func (b *Bridge) scheduleLightsLocked() {
	for _, delay := range ledDelaysMS {
		d := delay
		time.AfterFunc(d, func() {
			b.mu.Lock()
			defer b.mu.Unlock()
			if b.started && b.gamepad != nil {
				b.lightPadLocked(false)
			}
		})
	}
}

func (b *Bridge) lightPadLocked(writeTriggers bool) {
	if b.api == nil || b.gamepad == nil {
		return
	}
	rgb := ledsRGB(b.leds)
	b.api.sdlSetGamepadLED(b.gamepad, rgb[0], rgb[1], rgb[2])
	hidPath := b.dualsensePathLocked()
	if hidPath == "" {
		return
	}
	var triggers *Triggers
	if writeTriggers {
		t := b.triggers
		triggers = &t
	}
	if !b.writeDualsenseLocked(hidPath, !b.wired, b.leds, triggers, "dots") {
		return
	}
	if writeTriggers {
		log.Printf("Controller: trigger effect and pad lights set")
	} else {
		log.Printf("Controller: pad lights set")
	}
}

func (b *Bridge) dualsensePathLocked() string {
	if b.api == nil {
		return ""
	}
	hid, err := b.api.hidAPI()
	if err != nil {
		return ""
	}
	head := hid.enumerate(0, 0)
	if head == nil {
		return ""
	}
	defer hid.freeEnumeration(head)
	node := (*hidDeviceInfo)(head)
	for guard := 0; node != nil && guard < 64; guard++ {
		known := false
		for _, ids := range dualsenseIDs {
			if node.VendorID == ids[0] && node.ProductID == ids[1] {
				known = true
				break
			}
		}
		if known && node.UsagePage == 1 && node.Usage == 5 {
			return cString(node.Path)
		}
		node = node.Next
	}
	return ""
}

func (b *Bridge) ledsMirroredLocked() bool {
	hidPath := b.dualsensePathLocked()
	if hidPath == "" || b.api == nil {
		return false
	}
	hid, err := b.api.hidAPI()
	if err != nil {
		return false
	}
	device := hid.openPath(hidPath)
	if device == nil {
		return false
	}
	defer hid.close(device)
	report := make([]byte, 64)
	report[0] = 0x20
	if hid.getFeature(device, unsafe.Pointer(&report[0]), uintptr(len(report))) <= 0 {
		return false
	}
	return report[25] >= 4
}

func (b *Bridge) writeDualsenseLocked(hidPath string, bluetooth bool, leds Leds, triggers *Triggers, lights string) bool {
	if b.api == nil {
		return false
	}
	hid, err := b.api.hidAPI()
	if err != nil {
		return false
	}
	device := hid.openPath(hidPath)
	if device == nil {
		log.Printf("Controller: could not open the pad for output (%s)", b.api.hidError(nil))
		return false
	}
	defer hid.close(device)
	report := BuildDualsenseReport(bluetooth, leds, triggers, lights, b.btSeq)
	if bluetooth {
		b.btSeq = (b.btSeq + 1) & 0x0f
	}
	written := hid.write(device, unsafe.Pointer(&report[0]), uintptr(len(report)))
	if written < 0 {
		log.Printf("Controller: output report rejected (%s)", b.api.hidError(device))
	}
	return written > 0
}

func (b *Bridge) clearTriggersLocked() {
	if b.api == nil || b.gamepad == nil {
		return
	}
	hidPath := b.dualsensePathLocked()
	if hidPath == "" {
		return
	}
	off := Triggers{
		Left:  TriggerSide{Mode: "off", Strength: 0},
		Right: TriggerSide{Mode: "off", Strength: 0},
	}
	b.writeDualsenseLocked(hidPath, !b.wired, b.leds, &off, "both")
}

// SetLeds applies the colour and dots and returns the cleaned values.
func (b *Bridge) SetLeds(input map[string]any) Leds {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.leds = cleanLedsMap(input)
	if b.started && b.gamepad != nil {
		b.lightPadLocked(false)
	}
	return b.leds
}

// SetTriggers applies both trigger presets and returns the cleaned values.
func (b *Bridge) SetTriggers(input map[string]any) Triggers {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.triggers = CleanTriggers(input)
	if b.started && b.gamepad != nil {
		b.lightPadLocked(true)
	}
	return b.triggers
}

// Relight writes the saved lights again as three separate frames (release,
// colour, dots), for when another program has painted over them.
func (b *Bridge) Relight() bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if !b.started || b.gamepad == nil {
		return false
	}
	hidPath := b.dualsensePathLocked()
	if hidPath == "" {
		return false
	}
	bluetooth := !b.wired
	leds := b.leds
	b.writeDualsenseLocked(hidPath, bluetooth, leds, nil, "release")
	b.writeDualsenseLocked(hidPath, bluetooth, leds, nil, "colour")
	if !b.writeDualsenseLocked(hidPath, bluetooth, leds, nil, "dots") {
		return false
	}
	log.Printf("Controller: pad lights set")
	return true
}

// LedCaps returns what the connected pad's dots can do.
func (b *Bridge) LedCaps() map[string]any {
	b.mu.Lock()
	defer b.mu.Unlock()
	return map[string]any{"mirrored": b.ledsMirroredLocked()}
}

// Batteries returns the charge of up to four controllers.
func (b *Bridge) Batteries() []Battery {
	b.mu.Lock()
	defer b.mu.Unlock()
	if !b.started || b.api == nil {
		return []Battery{}
	}
	api := b.api
	reading := func(handle unsafe.Pointer) (percent *int, state string) {
		var charge, powerState int32
		if api.sdlGetGamepadPowerInfo(handle, &charge, &powerState) < 0 {
			return nil, "unknown"
		}
		if charge >= 0 {
			value := int(charge)
			if value > 100 {
				value = 100
			}
			percent = &value
		}
		state = "unknown"
		if int(powerState) >= 0 && int(powerState) < len(powerStates) {
			state = powerStates[powerState]
		}
		return percent, state
	}
	api.sdlUpdateJoysticks()
	pads := make([]Battery, 0, bridgeMaxPads)
	for _, id := range api.gamepadIDs() {
		if b.ours[id] {
			continue
		}
		if b.hasGamepadID && id == b.gamepadID && b.gamepad != nil {
			percent, state := reading(b.gamepad)
			name := b.name
			if name == "" {
				name = "Controller"
			}
			pads = append(pads, Battery{Name: name, Percent: percent, State: state})
		} else {
			handle := api.sdlOpenGamepad(id)
			if handle == nil {
				continue
			}
			name := cString(api.sdlGetGamepadName(handle))
			if name == "" {
				name = "Controller"
			}
			percent, state := reading(handle)
			api.sdlCloseGamepad(handle)
			pads = append(pads, Battery{Name: name, Percent: percent, State: state})
		}
		if len(pads) >= bridgeMaxPads {
			break
		}
	}
	return pads
}

// PhonePad sends one phone state to the virtual pad. It plugs the pad in on
// first use and releases it shortly after the last state.
func (b *Bridge) PhonePad(state map[string]any) map[string]any {
	b.mu.Lock()
	if !b.started {
		b.mu.Unlock()
		status := b.Start()
		if !status.Running {
			errText := status.Failure
			if errText == "" {
				errText = "The controller bridge could not start."
			}
			return map[string]any{"ok": false, "error": errText}
		}
		b.mu.Lock()
	}
	if !virtualPadSupported() {
		b.mu.Unlock()
		return map[string]any{"ok": false, "error": errNoVirtualPad.Error()}
	}
	if b.suspended {
		b.mu.Unlock()
		return map[string]any{"ok": false, "error": "An emulator is reading the controller, so the phone pad is off."}
	}
	if b.target == nil {
		b.attachTargetLocked(time.Now())
	}
	if b.target == nil {
		errText := b.failure
		if errText == "" {
			errText = "The virtual pad could not be plugged in."
		}
		b.mu.Unlock()
		return map[string]any{"ok": false, "error": errText}
	}
	report := PhoneReport(state)
	result := b.api.vigemTargetX360Update(b.client, b.target, reportToXUSB(report))
	if result != vigemOK {
		b.mu.Unlock()
		return map[string]any{"ok": false, "error": fmt.Sprintf("The phone pad could not send its state (0x%x).", result)}
	}
	if b.phoneTimer != nil {
		b.phoneTimer.Stop()
	}
	b.phoneTimer = time.AfterFunc(bridgePhoneRelease, b.releasePhonePad)
	b.mu.Unlock()
	return map[string]any{"ok": true}
}

func (b *Bridge) releasePhonePad() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.phoneTimer = nil
	if b.api == nil || b.target == nil {
		return
	}
	empty := PhoneReport(nil)
	b.api.vigemTargetX360Update(b.client, b.target, reportToXUSB(empty))
	if b.gamepad == nil {
		b.detachTargetLocked()
	}
}

func (b *Bridge) tick() {
	controllerKey, disconnected, errText := b.tickLocked()
	if errText != "" {
		log.Printf("Controller bridge: %s", errText)
		b.Stop()
		b.setFailure(errText)
		return
	}
	if disconnected {
		b.mu.Lock()
		callback := b.onDisconnect
		b.mu.Unlock()
		if callback != nil {
			callback()
		}
	}
	if controllerKey != "" {
		b.mu.Lock()
		callback := b.onController
		b.mu.Unlock()
		if callback != nil {
			callback(controllerKey)
		}
	}
}

func (b *Bridge) tickLocked() (controllerKey string, disconnected bool, errText string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	defer func() {
		if recovered := recover(); recovered != nil {
			errText = fmt.Sprintf("controller bridge stopped: %v", recovered)
		}
	}()
	if !b.started || b.api == nil {
		return "", false, ""
	}
	now := time.Now()
	controllerKey, disconnected = b.scanLocked(now)
	if b.gamepad == nil || b.target == nil {
		return controllerKey, disconnected, ""
	}
	if b.phoneTimer != nil {
		return controllerKey, disconnected, ""
	}
	b.api.sdlUpdateJoysticks()
	sample := b.readSampleLocked()
	report := ToReport(sample)
	if b.last != nil && SameReport(report, *b.last) {
		return controllerKey, disconnected, ""
	}
	b.api.vigemTargetX360Update(b.client, b.target, reportToXUSB(report))
	b.last = &report
	return controllerKey, disconnected, ""
}
