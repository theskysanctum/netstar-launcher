'use strict'

// PlayStation and Switch controllers reach games through this bridge: SDL3 reads the controller
// Windows reports, and the same state is pushed into a virtual Xbox 360 pad that ViGEmBus exposes
// through XInput. NetStar Shell's own pointer mapping (pointer.js) reads the same pad state from here.
//
// Four things here were each learned by breaking them, so they are worth keeping in mind:
//
// 1. The virtual pad exists only while a real controller is connected, so no phantom pad is left
//    behind in XInput when nothing is plugged in.
// 2. SDL lists the bridge's own virtual pad as an ordinary controller. Whatever appears in SDL
//    right after the pad is plugged in is that pad, and forwarding it would make it feed itself.
// 3. SDL's device list goes stale when a controller comes back after being unplugged (HidHide
//    hides it while it is away), and does not always list a pad plugged in after start-up, so SDL
//    is restarted whenever no controller is attached.
// 4. A DualSense's lights are set by its own output report: colour and player dots in the same
//    48-byte report, sent shortly after the pad is opened - not at the moment it is opened.

const fs = require('node:fs')
const path = require('node:path')
const koffi = require('koffi')

const VENDOR = path.join(__dirname, '..', 'vendor')
const MAPPINGS = path.join(VENDOR, 'GameControllerDB', 'gamecontrollerdb.txt')
const SDL_INIT_GAMEPAD = 0x2000
const VIGEM_OK = 0x20000000
const CONNECTION_WIRED = 1 // SDL_JoystickConnectionState: unknown 0, wired 1, wireless 2
const NINTENDO_TYPES = new Set([7, 8, 9, 10]) // Switch Pro, Joy-Con L/R, combined pair
const NINTENDO_NAME = /nintendo switch (?:2 )?(?:pro controller|joy-?con|combined joy-?cons)/i

const POLL_MS = 8 // input polling
const RESCAN_MS = 1000 // controller discovery
// A DualSense holds the lightbar for its own Bluetooth animation for a couple of seconds and ignores
// what is sent meanwhile, so the lights are set repeatedly rather than twice: whichever attempt lands
// after the animation is the one that shows.
const LED_DELAYS_MS = [500, 2500] // see scheduleLights
const REFRESH_AFTER_MS = 1000 // wait this long after a controller is lost before resetting SDL
const REFRESH_EVERY_MS = 3000 // then reset it this often while none is attached
const SNAPSHOT_MS = 5000 // how long to wait for the bridge's own pad to appear
const SLOT_CHECK_MS = 600 // how long the new pad is given to turn up in an XInput slot
const PHONE_RELEASE_MS = 1500 // a phone that stops sending lets go of the pad after this long

// DualSense output reports, as used by the Linux hid-playstation driver and DS4Windows. USB is
// report 0x02 with a 47-byte common block starting at byte 1. Bluetooth is report 0x31 with a
// sequence/tag header, the same common block starting at byte 3, and a CRC32 in the last four
// bytes. The common block holds the two 11-byte trigger-effect blocks after the audio fields.
const DS_REPORT_ID = 0x02
const DS_REPORT_SIZE = 48
const DS_FLAGS = 2
// Offsets in the 47-byte common block, not in the whole report: lightbar_setup 41, brightness
// 42, player LEDs 43, then red, green and blue. Writing the dots one byte early lands them on the
// brightness byte and shifts the colour by a channel, which is a pad that ignores every choice.
const DS_DOTS = 43
const DS_RGB = 44
const DS_FLAG_LIGHTBAR = 0x04
const DS_FLAG_RELEASE = 0x08 // valid_flag1: take the LEDs back from the pad's own animation
const DS_FLAG_DOTS = 0x10
// player_leds bit 5: show the new dots at once instead of fading from the old pattern.
const DS_DOT_NO_FADE = 0x20
const DS_TRIGGER_RIGHT = 0x04
const DS_TRIGGER_LEFT = 0x08
const DS_TRIGGER_RIGHT_OFFSET = 10 // in the common block
const DS_TRIGGER_LEFT_OFFSET = 21 // in the common block
const DS_TRIGGER_SIZE = 11
// Trigger effect modes, byte 0 of an 11-byte block. The simple modes carry raw positions and force
// after the mode byte, so a mode on its own engages nothing; mode 0x05 also withdraws the actuator,
// which a zeroed block leaves in place.
const TRIGGER_OFF = 0x05
const TRIGGER_FEEDBACK = 0x01 // [start, force]: constant resistance from start to the end
const TRIGGER_WEAPON = 0x02 // [start, end, force]: a stiff region that gives way at end
const TRIGGER_VIBRATION = 0x06 // [frequency, amplitude, start]: a buzz from start onward
const DS_BT_REPORT_ID = 0x31
const DS_BT_REPORT_SIZE = 78
const DS_BT_TAG = 0x10
const DS_BT_CRC_SEED = 0xa2
const PLAYER_LED_PATTERNS = [0x04, 0x0a, 0x15, 0x1b, 0x1f] // players 1-5
const DS_FEATURE_VERSION = 0x20 // firmware/hardware info feature report
const MIRRORED_FROM_GENERATION = 0x04 // 0x03 has five separate LEDs; later ones pair them
const DUALSENSE_IDS = [
  [0x054c, 0x0ce6],
  [0x054c, 0x0df2],
]
// The console look: blue bar, centre dot. The user's own choice replaces it through setLeds().
const DEFAULT_LEDS = { colour: [0, 0, 255], pattern: PLAYER_LED_PATTERNS[0] }
const DEFAULT_TRIGGERS = { left: { mode: 'off', strength: 60 }, right: { mode: 'off', strength: 60 } }
const TRIGGER_MODES = new Set(['off', 'rigid', 'pulse', 'fullClick'])

// SDL3's button order, each with the XUSB button it stands for: SOUTH/EAST/WEST/NORTH are the
// Xbox A/B/X/Y positions whatever the pad calls them, so a DualSense cross arrives as A.
const BUTTON_FLAGS = [
  0x1000, // SOUTH -> A
  0x2000, // EAST -> B
  0x4000, // WEST -> X
  0x8000, // NORTH -> Y
  0x0020, // BACK
  0x0400, // GUIDE
  0x0010, // START
  0x0040, // LEFT_STICK
  0x0080, // RIGHT_STICK
  0x0100, // LEFT_SHOULDER
  0x0200, // RIGHT_SHOULDER
  0x0001, // DPAD_UP
  0x0002, // DPAD_DOWN
  0x0004, // DPAD_LEFT
  0x0008, // DPAD_RIGHT
]

// SDL's GUIDE, in the order above. It is NetStar Shell's own key — it opens the shell's card — so it is
// never handed to the virtual pad: RetroArch reads this pad and binds a guide press to its own menu
// through its controller profiles, which it applies after the kiosk config has turned that off.
const GUIDE_INDEX = 5

// The buttons a phone's pad may press, by the index the virtual pad expects. GUIDE is left out for
// the same reason the physical path leaves it out: the shell owns that key.
const PHONE_BUTTONS = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  back: 4,
  start: 6,
  ls: 7,
  rs: 8,
  lb: 9,
  rb: 10,
  up: 11,
  down: 12,
  left: 13,
  right: 14,
}

const AXIS = { leftX: 0, leftY: 1, rightX: 2, rightY: 3, leftTrigger: 4, rightTrigger: 5 }

const XUSB_REPORT = koffi.struct('XUSB_REPORT', {
  wButtons: 'uint16',
  bLeftTrigger: 'uint8',
  bRightTrigger: 'uint8',
  sThumbLX: 'int16',
  sThumbLY: 'int16',
  sThumbRX: 'int16',
  sThumbRY: 'int16',
})

// SDL's 16-byte device GUID. SDL_GUIDToString prints it as 32 hex characters, and that string is what
// an emulator naming a controller by its GUID — Cemu's profiles do — has to be told.
let SDL_GUID = null
try {
  SDL_GUID = koffi.struct('SDL_GUID', { data: 'uint8[16]' })
} catch {
  // An older koffi that cannot pass a struct back leaves the GUID empty, and the wiring that needs one
  // is skipped instead of the controller being lost.
  SDL_GUID = null
}

// hidapi's device list. The path is a narrow UTF-8 string even on Windows; the names are wide.
const HID_DEVICE_INFO = koffi.struct('HID_DEVICE_INFO', {
  path: 'str',
  vendor_id: 'uint16',
  product_id: 'uint16',
  serial_number: 'str16',
  release_number: 'uint16',
  manufacturer_string: 'str16',
  product_string: 'str16',
  usage_page: 'uint16',
  usage: 'uint16',
  interface_number: 'int32',
  next: 'void *',
})

const runtime = {
  api: null, // SDL3 and ViGEm entry points
  hid: null, // hidapi, loaded when the lights are first set
  client: null, // ViGEm connection
  target: null, // the virtual pad while it is plugged in
  xinputSlot: null, // the XInput slot it fills, which is the index RetroArch asks for
  slotsBefore: null, // XInput slots already filled when it was plugged in
  suspended: false, // an emulator is in front, so the virtual pad is kept out of its way
  gamepad: null, // SDL handle of the real controller
  gamepadId: null, // that controller's SDL instance id
  guid: '', // that controller's SDL GUID, 32 hex characters
  name: '',
  key: '', // stable identity for this controller's saved settings
  wired: false,
  nintendo: false,
  type: 0,
  leds: { ...DEFAULT_LEDS }, // lightbar colour [r, g, b] and player dot bitmask
  triggers: { left: { ...DEFAULT_TRIGGERS.left }, right: { ...DEFAULT_TRIGGERS.right } }, // per-trigger presets
  btSeq: 0, // rolling 4-bit sequence for Bluetooth output reports
  onController: null, // called with the key when a different pad is picked
  onDisconnect: null, // called once when the pad in use goes away
  ours: new Set(), // SDL ids that belong to the bridge's own pad
  snapshot: null, // SDL ids from just before the pad was plugged in
  snapshotUntil: 0,
  last: null, // last report sent, so unchanged state is not resent
  timer: null,
  nextScan: 0,
  lostAt: 0, // when the last controller was lost
  refreshedAt: 0,
  waiting: false, // the "waiting for a controller" line is out
  started: false,
  failure: '',
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(value || 0)))
}

// '#rrggbb' as three bytes; anything else is no colour at all.
function rgbOf(hex) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''))
  return match ? [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)] : null
}

// SDL sticks and triggers in, one XUSB report out. SDL counts stick Y down as positive and XInput
// counts it up as positive, so the Y axes are flipped.
function toReport(sample) {
  const buttons = sample.buttons || []
  const axes = sample.axes || []
  let wButtons = 0
  for (let index = 0; index < BUTTON_FLAGS.length; index += 1) {
    if (index === GUIDE_INDEX) continue
    if (buttons[index]) wButtons |= BUTTON_FLAGS[index]
  }
  return {
    wButtons,
    bLeftTrigger: clamp((axes[AXIS.leftTrigger] / 32767) * 255, 0, 255),
    bRightTrigger: clamp((axes[AXIS.rightTrigger] / 32767) * 255, 0, 255),
    sThumbLX: clamp(axes[AXIS.leftX], -32768, 32767),
    sThumbLY: clamp(-axes[AXIS.leftY], -32768, 32767),
    sThumbRX: clamp(axes[AXIS.rightX], -32768, 32767),
    sThumbRY: clamp(-axes[AXIS.rightY], -32768, 32767),
  }
}

function sameReport(a, b) {
  return Object.keys(a).every((key) => a[key] === b[key])
}

/** The two SDL calls a GUID needs, or nulls when this koffi cannot pass a struct back. */
function guidFunctions(sdl) {
  const none = { SDL_GetJoystickGUID: null, SDL_GUIDToString: null }
  if (!SDL_GUID) return none
  try {
    return {
      SDL_GetJoystickGUID: sdl.func('SDL_GetJoystickGUID', 'SDL_GUID', ['void *']),
      SDL_GUIDToString: sdl.func('SDL_GUIDToString', 'void', ['SDL_GUID', 'char *', 'int']),
    }
  } catch {
    return none
  }
}

/**
 * The pad's SDL GUID, as the 32 characters SDL prints, or '' when it cannot be read: a profile that
 * names a controller by its GUID is only worth writing with the GUID the pad really has.
 */
function guidOf(handle) {
  const api = runtime.api
  if (!api || !api.SDL_GetJoystickGUID) return ''
  try {
    const joystick = api.SDL_GetGamepadJoystick(handle)
    if (!joystick) return ''
    const buffer = Buffer.alloc(64)
    api.SDL_GUIDToString(api.SDL_GetJoystickGUID(joystick), buffer, buffer.length)
    return buffer.toString('utf8').replace(/\0[\s\S]*$/, '')
  } catch {
    return ''
  }
}

function load() {
  // The NetStar Shell SDL build loads libusb dynamically. Put vendor next to it on PATH so that
  // LoadLibrary finds libusb-1.0.dll when a wired Switch controller is first opened.
  const currentPath = process.env.PATH || ''
  if (!currentPath.split(path.delimiter).includes(VENDOR)) {
    process.env.PATH = [VENDOR, currentPath].filter(Boolean).join(path.delimiter)
  }
  try {
    koffi.load(path.join(VENDOR, 'libusb-1.0.dll'))
  } catch {
    // SDL can still run without it; the HIDAPI-only pads do not need libusb.
  }
  const sdl = koffi.load(path.join(VENDOR, 'SDL3.dll'))
  const vigem = koffi.load(path.join(VENDOR, 'ViGEmClient.dll'))
  return {
    SDL_Init: sdl.func('uint8 SDL_Init(uint32 flags)'), // SDL3 returns bool, not the SDL2 int
    SDL_Quit: sdl.func('void SDL_Quit()'),
    SDL_AddGamepadMappingsFromFile: sdl.func('int SDL_AddGamepadMappingsFromFile(const char *file)'),
    SDL_GetGamepads: sdl.func('void *SDL_GetGamepads(int *count)'),
    SDL_OpenGamepad: sdl.func('void *SDL_OpenGamepad(int32 instance)'),
    SDL_CloseGamepad: sdl.func('void SDL_CloseGamepad(void *gamepad)'),
    SDL_GetGamepadName: sdl.func('const char *SDL_GetGamepadName(void *gamepad)'),
    SDL_GetGamepadSerial: sdl.func('const char *SDL_GetGamepadSerial(void *gamepad)'),
    SDL_GetGamepadVendor: sdl.func('uint16 SDL_GetGamepadVendor(void *gamepad)'),
    SDL_GetGamepadProduct: sdl.func('uint16 SDL_GetGamepadProduct(void *gamepad)'),
    SDL_GetGamepadType: sdl.func('int SDL_GetGamepadType(void *gamepad)'),
    SDL_GetGamepadAxis: sdl.func('int16 SDL_GetGamepadAxis(void *gamepad, int axis)'),
    SDL_GetGamepadButton: sdl.func('uint8 SDL_GetGamepadButton(void *gamepad, int button)'),
    SDL_GetGamepadConnectionState: sdl.func('int SDL_GetGamepadConnectionState(void *gamepad)'),
    SDL_GetGamepadPowerInfo: sdl.func(
      'int SDL_GetGamepadPowerInfo(void *gamepad, int *percent, int *state)',
    ),
    SDL_GetGamepadJoystick: sdl.func('void *SDL_GetGamepadJoystick(void *gamepad)'),
    ...guidFunctions(sdl),
    SDL_GetNumGamepadTouchpads: sdl.func('int SDL_GetNumGamepadTouchpads(void *gamepad)'),
    SDL_GetGamepadTouchpadFinger: sdl.func(
      'uint8 SDL_GetGamepadTouchpadFinger(void *gamepad, int touchpad, int finger, uint8 *down, float *x, float *y, float *pressure)',
    ),
    SDL_SetGamepadLED: sdl.func('void SDL_SetGamepadLED(void *gamepad, uint8 red, uint8 green, uint8 blue)'),
    SDL_SetHint: sdl.func('uint8 SDL_SetHint(const char *name, const char *value)'),
    SDL_UpdateJoysticks: sdl.func('void SDL_UpdateJoysticks()'),
    SDL_free: sdl.func('void SDL_free(void *memory)'),
    vigem_alloc: vigem.func('void *vigem_alloc()'),
    vigem_connect: vigem.func('uint32 vigem_connect(void *client)'),
    vigem_disconnect: vigem.func('void vigem_disconnect(void *client)'),
    vigem_free: vigem.func('void vigem_free(void *client)'),
    vigem_target_x360_alloc: vigem.func('void *vigem_target_x360_alloc()'),
    vigem_target_add: vigem.func('uint32 vigem_target_add(void *client, void *target)'),
    vigem_target_remove: vigem.func('uint32 vigem_target_remove(void *client, void *target)'),
    vigem_target_free: vigem.func('void vigem_target_free(void *target)'),
    vigem_target_x360_update: vigem.func(
      'uint32 vigem_target_x360_update(void *client, void *target, XUSB_REPORT report)',
    ),
  }
}

// SDL hands out an array the caller frees.
function gamepadIds() {
  const api = runtime.api
  const count = koffi.alloc('int', 1)
  const list = api.SDL_GetGamepads(count)
  const total = list ? koffi.decode(count, 'int') : 0
  const ids = total > 0 && list ? koffi.decode(list, 'int32', total).map(Number) : []
  if (list) api.SDL_free(list)
  return ids
}

// A cabled pad wins over a wireless one: the cable is the link the user chose, and it keeps
// working when the radio is busy or asleep. Every scan opens what is present, keeps the cabled
// one and closes the rest.
function pickGamepad(ids) {
  const api = runtime.api
  const opened = []
  for (const id of ids) {
    if (runtime.ours.has(id)) continue
    const handle = api.SDL_OpenGamepad(id)
    if (handle) {
      opened.push({
        id,
        handle,
        wired: Number(api.SDL_GetGamepadConnectionState(handle)) === CONNECTION_WIRED,
        type: Number(api.SDL_GetGamepadType(handle)),
      })
    }
  }
  if (!opened.length) return null
  // Prefer a cable, then a combined Joy-Con pair over one half if SDL reports both separately.
  const chosen =
    opened.find((item) => item.wired && item.type === 10) ||
    opened.find((item) => item.wired) ||
    opened.find((item) => item.type === 10) ||
    opened[0]
  for (const item of opened) if (item !== chosen) api.SDL_CloseGamepad(item.handle)
  return chosen
}

// SDL numbers every joystick it sees and would light the real pad as player 2 (red, two dots),
// because the virtual pad takes a number too. These hints, and the Switch ones, are reset by
// SDL_Quit, so this runs before every SDL_Init, not just at start-up.
function applyHints(api) {
  api.SDL_SetHint('SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS', '1')
  api.SDL_SetHint('SDL_JOYSTICK_HIDAPI_SWITCH2', '1')
  api.SDL_SetHint('SDL_JOYSTICK_HIDAPI_JOY_CONS', '1')
  api.SDL_SetHint('SDL_JOYSTICK_HIDAPI_COMBINE_JOY_CONS', '1')
  api.SDL_SetHint('SDL_JOYSTICK_HIDAPI_PS5_PLAYER_LED', '0')
  api.SDL_SetHint('SDL_JOYSTICK_HIDAPI_SWITCH_PLAYER_LED', '0')
}

// NetStar Shell's custom SDL build includes libusb for wired Switch controllers, but SDL's built-in
// mappings only cover Nintendo's own hardware. This community database adds third-party Switch
// pads and many other controllers; mappings reset with SDL_Quit, so load them after every init.
function addMappings(api) {
  try {
    if (!fs.existsSync(MAPPINGS)) return
    const count = Number(api.SDL_AddGamepadMappingsFromFile(MAPPINGS))
    if (count > 0) console.log(`Controller: loaded ${count} extra gamepad mappings`)
  } catch {
    // A missing or malformed database must not stop controller input.
  }
}

function closeGamepad() {
  const api = runtime.api
  if (!api || !runtime.gamepad) return
  try {
    api.SDL_CloseGamepad(runtime.gamepad)
  } finally {
    runtime.gamepad = null
    runtime.gamepadId = null
    runtime.name = ''
    runtime.key = ''
    runtime.guid = ''
    runtime.wired = false
    runtime.nintendo = false
    runtime.type = 0
  }
}

// Each plug-in adds a device and each removal takes it away, but Windows keeps the PnP record of
// every one of them forever: that is why a machine that has run NetStar Shell a while lists dozens of
// "Xbox 360 Controller for Windows" instances, all but the newest marked not present. They hold no
// XInput slot — a slot reports connected only while a live pad fills it, measured going empty within
// a sampling tick of the bridge being killed — so a dead pad can never stand in front of the live
// one, and the machine's device list is history rather than a leak to chase.

// The slots XInput reports a controller in, or null where the library cannot be asked. RetroArch
// reads slots 0–3 only, so a pad outside them is invisible to it however healthy it is.
function xinputSlots() {
  try {
    if (!runtime.xinputGetState) {
      runtime.xinputGetState = koffi
        .load('xinput1_4.dll')
        .func('int XInputGetState(uint dwUserIndex, _Inout_ void *pState)')
    }
    const state = Buffer.alloc(16)
    const slots = []
    for (let slot = 0; slot < 4; slot += 1) {
      state.fill(0)
      if (runtime.xinputGetState(slot, state) === 0) slots.push(slot)
    }
    return slots
  } catch {
    return null
  }
}

// The XInput slot a pad plugged in now fills: the one that was empty before it arrived.
function addedSlot(before, slots) {
  if (!slots || slots.length === 0) return null
  if (!before) return slots[0]
  const fresh = slots.filter((slot) => !before.includes(slot))
  return fresh.length > 0 ? fresh[0] : null
}

function attachTarget() {
  const api = runtime.api
  const target = api.vigem_target_x360_alloc()
  if (!target) return
  runtime.snapshot = new Set(gamepadIds())
  runtime.snapshotUntil = Date.now() + SNAPSHOT_MS
  const before = xinputSlots()
  const result = Number(api.vigem_target_add(runtime.client, target))
  if (result !== VIGEM_OK) {
    api.vigem_target_free(target)
    runtime.failure = `could not plug in the virtual pad (0x${result.toString(16)})`
    return
  }
  runtime.target = target
  runtime.slotsBefore = before
  runtime.xinputSlot = null
  runtime.last = null
  runtime.failure = ''
  // Where the pad landed is worth a line: RetroArch's xinput driver reads only XInput pads and
  // numbers them by slot, so that slot is what its port 1 asks for. A game that reads XInput sees
  // only slots 0–3, and after a restart the opposite mistake — a pad that never arrives — otherwise
  // looks exactly like a working bridge with a dead controller.
  setTimeout(() => {
    if (runtime.target !== target) return // removed again before the check
    const slots = xinputSlots()
    if (!slots) return
    const slot = addedSlot(runtime.slotsBefore, slots)
    if (slot !== null) runtime.xinputSlot = slot
    console.log(
      slot !== null
        ? `Controller bridge: virtual pad in XInput slot ${slot}`
        : 'Controller bridge: the virtual pad has not reached an XInput slot',
    )
  }, SLOT_CHECK_MS)
}

// An emulator reads the pad itself, so the bridge's virtual pad would appear there as a second
// controller and press everything twice. Suspending takes the virtual pad away while one is in
// front; the real pad stays open, so the launcher's own pointer and shortcut mapping still work.
function setBridgeSuspended(on) {
  const next = Boolean(on)
  if (runtime.suspended === next) return status()
  runtime.suspended = next
  if (next) detachTarget()
  else if (runtime.gamepad) attachTarget()
  return status()
}

function detachTarget() {
  const api = runtime.api
  if (!api || !runtime.target) return
  try {
    api.vigem_target_remove(runtime.client, runtime.target)
    api.vigem_target_free(runtime.target)
  } finally {
    runtime.target = null
    runtime.xinputSlot = null
    runtime.slotsBefore = null
    runtime.last = null
  }
}

// --- The phone's pad --------------------------------------------------------------------------

// A phone can drive the same virtual pad the bridge already plugs in for a controller, so a game
// sees one ordinary Xbox pad whether the input came from a controller or a fingertip. The pad is
// plugged in on the first phone state and taken away again shortly after the last, so nothing is
// left behind on the machine when the phone is put down.

let phoneTimer = null

// Whether the phone is the one holding the pad right now: the scans below read this so they leave
// the pad alone while it does, and do not restart SDL underneath it.
function phoneHolding() {
  return phoneTimer !== null
}

/**
 * The phone's sticks, triggers and buttons as one XUSB report. The phone counts stick Y down as
 * positive and so does SDL, so the sample is built the way SDL reports one and toReport() does the
 * flipping the pad needs, rather than a second mapping living here.
 */
function phoneReport(state) {
  const input = state && typeof state === 'object' ? state : {}
  const buttons = BUTTON_FLAGS.map(() => 0)
  const wanted = Array.isArray(input.buttons) ? input.buttons : []
  for (const name of wanted) {
    const index = PHONE_BUTTONS[String(name || '').toLowerCase()]
    if (index !== undefined) buttons[index] = 1
  }
  // A stick arrives as -1..1 and a trigger as 0..1; SDL's own scale is what the mapper expects.
  const stick = (value) => clamp(Number(value) * 32767, -32768, 32767)
  const pull = (value) => clamp(Number(value) * 32767, 0, 32767)
  return toReport({
    buttons,
    axes: [stick(input.leftX), stick(input.leftY), stick(input.rightX), stick(input.rightY), pull(input.leftTrigger), pull(input.rightTrigger)],
  })
}

function releasePhonePad() {
  phoneTimer = null
  if (!runtime.api || !runtime.target) return
  // A report that lets go of every button first: a button held when the phone slipped away would
  // otherwise stay down on the pad for as long as it is plugged in.
  try {
    runtime.api.vigem_target_x360_update(runtime.client, runtime.target, phoneReport({}))
  } catch {
    // the driver may already be gone
  }
  // A controller that arrived in the meantime keeps the pad; it is the physical path's now.
  if (!runtime.gamepad) detachTarget()
}

/**
 * One state from the phone. Every call also postpones the release, so a phone that keeps sending is
 * the only thing that keeps the pad plugged in.
 */
function phonePad(state) {
  if (!runtime.started) {
    const started = start()
    if (!started.running) return { ok: false, error: runtime.failure || 'The controller bridge could not start.' }
  }
  // A controller plugged in here does not block the phone: the phone takes the pad while it sends and
  // hands it back a moment after its last state (see tick()).
  if (runtime.suspended) return { ok: false, error: 'An emulator is reading the controller, so the phone pad is off.' }
  if (!runtime.target) attachTarget()
  if (!runtime.target) return { ok: false, error: runtime.failure || 'The virtual pad could not be plugged in.' }
  const report = phoneReport(state)
  try {
    runtime.api.vigem_target_x360_update(runtime.client, runtime.target, report)
  } catch (error) {
    return { ok: false, error: `The phone pad could not send its state: ${String((error && error.message) || error)}` }
  }
  if (phoneTimer) clearTimeout(phoneTimer)
  phoneTimer = setTimeout(releasePhonePad, PHONE_RELEASE_MS)
  return { ok: true }
}

// Whatever appears in SDL after the virtual pad was plugged in is the virtual pad itself. Without
// this it would be adopted as a controller once the real one is unplugged, and the pad would never
// go away.
function learnOwnPad(ids, now) {
  if (!runtime.snapshot) return
  if (now > runtime.snapshotUntil) {
    runtime.snapshot = null
    return
  }
  const fresh = ids.filter((id) => !runtime.snapshot.has(id))
  if (!fresh.length) return
  runtime.snapshot = null
  for (const id of fresh) runtime.ours.add(id)
  if (runtime.gamepadId !== null && runtime.ours.has(runtime.gamepadId)) {
    closeGamepad()
    detachTarget()
  }
}

// The XInput slot NetStar Shell's own virtual pad fills, which is the port 1 index RetroArch's
// config asks for: on Windows RetroArch's xinput driver reads only XInput pads and numbers them by
// XInput slot (0-3), so the real controller is not in that list at all and the bridge's pad is the
// one pad a game plays through. Reading the slot the plug-in filled keeps the number right when
// another XInput pad holds slot 0.
function ownPadIndex() {
  if (!runtime.started || !runtime.api || !runtime.target) return 0
  const slot = addedSlot(runtime.slotsBefore, xinputSlots())
  if (slot !== null) {
    runtime.xinputSlot = slot
    return slot
  }
  return runtime.xinputSlot === null ? 0 : runtime.xinputSlot
}

function hidApi() {
  if (runtime.hid) return runtime.hid
  const hid = koffi.load(path.join(VENDOR, 'hidapi.dll'))
  runtime.hid = {
    init: hid.func('int hid_init()'),
    enumerate: hid.func('void *hid_enumerate(uint16 vendor_id, uint16 product_id)'),
    freeEnumeration: hid.func('void hid_free_enumeration(void *devices)'),
    openPath: hid.func('void *hid_open_path(const char *path)'),
    getFeature: hid.func('int hid_get_feature_report(void *device, unsigned char *data, size_t length)'),
    write: hid.func('int hid_write(void *device, const unsigned char *data, size_t length)'),
    close: hid.func('void hid_close(void *device)'),
    error: hid.func('const char *hid_error(void *device)'),
  }
  runtime.hid.init()
  return runtime.hid
}

// The HID interface the pad's LEDs are written through. A pad on Bluetooth reports nothing here:
// its report layout differs (other id, plus a CRC), so those keep SDL's colour handling.
function dualsensePath() {
  const hid = hidApi()
  const head = hid.enumerate(0, 0)
  if (!head) return ''
  let found = ''
  let node = head
  try {
    for (let guard = 0; node && guard < 64; guard += 1) {
      const info = koffi.decode(node, HID_DEVICE_INFO)
      const known = DUALSENSE_IDS.some(
        ([vendor, product]) => Number(info.vendor_id) === vendor && Number(info.product_id) === product,
      )
      if (known && Number(info.usage_page) === 1 && Number(info.usage) === 5) {
        found = info.path ? String(info.path) : ''
        break
      }
      node = info.next
    }
  } finally {
    hid.freeEnumeration(head)
  }
  return found
}

// Later DualSense revisions wire the player LEDs in mirror pairs (outer two together, inner two
// together), so only symmetrical patterns can light. The hardware generation lives in the version
// feature report: 0x03 has five separate LEDs, 0x04 and later mirror. Anything unreadable is
// reported as not mirrored, so no pattern is taken away on a guess.
function ledsMirrored() {
  const hidPath = dualsensePath()
  if (!hidPath) return false
  const hid = hidApi()
  const device = hid.openPath(hidPath)
  if (!device) return false
  try {
    const report = new Uint8Array(64)
    report[0] = DS_FEATURE_VERSION
    if (Number(hid.getFeature(device, report, report.length)) <= 0) return false
    // HardwareInfo is a little-endian word at 24: variation, generation, trial (the wiki's
    // ReportFeatureInVersion layout). The generation is its second byte.
    return report[25] >= MIRRORED_FROM_GENERATION
  } catch {
    return false
  } finally {
    hid.close(device)
  }
}

// Each trigger carries its own preset. Settings saved before the split hold one preset for both,
// and that shape still applies to both sides here.
function cleanTriggerSide(input) {
  const mode = input && TRIGGER_MODES.has(input.mode) ? input.mode : DEFAULT_TRIGGERS.left.mode
  const strength = Number(input && input.strength)
  return {
    mode,
    strength: Number.isFinite(strength)
      ? Math.max(0, Math.min(100, Math.round(strength)))
      : DEFAULT_TRIGGERS.left.strength,
  }
}

function cleanTriggers(input) {
  const legacy = input && (input.mode !== undefined || input.strength !== undefined) ? input : null
  return {
    left: cleanTriggerSide(input && input.left ? input.left : legacy),
    right: cleanTriggerSide(input && input.right ? input.right : legacy),
  }
}

// The trigger block is the mode byte followed by ten raw parameters. Full click is the DS4Windows
// preset: resistance starts around 58% of travel at full strength, then the motor gives way at the
// end. Rigid and Pulse are their fixed presets and do not use the strength value.
function triggerEffect(mode, strength) {
  const effect = new Uint8Array(DS_TRIGGER_SIZE)
  const amount = Math.max(0, Math.min(100, Number(strength) || 0))
  const force = Math.round((amount / 100) * 255)
  if (amount === 0 || mode === 'off') {
    effect[0] = TRIGGER_OFF
  } else if (mode === 'rigid') {
    // Constant resistance from the top of travel, as hard as the slider asks.
    effect[0] = TRIGGER_FEEDBACK
    effect[1] = 0
    effect[2] = force
  } else if (mode === 'pulse') {
    // The trigger buzzes from the released position; its amplitude runs 1-63.
    effect[0] = TRIGGER_VIBRATION
    effect[1] = 30 // Hz
    effect[2] = Math.max(1, Math.round((amount / 100) * 63))
    effect[3] = 0
  } else if (mode === 'fullClick') {
    // A stiff region near the end of travel that gives way; the region and its force both scale.
    const start = Math.floor((0x94 * force) / 255)
    effect[0] = TRIGGER_WEAPON
    effect[1] = start
    effect[2] = Math.max(start + 1, Math.floor(((0xb4 - start) * force) / 255 + start))
    effect[3] = force
  } else {
    effect[0] = TRIGGER_OFF
  }
  return effect
}

// Bluetooth reports use the same reflected CRC-32 as zlib, primed with Sony's output seed byte.
const CRC32_TABLE = new Uint32Array(256)
for (let index = 0; index < 256; index += 1) {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  CRC32_TABLE[index] = value >>> 0
}

function crc32Update(crc, byte) {
  return (CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)) >>> 0
}

function addBluetoothCrc(report) {
  let crc = 0xffffffff
  crc = crc32Update(crc, DS_BT_CRC_SEED)
  for (let index = 0; index < report.length - 4; index += 1) crc = crc32Update(crc, report[index])
  crc = (~crc) >>> 0
  const end = report.length - 4
  report[end] = crc & 0xff
  report[end + 1] = (crc >>> 8) & 0xff
  report[end + 2] = (crc >>> 16) & 0xff
  report[end + 3] = (crc >>> 24) & 0xff
}

// One output report carries the lights and both trigger motors, since they share the same common
// block. The USB buffer is exactly 48 bytes; the Bluetooth one is the 78-byte 0x31 packet.
function buildDualsenseReport(bluetooth, input) {
  const state = input || {}
  const applyTriggers = state.triggers !== undefined
  const triggers = applyTriggers ? cleanTriggers(state.triggers) : DEFAULT_TRIGGERS
  const colour = Array.isArray(state.colour) ? state.colour : DEFAULT_LEDS.colour
  const pattern = Number.isInteger(state.pattern) ? state.pattern & 0x1f : DEFAULT_LEDS.pattern
  const seq = Number.isInteger(state.seq) ? state.seq & 0x0f : 0
  const report = new Uint8Array(bluetooth ? DS_BT_REPORT_SIZE : DS_REPORT_SIZE)
  const common = bluetooth ? 3 : 1 // the common block follows the BT report ID and seq/tag header
  if (bluetooth) {
    report[0] = DS_BT_REPORT_ID
    report[1] = seq << 4
    report[2] = DS_BT_TAG
  } else {
    report[0] = DS_REPORT_ID
  }
  // Only the trigger-validity bits flick the motors. A lights-only report leaves the last effect
  // running and cannot restart it when the lightbar colour changes.
  if (applyTriggers) {
    report[common] = DS_TRIGGER_RIGHT | DS_TRIGGER_LEFT
    report.set(triggerEffect(triggers.right.mode, triggers.right.strength), common + DS_TRIGGER_RIGHT_OFFSET)
    report.set(triggerEffect(triggers.left.mode, triggers.left.strength), common + DS_TRIGGER_LEFT_OFFSET)
  }
  // The lights go out as separate frames - the pad's release frame, the colour, then the dots in a
  // report of their own, which is how dualsensectl and SDL set them; `lights` picks which part of
  // the block this report carries. Whether this pad ignores a pattern that shares a report with
  // the colour is still unconfirmed, so nothing depends on that.
  const lights = ['colour', 'dots', 'release'].includes(state.lights) ? state.lights : 'both'
  if (lights !== 'dots' && lights !== 'release') {
    report[common + 1] |= DS_FLAG_LIGHTBAR
    report[common + DS_RGB] = colour[0] || 0
    report[common + DS_RGB + 1] = colour[1] || 0
    report[common + DS_RGB + 2] = colour[2] || 0
  }
  if (lights !== 'colour' && lights !== 'release') {
    report[common + 1] |= DS_FLAG_DOTS
    report[common + DS_DOTS] = pattern | DS_DOT_NO_FADE
  }
  if (lights === 'release') report[common + 1] |= DS_FLAG_RELEASE
  if (bluetooth) addBluetoothCrc(report)
  return report
}

function writeDualsenseReport(hidPath, bluetooth, input) {
  const hid = hidApi()
  const device = hid.openPath(hidPath)
  if (!device) {
    console.warn(`Controller: could not open the pad for output (${hid.error(null)})`)
    return false
  }
  try {
    const report = buildDualsenseReport(bluetooth, { ...(input || {}), seq: runtime.btSeq })
    if (bluetooth) runtime.btSeq = (runtime.btSeq + 1) & 0x0f
    const written = Number(hid.write(device, report, report.length))
    if (written < 0) console.warn(`Controller: output report rejected (${hid.error(device)})`)
    return written > 0
  } finally {
    hid.close(device)
  }
}

// One place for the pad's lights, using the colour and dots the launcher's setting holds. The
// trigger effect is added only when it is being changed, so a light update cannot restart it.
function lightPad(writeTriggers = false) {
  if (!runtime.api || !runtime.gamepad) return
  // The colour goes through SDL: its PS5 driver knows the sequence this pad insists on over
  // Bluetooth (wait out the startup animation, reset the bar, then set the colour) and remembers the
  // colour as the pad's own, so its player-index blue is not painted back over it. The raw report
  // below carries only what SDL has no setting for: the player dots.
  try {
    runtime.api.SDL_SetGamepadLED(runtime.gamepad, ...runtime.leds.colour)
  } catch {
    // lighting is cosmetic; never let it stop the forwarding
  }
  const hidPath = dualsensePath()
  if (!hidPath) return
  const dots = { colour: runtime.leds.colour, pattern: runtime.leds.pattern, lights: 'dots' }
  if (writeTriggers) dots.triggers = runtime.triggers
  if (!writeDualsenseReport(hidPath, !runtime.wired, dots)) return
  console.log(`Controller: ${writeTriggers ? 'trigger effect and pad lights' : 'pad lights'} set`)
}

// main.js registers a callback here so it can load the saved profile when a pad is picked.
function onController(callback) {
  runtime.onController = typeof callback === 'function' ? callback : null
}

// And here, once per pad, for the moment it is unplugged or switched off: the launcher's view
// follows the controller, so it has to hear that the controller has gone.
function onDisconnect(callback) {
  runtime.onDisconnect = typeof callback === 'function' ? callback : null
}

// The colour and dots for the current controller, applied straight away when one is attached.
// leds.js keeps the separate saved profiles.
function setLeds(input) {
  const colour = rgbOf(input && input.colour)
  const pattern = Number(input && input.pattern)
  runtime.leds = {
    colour: colour || DEFAULT_LEDS.colour,
    pattern: Number.isInteger(pattern) && pattern >= 0 && pattern <= 0x1f ? pattern : DEFAULT_LEDS.pattern,
  }
  if (runtime.started && runtime.gamepad) lightPad()
  return { colour: runtime.leds.colour, pattern: runtime.leds.pattern }
}

// The DualSense trigger motors use the same output report as the lights. Other pads ignore this
// setting; it is saved so the effect is ready when a DualSense is connected.
function setTriggers(input) {
  runtime.triggers = cleanTriggers(input)
  if (runtime.started && runtime.gamepad) lightPad(true)
  return { left: { ...runtime.triggers.left }, right: { ...runtime.triggers.right } }
}

// The saved lights written again, for when something else has painted over them: a game reads the
// controller through its own SDL, and that SDL lights the pad as its player 1 (its blue, one dot)
// the moment it opens it. Nothing outside can tell it not to, so the launcher simply writes last.
//
// Written as frames straight to the pad rather than through SDL_SetGamepadLED, which is how the
// dots already go: a colour handed to SDL waits on that driver's own Bluetooth start-up sequence,
// and while another program holds the same pad that wait is long enough for its paint to be the one
// that stays. Written this way each frame lands now, in the order the pad expects — release, colour,
// then the dots.
function relight() {
  if (!runtime.started || !runtime.gamepad) return false
  const hidPath = dualsensePath()
  if (!hidPath) return false
  const bluetooth = !runtime.wired
  const leds = { colour: runtime.leds.colour, pattern: runtime.leds.pattern }
  writeDualsenseReport(hidPath, bluetooth, { ...leds, lights: 'release' })
  writeDualsenseReport(hidPath, bluetooth, { ...leds, lights: 'colour' })
  if (!writeDualsenseReport(hidPath, bluetooth, { ...leds, lights: 'dots' })) return false
  console.log('Controller: pad lights set')
  return true
}

// A report written at the instant SDL opens the pad is silently dropped, so the lights are set
// shortly afterwards, with a second attempt as insurance.
function scheduleLights() {
  for (const delay of LED_DELAYS_MS) {
    setTimeout(() => {
      if (runtime.started && runtime.gamepad) lightPad()
    }, delay)
  }
}

// SDL's device list can go stale when a controller comes back after being unplugged, and it does
// not always list a pad plugged in after start-up, so SDL is restarted while no controller is
// attached. A restart is cheap, and it makes a pad plugged in at any time look like one that was
// there when NetStar Shell started.
function restartInput(now) {
  const api = runtime.api
  if (!api || !runtime.started) return
  if (!runtime.lostAt) runtime.lostAt = now
  if (now - runtime.lostAt < REFRESH_AFTER_MS) return // not for a momentary drop
  if (now - runtime.refreshedAt < REFRESH_EVERY_MS) return
  runtime.refreshedAt = now
  if (!runtime.waiting) {
    runtime.waiting = true
    console.log('Controller bridge: waiting for a controller')
  }
  try {
    api.SDL_Quit()
    applyHints(api) // SDL_Quit drops the hints, and without them the pad returns as player 2
    if (!api.SDL_Init(SDL_INIT_GAMEPAD)) {
      runtime.failure = 'SDL3 could not restart'
      return
    }
    addMappings(api)
    runtime.ours.clear()
    runtime.snapshot = null
  } catch {
    runtime.failure = 'SDL3 could not restart'
  }
}

// Plugging a controller in starts the forwarding, unplugging it takes the virtual pad away again,
// and a cabled controller takes over from a wireless one.
function scan(now) {
  if (now < runtime.nextScan) return
  runtime.nextScan = now + RESCAN_MS

  const ids = gamepadIds()
  learnOwnPad(ids, now)
  for (const id of [...runtime.ours]) if (!ids.includes(id)) runtime.ours.delete(id)

  const pick = pickGamepad(ids)
  if (!pick) {
    // While the phone holds the pad there was no controller to lose: it is not unplugged, nothing is
    // told a controller went away, and SDL is not restarted underneath it either — a restart drops the
    // list of the bridge's own pads, and the virtual pad would come back as a controller.
    const phone = phoneHolding()
    if (!phone && (runtime.gamepad || runtime.target)) {
      console.log('Controller: disconnected')
      if (runtime.onDisconnect) {
        try {
          runtime.onDisconnect()
        } catch {
          // a listener must not stop the pad from going away
        }
      }
    }
    closeGamepad()
    if (!phone) {
      detachTarget()
      restartInput(now)
    }
    return
  }

  runtime.lostAt = 0
  runtime.refreshedAt = 0
  runtime.waiting = false

  if (runtime.gamepadId !== pick.id) {
    closeGamepad()
    runtime.gamepad = pick.handle
    runtime.gamepadId = pick.id
    runtime.wired = pick.wired
    runtime.type = Number(runtime.api.SDL_GetGamepadType(pick.handle))
    const name = runtime.api.SDL_GetGamepadName(pick.handle)
    runtime.name = name ? String(name) : ''
    runtime.guid = guidOf(pick.handle)
    const serial = runtime.api.SDL_GetGamepadSerial(pick.handle)
    const vendor = Number(runtime.api.SDL_GetGamepadVendor(pick.handle)) || 0
    const product = Number(runtime.api.SDL_GetGamepadProduct(pick.handle)) || 0
    // Serial number when the pad exposes one, otherwise the model name. That keeps settings
    // with the same physical pad across transports without creating a new profile per port.
    const identity = serial ? String(serial) : runtime.name || `type-${runtime.type}`
    runtime.key = `${vendor.toString(16).padStart(4, '0')}:${product.toString(16).padStart(4, '0')}:${identity.slice(0, 160)}`
    runtime.nintendo = usesNintendoLabels(runtime.type, runtime.name)
    // The key is worth a line: it is what the saved light profile is filed under, and a pad that
    // reconnects with a different identity is otherwise invisible until its colour falls back.
    console.log(
      `Controller: ${runtime.name || 'gamepad'} over ${pick.wired ? 'USB' : 'Bluetooth'}${runtime.nintendo ? ' (Nintendo layout)' : ''} - key ${runtime.key}`,
    )
    if (runtime.onController) {
      try {
        runtime.onController(runtime.key)
      } catch {
        // a profile lookup must not stop the controller from working
      }
    }
    try {
      runtime.api.SDL_SetGamepadLED(pick.handle, ...runtime.leds.colour) // colour now, dots in a moment
    } catch {
      // lighting is cosmetic; never let it stop the forwarding
    }
    scheduleLights()
  } else {
    runtime.api.SDL_CloseGamepad(pick.handle) // this scan's extra reference to the same pad
    runtime.wired = pick.wired
  }

  if (!runtime.target && !runtime.suspended) attachTarget()
}

// SDL's logical A is the bottom face button. First-party Switch mappings put physical B there,
// so their on-screen-keyboard hints need the Nintendo labels. A third-party pad that reports a
// generic type but names itself a Switch pad is covered too; the connected PowerA does not, and
// its mapping already matches its physical labels.
function usesNintendoLabels(type, name) {
  return NINTENDO_TYPES.has(type) || NINTENDO_NAME.test(name || '')
}

function readTouchpad() {
  const api = runtime.api
  const gamepad = runtime.gamepad
  try {
    if (Number(api.SDL_GetNumGamepadTouchpads(gamepad)) < 1) return null
    const down = koffi.alloc('uint8', 1)
    const x = koffi.alloc('float', 1)
    const y = koffi.alloc('float', 1)
    const pressure = koffi.alloc('float', 1)
    const click = Boolean(api.SDL_GetGamepadButton(gamepad, 20)) // SDL_GAMEPAD_BUTTON_TOUCHPAD
    const ok = api.SDL_GetGamepadTouchpadFinger(gamepad, 0, 0, down, x, y, pressure)
    if (!ok) return { down: false, x: 0, y: 0, pressure: 0, click }
    return {
      down: Boolean(koffi.decode(down, 'uint8')),
      x: Number(koffi.decode(x, 'float')),
      y: Number(koffi.decode(y, 'float')),
      pressure: Number(koffi.decode(pressure, 'float')),
      click,
    }
  } catch {
    return null
  }
}

function readSample() {
  const api = runtime.api
  const gamepad = runtime.gamepad
  const buttons = BUTTON_FLAGS.map((_, index) => (api.SDL_GetGamepadButton(gamepad, index) ? 1 : 0))
  const axes = [
    api.SDL_GetGamepadAxis(gamepad, AXIS.leftX),
    api.SDL_GetGamepadAxis(gamepad, AXIS.leftY),
    api.SDL_GetGamepadAxis(gamepad, AXIS.rightX),
    api.SDL_GetGamepadAxis(gamepad, AXIS.rightY),
    api.SDL_GetGamepadAxis(gamepad, AXIS.leftTrigger),
    api.SDL_GetGamepadAxis(gamepad, AXIS.rightTrigger),
  ]
  return { buttons, axes, touchpad: readTouchpad() }
}

function tick() {
  try {
    scan(Date.now())
    if (!runtime.gamepad || !runtime.target) return
    // While the phone is sending, the pad belongs to it: a real controller plugged in beside it would
    // otherwise overwrite every report the phone writes, and the two would fight for the pad. The
    // phone's own release timer hands it back.
    if (phoneHolding()) return
    runtime.api.SDL_UpdateJoysticks()
    const report = toReport(readSample())
    if (runtime.last && sameReport(report, runtime.last)) return
    runtime.api.vigem_target_x360_update(runtime.client, runtime.target, report)
    runtime.last = report
  } catch (error) {
    stop()
    runtime.failure = `controller bridge stopped: ${String((error && error.message) || error)}`
  }
}

function start() {
  if (runtime.started) return status()
  try {
    runtime.api = load()
  } catch (error) {
    runtime.failure = `controller libraries unavailable: ${String((error && error.message) || error)}`
    return status()
  }

  const api = runtime.api
  try {
    applyHints(api)
    if (!api.SDL_Init(SDL_INIT_GAMEPAD)) {
      runtime.failure = 'SDL3 could not start'
      runtime.api = null
      return status()
    }
    addMappings(api)
    runtime.client = api.vigem_alloc()
    const connected = runtime.client ? Number(api.vigem_connect(runtime.client)) : -1
    if (!runtime.client || connected !== VIGEM_OK) {
      runtime.failure = `ViGEmBus is not available (0x${connected.toString(16)})`
      stop()
      return status()
    }
  } catch (error) {
    runtime.failure = `controller bridge failed to start: ${String((error && error.message) || error)}`
    stop()
    return status()
  }

  runtime.started = true
  runtime.nextScan = 0
  runtime.timer = setInterval(tick, POLL_MS)
  return status()
}

// Leaving a trigger motor programmed after NetStar Shell exits would make the pad feel wrong until it
// is power-cycled. Send an explicit off report while the device is still open.
function clearTriggers() {
  if (!runtime.api || !runtime.gamepad) return
  const hidPath = dualsensePath()
  if (!hidPath) return
  writeDualsenseReport(hidPath, !runtime.wired, {
    colour: runtime.leds.colour,
    pattern: runtime.leds.pattern,
    triggers: { left: { mode: 'off', strength: 0 }, right: { mode: 'off', strength: 0 } },
  })
}

function stop() {
  if (runtime.timer) {
    clearInterval(runtime.timer)
    runtime.timer = null
  }
  if (phoneTimer) {
    clearTimeout(phoneTimer)
    phoneTimer = null
  }
  try {
    clearTriggers()
  } catch {
    // the device may already be gone
  }
  try {
    detachTarget()
  } catch {
    // the driver is going away with us
  }
  closeGamepad()
  const api = runtime.api
  try {
    if (api && runtime.client) {
      api.vigem_disconnect(runtime.client)
      api.vigem_free(runtime.client)
    }
  } catch {
    // already gone
  }
  try {
    if (api) api.SDL_Quit()
  } catch {
    // already gone
  }
  runtime.client = null
  runtime.api = null
  runtime.started = false
}

// The pad's current state, for other input consumers (pointer.js): the same sample the virtual pad
// gets, or null when no controller is attached.
function read() {
  if (!runtime.started || !runtime.api || !runtime.gamepad) return null
  try {
    runtime.api.SDL_UpdateJoysticks()
    return { name: runtime.name, wired: runtime.wired, nintendo: runtime.nintendo, ...readSample() }
  } catch {
    return null
  }
}

// SDL's own battery reading: a Bluetooth controller reports a percentage and whether it is charging,
// and a cabled one reports that it runs from the cable. SDL_PowerState: 0 unknown, 1 on battery, 2 no
// battery, 3 charging, 4 charged, with -1 for a failure.
const POWER_STATES = ['unknown', 'discharging', 'wired', 'charging', 'full']
const MAX_PADS = 4

// The charge of up to four controllers, for the launcher's header. The pad the bridge holds is read on
// its own handle; any other pad is opened for the reading and closed again, and the bridge's own
// virtual pad is skipped the same way the bridge skips it.
function batteries() {
  if (!runtime.started || !runtime.api) return []
  const api = runtime.api
  const reading = (handle) => {
    const percent = koffi.alloc('int', 1)
    const state = koffi.alloc('int', 1)
    if (api.SDL_GetGamepadPowerInfo(handle, percent, state) < 0) return { percent: null, state: 'unknown' }
    const charge = koffi.decode(percent, 'int')
    return {
      // A pad with no reading of its own (a cabled one, or one SDL does not know) comes back as -1.
      percent: charge >= 0 ? Math.min(100, charge) : null,
      state: POWER_STATES[koffi.decode(state, 'int')] || 'unknown',
    }
  }
  const pads = []
  try {
    api.SDL_UpdateJoysticks()
    for (const id of gamepadIds()) {
      if (runtime.ours.has(id)) continue
      if (id === runtime.gamepadId && runtime.gamepad) {
        pads.push({ name: runtime.name || 'Controller', ...reading(runtime.gamepad) })
      } else {
        const handle = api.SDL_OpenGamepad(id)
        if (!handle) continue
        try {
          const name = api.SDL_GetGamepadName(handle) || 'Controller'
          pads.push({ name, ...reading(handle) })
        } finally {
          api.SDL_CloseGamepad(handle)
        }
      }
      if (pads.length >= MAX_PADS) break
    }
  } catch {
    return pads
  }
  return pads
}

function status() {
  return {
    running: runtime.started,
    pad: Boolean(runtime.target),
    suspended: runtime.suspended,
    controller: runtime.name,
    key: runtime.key,
    guid: runtime.guid || '',
    transport: runtime.gamepad ? (runtime.wired ? 'USB' : 'Bluetooth') : '',
    nintendo: runtime.nintendo,
    // Whether the pad the launcher holds is still open to it: an emulator that takes the controller
    // for itself leaves this false while its window is in front.
    connected: runtime.gamepad ? Boolean(runtime.api.SDL_GetGamepadConnectionState(runtime.gamepad)) : false,
    // A controller is plugged in and open here. The bridge's own pad is a different question: it is
    // taken away while an emulator reads the controller itself, so it cannot say whether one is here.
    attached: Boolean(runtime.gamepad),
    // The phone is driving the virtual pad, so there is a pad even with no controller plugged in.
    phone: phoneHolding(),
    failure: runtime.failure,
  }
}

// What this pad's dots can do, for the launcher's panel.
function ledCaps() {
  return { mirrored: ledsMirrored() }
}

module.exports = {
  start,
  stop,
  status,
  batteries,
  setBridgeSuspended,
  setLeds,
  setTriggers,
  relight,
  ledCaps,
  onController,
  onDisconnect,
  toReport,
  phonePad,
  read,
  buildDualsenseReport,
  ownPadIndex,
}
