'use strict'

// The desktop pointer and a few shortcuts, from a controller: the job JoyXoff used to do through
// the virtual pad, done by NetStar Shell itself.
//
// The left stick moves the cursor; the south face button (X on a DualSense, A on an Xbox pad) holds
// the left mouse button and the east face (Circle, B) holds the right; the right stick scrolls — up
// and down for the Y axis, side to side for the X — L1/R1 step along the launcher's tabs while it is
// open and go back and forward with Alt+Left / Alt+Right while Brave is in front, L2/R2 step along
// the kind chips under those tabs and, under Entertainment's Adult chip, the sorts below them (L2
// forwards, R2 back), and a DualShock/DualSense touchpad drags
// the cursor and clicks like a laptop trackpad. Everything goes through sendinput.js, so it is ordinary mouse
// and keyboard input to Windows: whatever has focus gets it.
//
// Four things keep it out of the way. A fullscreen window in front (a game, a video, F11) switches
// it off, using the same test the bar uses to step aside; a pad owner — an emulator, or a PC game
// that asked for the guard — puts it aside while that program is open, because those read the pad
// themselves;
// the on-screen keyboard pauses it while that is up; and the launcher's settings have a switch.
// In every case a held mouse button is let go first, so a trigger held when a game comes up
// cannot leave the desktop in a drag.

const path = require('node:path')
const { app } = require('electron')
const { readJson, writeJson } = require('./store-file')

const brave = require('./brave')
const fullscreen = require('./fullscreen')
const gamepad = require('./gamepad')
const sendinput = require('./sendinput')

const TICK_MS = 16 // one tick, the pace the stick is sampled at
const DEADZONE = 0.15 // of full radial stick travel, unless the saved setting says otherwise
const CURVE = 1.3 // cursor response exponent; above 1 gives finer control near the centre
const SCROLL_UNITS = 6 // wheel units per tick at full deflection; 120 is one notch
const SCROLL_RISE = 0.22 // of the way to the stick's speed each tick, so a push accelerates
const SCROLL_FALL = 0.4 // of it given up each tick when the stick eases off, so it settles
const SCROLL_COAST = 0.72 // a flick keeps this much of its speed for the tick after it is let go
const SCROLL_REVERSE = 0.55 // turning the stick round stops the wheel first, then starts it back
const SCROLL_MAX = 120 // one notch at the most in a tick, however fast the stick comes back
const TRIGGER_ON = 0.5 // of full trigger travel
const TRIGGER_RELEASE = 0.08 // a little hysteresis keeps a noisy trigger from chattering
const TRIGGER_MARGIN = 0.1 // how far above its learned rest a trigger must rise
const TRIGGER_REST_MAX = 0.7 // ignore a held trigger while learning the resting pressure
const TRIGGER_LEARN = 0.02 // slow enough that a real press is not mistaken for drift
const FULLSCREEN_CHECK_MS = 500 // walking the window list is not a per-tick job
const TOUCHPAD_PIXELS = 900 // cursor pixels per full touchpad-width of travel

// speed is mickeys (roughly pixels) per tick at full deflection, so 18 is about 1100 px a second.
// scroll is wheel units per tick at full deflection and spin is the share of the way to that speed
// the wheel takes each tick, so a high spin snaps to speed and a low one eases into it.
const DEFAULTS = { enabled: true, speed: 18, deadzone: DEADZONE, curve: CURVE, scroll: SCROLL_UNITS, spin: SCROLL_RISE }

const VK_ALT = 0x12
const VK_LEFT = 0x25
const VK_RIGHT = 0x27

// SDL's button order, as gamepad.js reads it, and its axis order. The face buttons are read by
// position rather than by letter: the same button is A on an Xbox pad and X on a DualSense.
const BUTTON_SOUTH = 0 // X on a DualSense, A on an Xbox pad: the left mouse button
const BUTTON_EAST = 1 // Circle on a DualSense, B on an Xbox pad: the right mouse button
const BUTTON_LEFT_SHOULDER = 9
const BUTTON_RIGHT_SHOULDER = 10
const BUTTON_DPAD_UP = 11
const BUTTON_DPAD_DOWN = 12
const BUTTON_DPAD_LEFT = 13
const BUTTON_DPAD_RIGHT = 14
const AXIS = { leftX: 0, leftY: 1, rightX: 2, rightY: 3, leftTrigger: 4, rightTrigger: 5 }
let cache = null

const runtime = {
  send: null, // sendinput, once the module has started
  settings: { ...DEFAULTS },
  timer: null,
  read: null, // where a sample comes from; gamepad.read unless a test passes its own
  launcherOpen: () => false, // the launcher is a fullscreen window of our own, not a game
  onLauncherNav: () => {}, // where a shoulder press goes while the launcher is open
  onLauncherKind: () => {}, // where a trigger press goes: the kind chips under the tabs
  keyboardOpen: () => false, // the on-screen keyboard owns the pad while it is up
  panelOpen: () => false, // the shell's own card is up: the pad is the card's, not the desktop's
  padOwned: false, // a pad owner (Play, an emulator) has the pad, so the mapping stands aside
  leftDown: false,
  rightDown: false,
  triggerLeft: false,
  triggerRight: false,
  triggerRest: { left: 0, right: 0 },
  triggerReady: false,
  padName: '',
  lastButtons: [],
  touchpadPosition: null,
  // The wheel speed the stick is asking for, eased toward it each tick, and the part of a wheel
  // unit that was not whole yet.
  scroll: { x: 0, y: 0 },
  scrollCarry: { x: 0, y: 0 },
  fullscreenAt: 0,
  fullscreen: false,
  failure: '',
}

function filePath() {
  return path.join(app.getPath('userData'), 'pointer.json')
}

// Anything missing or wrong falls back to the default, so a hand-edited file cannot leave the
// pointer switched off with no way to reach the menu.
function clean(input) {
  const enabled = input && typeof input.enabled === 'boolean' ? input.enabled : DEFAULTS.enabled
  const speed = Number(input && input.speed)
  const deadzone = Number(input && input.deadzone)
  const curve = Number(input && input.curve)
  const scroll = Number(input && input.scroll)
  const spin = Number(input && input.spin)
  return {
    enabled,
    speed: Number.isFinite(speed) ? Math.max(4, Math.min(40, Math.round(speed))) : DEFAULTS.speed,
    deadzone: Number.isFinite(deadzone)
      ? Math.max(0.02, Math.min(0.4, Math.round(deadzone * 100) / 100))
      : DEFAULTS.deadzone,
    curve: Number.isFinite(curve) ? Math.max(1, Math.min(2, Math.round(curve * 100) / 100)) : DEFAULTS.curve,
    scroll: Number.isFinite(scroll) ? Math.max(1, Math.min(24, Math.round(scroll))) : DEFAULTS.scroll,
    spin: Number.isFinite(spin) ? Math.max(0.05, Math.min(1, Math.round(spin * 100) / 100)) : DEFAULTS.spin,
  }
}

async function get() {
  if (cache) return cache
  cache = clean(await readJson(filePath(), DEFAULTS))
  return cache
}

// The switch, speed and pointer feel in the launcher's settings. The change applies at the next tick.
async function set(input) {
  const next = clean({ ...(await get()), ...input })
  cache = next
  runtime.settings = next
  try {
    await writeJson(filePath(), next)
  } catch {
    // The choice still applies for this session even if it cannot be written.
  }
  return next
}

function setButton(wanted, down, up, field) {
  if (wanted === runtime[field]) return
  runtime[field] = wanted
  sendinput.mouse(wanted ? down : up)
}

// Lets go of anything held, so turning the mapping off mid-drag does not leave a button down.
function release() {
  setButton(false, sendinput.FLAGS.leftDown, sendinput.FLAGS.leftUp, 'leftDown')
  setButton(false, sendinput.FLAGS.rightDown, sendinput.FLAGS.rightUp, 'rightDown')
  runtime.triggerLeft = false
  runtime.triggerRight = false
  // Re-learn the resting pressure when input resumes; otherwise a trigger held while paused can
  // look like a fresh click on the first sample after re-enabling.
  runtime.triggerReady = false
  runtime.lastButtons = []
  runtime.touchpadPosition = null
  // A paused wheel does not come back with momentum it built up before the pause.
  runtime.scroll = { x: 0, y: 0 }
  runtime.scrollCarry = { x: 0, y: 0 }
}

// A finger on the pad is a relative pointer, and the pad's own click is a left click. Returns
// whether that click is held so it can share the same left-button state as R2.
function touchpadStep(sample) {
  const touchpad = sample && sample.touchpad
  if (!touchpad) {
    runtime.touchpadPosition = null
    return false
  }
  const click = Boolean(touchpad.click)
  if (!touchpad.down) {
    runtime.touchpadPosition = null
    return click
  }
  if (runtime.touchpadPosition) {
    const dx = Math.round((touchpad.x - runtime.touchpadPosition.x) * TOUCHPAD_PIXELS)
    const dy = Math.round((touchpad.y - runtime.touchpadPosition.y) * TOUCHPAD_PIXELS)
    if (dx || dy) sendinput.move(dx, dy)
  }
  runtime.touchpadPosition = { x: touchpad.x, y: touchpad.y }
  return click
}

// One sample in, what to do this tick out. Stick values arrive as -32768..32767 with up negative;
// the cursor grows downward, so the Y value is used as it is. The dead zone is radial, not one
// axis at a time, so a diagonal drift cannot sneak past two smaller per-axis tests. The wheel
// counts up away from the user, which is a push up on the stick.
function shapedStick(axisX, axisY, deadzone, curve) {
  const x = Number(axisX) / 32767 || 0
  const y = Number(axisY) / 32767 || 0
  const magnitude = Math.hypot(x, y)
  if (!magnitude || magnitude <= deadzone) return { x: 0, y: 0 }
  const travel = Math.min(1, (magnitude - deadzone) / Math.max(0.01, 1 - deadzone))
  const shaped = Math.pow(travel, curve)
  return { x: (x / magnitude) * shaped, y: (y / magnitude) * shaped }
}

function plan(sample, settings) {
  const axes = (sample && sample.axes) || []
  const buttons = (sample && sample.buttons) || []
  const deadzone = Number(settings.deadzone) || DEADZONE
  const curve = Number(settings.curve) || CURVE
  const left = shapedStick(axes[AXIS.leftX], axes[AXIS.leftY], deadzone, curve)
  // The pointer gets the response curve; the wheel keeps its linear response after the dead zone.
  const right = shapedStick(axes[AXIS.rightX], axes[AXIS.rightY], deadzone, 1)
  // R2 is the left mouse button and L2 is the right one, as in the original mapping.
  const leftLevel = Math.max(0, Math.min(1, Number(axes[AXIS.rightTrigger]) / 32767 || 0))
  const rightLevel = Math.max(0, Math.min(1, Number(axes[AXIS.leftTrigger]) / 32767 || 0))
  return {
    dx: Math.round(left.x * settings.speed),
    dy: Math.round(left.y * settings.speed),
    // The wheel counts up away from the user and right from the left: a push down or left is a
    // smaller number, so the vertical axis is inverted and the horizontal one is not.
    scrollX: right.x * (Number(settings.scroll) || SCROLL_UNITS),
    scrollY: -right.y * (Number(settings.scroll) || SCROLL_UNITS),
    leftLevel,
    rightLevel,
    left: leftLevel > TRIGGER_ON,
    right: rightLevel > TRIGGER_ON,
    back: Boolean(buttons[BUTTON_LEFT_SHOULDER]),
    forward: Boolean(buttons[BUTTON_RIGHT_SHOULDER]),
  }
}

// A trigger that rests above zero is drift, not a click. Learn the resting pressure slowly while
// the trigger is released, then require the press to rise clear of it. Once pressed, release a
// little lower than the press point so a noisy trigger cannot chatter the mouse button.
function triggerThreshold(rest) {
  return Math.min(0.85, Math.max(TRIGGER_ON, rest + TRIGGER_MARGIN))
}

function triggerPressed(level, rest, held) {
  const threshold = triggerThreshold(rest)
  return level > (held ? Math.max(0, threshold - TRIGGER_RELEASE) : threshold)
}

function learnTrigger(rest, level, held) {
  if (held) return rest
  const sample = Math.min(level, TRIGGER_REST_MAX)
  return rest + (sample - rest) * TRIGGER_LEARN
}

// The launcher fills the display while it is open, so only a fullscreen window seen while the
// launcher is away counts as a game.
function suppressed(now) {
  if (now - runtime.fullscreenAt < FULLSCREEN_CHECK_MS) return runtime.fullscreen
  runtime.fullscreenAt = now
  runtime.fullscreen = !runtime.launcherOpen() && fullscreen.isFullscreenOnPrimary()
  return runtime.fullscreen
}

// A hand on a wheel does not start at full speed: it spins up while the stick is held and eases off
// when it is let go, with a little of the last push carried over. This is that ramp, in wheel units
// per tick, moving toward what the stick is asking for.
function easeScroll(current, target, spin) {
  if (!target) {
    const coasted = current * SCROLL_COAST
    return Math.abs(coasted) < 0.04 ? 0 : coasted
  }
  // The setting is the spin-up; letting go and turning round keep their own pace relative to it, so
  // a gentler wheel also settles and reverses more gently.
  const rise = Number(spin) || SCROLL_RISE
  // Turning the stick round stops the wheel on the spot and starts it the other way, rather than
  // carrying the old direction on for another third of a second.
  const rate =
    current * target < 0
      ? Math.min(1, rise * (SCROLL_REVERSE / SCROLL_RISE))
      : Math.abs(target) > Math.abs(current)
        ? rise
        : Math.min(1, rise * (SCROLL_FALL / SCROLL_RISE))
  const next = current + (target - current) * rate
  return Math.abs(next) < 0.02 ? 0 : next
}

// Whole wheel units for this tick, with the fraction kept for the next one: a light push of the stick
// then scrolls one notch every few ticks instead of rounding away to nothing, and a flick that is
// slowing down ends on a whole notch rather than stopping mid-way.
function takeWheel(axis) {
  const total = runtime.scroll[axis] + runtime.scrollCarry[axis]
  const whole = Math.trunc(total)
  runtime.scrollCarry[axis] = total - whole
  return Math.max(-SCROLL_MAX, Math.min(SCROLL_MAX, whole))
}

function tick() {
  const sample = runtime.read ? runtime.read() : null

  // A pad owner has the pad, so the mapping lets go — except while NetStar Shell's own launcher is in
  // front, which is opened from the pad and has to stay usable with it.
  const owned = runtime.padOwned && !runtime.launcherOpen()
  // The card the guide button opens reads the same stick and face buttons as a menu of its own, so
  // the mapping stands down while it is up: otherwise one push of the stick both walks the card and
  // drags the desktop cursor along with it, and A clicks whatever sits behind the card as well as
  // choosing the row. The mouse itself still works on the card, which is a desk's way in.
  if (
    !runtime.settings.enabled ||
    !sample ||
    runtime.keyboardOpen() ||
    runtime.panelOpen() ||
    owned ||
    suppressed(Date.now())
  ) {
    release()
    if (!sample) {
      runtime.triggerReady = false
      runtime.padName = ''
    }
    return
  }

  const step = plan(sample, runtime.settings)
  if (step.dx || step.dy) sendinput.move(step.dx, step.dy)
  runtime.scroll.x = easeScroll(runtime.scroll.x, step.scrollX, runtime.settings.spin)
  runtime.scroll.y = easeScroll(runtime.scroll.y, step.scrollY, runtime.settings.spin)
  const wheelY = takeWheel('y')
  const wheelX = takeWheel('x')
  if (wheelY) sendinput.wheel(wheelY)
  if (wheelX) sendinput.hwheel(wheelX)

  // A trigger can rest high enough to look pressed on the first sample. Capture that sample before
  // deciding, so a drifting trigger does not click once when the pointer starts or a pad reconnects.
  if (!runtime.triggerReady || runtime.padName !== (sample.name || '')) {
    runtime.padName = sample.name || ''
    runtime.triggerRest.left = Math.min(TRIGGER_REST_MAX, step.leftLevel)
    runtime.triggerRest.right = Math.min(TRIGGER_REST_MAX, step.rightLevel)
    runtime.triggerReady = true
  }

  const leftTrigger = triggerPressed(step.leftLevel, runtime.triggerRest.left, runtime.triggerLeft)
  const rightTrigger = triggerPressed(step.rightLevel, runtime.triggerRest.right, runtime.triggerRight)
  runtime.triggerRest.left = learnTrigger(runtime.triggerRest.left, step.leftLevel, leftTrigger)
  runtime.triggerRest.right = learnTrigger(runtime.triggerRest.right, step.rightLevel, rightTrigger)
  // A trigger held since the last tick is not a new tab step.
  const triggerStepLeft = leftTrigger && !runtime.triggerLeft
  const triggerStepRight = rightTrigger && !runtime.triggerRight
  runtime.triggerLeft = leftTrigger
  runtime.triggerRight = rightTrigger

  // The face buttons click, held for a drag rather than tapped: the menu a right click opens belongs
  // under the button the hand is already on. The triggers are no longer mouse buttons — they change
  // the launcher's tabs, below.
  const held = sample.buttons || []
  const faceLeft = Boolean(held[BUTTON_SOUTH])
  const faceRight = Boolean(held[BUTTON_EAST])
  const touchpadClick = touchpadStep(sample)
  setButton(faceLeft || touchpadClick, sendinput.FLAGS.leftDown, sendinput.FLAGS.leftUp, 'leftDown')
  setButton(faceRight, sendinput.FLAGS.rightDown, sendinput.FLAGS.rightUp, 'rightDown')

  // Held shoulders and triggers would fire a new step every tick; only a fresh press counts. With
  // the launcher open, L1/R1 and L2/R2 move along the tabs under the search bar, so a controller
  // never has to reach for the stick to change tabs. Outside the launcher the shoulders keep their
  // own job, browser back/forward, which is intentionally Brave-only.
  const launcher = runtime.launcherOpen()
  const back = step.back && !runtime.lastButtons[BUTTON_LEFT_SHOULDER]
  const forward = step.forward && !runtime.lastButtons[BUTTON_RIGHT_SHOULDER]
  if (launcher) {
    if (back) runtime.onLauncherNav('left')
    if (forward) runtime.onLauncherNav('right')
    // The triggers walk the kind chips under the tabs — Stores, Titles, Web in Games, and the chips
    // of the section that is showing — not the tabs themselves, which is what the shoulders are for.
    // L2 moves right along the row and R2 moves left, each wrapping at its own end: that is the way
    // round the fingers sit on the triggers.
    if (triggerStepLeft) runtime.onLauncherKind('right')
    if (triggerStepRight) runtime.onLauncherKind('left')
  } else {
    if (back && brave.isForeground()) sendinput.press(VK_LEFT, [VK_ALT])
    if (forward && brave.isForeground()) sendinput.press(VK_RIGHT, [VK_ALT])
  }
  runtime.lastButtons = held
}

// The emulators read the pad themselves, so the mapping stands aside while one is open: its buttons
// are that program's, not the desktop's, and a mouse button held as it opened
// is let go rather than left down behind it. The launcher is the exception, since the pad opens it.
function setPadOwned(on) {
  const next = Boolean(on)
  if (runtime.padOwned === next) return status()
  runtime.padOwned = next
  if (next) release()
  return status()
}

function start(options) {
  if (runtime.timer) return status()
  runtime.read = (options && options.sample) || (() => gamepad.read())
  runtime.launcherOpen = (options && options.launcherOpen) || (() => false)
  runtime.onLauncherNav = (options && options.onLauncherNav) || (() => {})
  runtime.onLauncherKind = (options && options.onLauncherKind) || (() => {})
  runtime.keyboardOpen = (options && options.keyboardOpen) || (() => false)
  runtime.panelOpen = (options && options.panelOpen) || (() => false)
  try {
    sendinput.ready()
    runtime.send = true
  } catch (error) {
    runtime.failure = `mouse and keyboard input unavailable: ${String((error && error.message) || error)}`
    return status()
  }
  get().then((saved) => {
    runtime.settings = saved
  })
  runtime.timer = setInterval(tick, TICK_MS)
  return status()
}

function stop() {
  if (runtime.timer) {
    clearInterval(runtime.timer)
    runtime.timer = null
  }
  release()
  runtime.send = null
}

function status() {
  return { running: Boolean(runtime.timer), failure: runtime.failure, padOwned: runtime.padOwned, settings: runtime.settings }
}

module.exports = { get, set, start, stop, status, plan, setPadOwned }
