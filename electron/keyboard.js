'use strict'

// The on-screen keyboard: a controller-navigable key grid that types into whatever window has
// focus. It follows the PS3 XMB keyboard: a
// large staggered key grid, a text preview with a caret above it, and a hint line. The window never
// takes focus (focusable: false, shown inactive), ignores the mouse, and every key goes out through
// SendInput, so it works system-wide instead of only inside NetStar Shell.
//
// Controls: D-pad moves, A types the selected key, X is backspace, Y is space, R3 is
// shift (tap for one key, double-tap to lock), the right stick moves the window around, and B closes
// it. L3, the left stick's click, opens it from anywhere and closes it again, the same toggle
// Ctrl+Alt+K is; B closes it too.
//
// In PIN mode there is no key to walk to: the pad is drawn like the keypad Windows 11 shows when a
// controller is plugged in at sign-in, and each button types the digit on its cap. View is backspace,
// A is Enter, and B closes it.

const path = require('node:path')
const { BrowserWindow, ipcMain, screen } = require('electron')

const gamepad = require('./gamepad')
const screenChoice = require('./screen-choice')
const sendinput = require('./sendinput')
const ui = require('./ui')

const PAD_MS = 16
const NAV_FIRST_MS = 400 // a held D-pad direction waits this long before repeating
const NAV_REPEAT_MS = 120
const MOVE_DEADZONE = 0.2
const MOVE_PER_TICK = 14 // the right stick's window movement, px per tick at full deflection
// The window is the panel's own size at scale 1: the message line, the six key rows and the hint
// line, with a few pixels of slack. The page scales itself from the window's width, so a smaller
// display shrinks the whole grid into the window instead of clipping it.
const WIDTH = 872
const HEIGHT = 470

const BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  BACK: 4,
  L3: 7,
  R3: 8,
  L1: 9,
  R1: 10,
  UP: 11,
  DOWN: 12,
  LEFT: 13,
  RIGHT: 14,
}
// SDL reports the two triggers as axes, not buttons: left is axis 4, right is axis 5, and each runs
// from 0 to 32767. Half travel counts as pressed, so a light pull is enough.
const TRIGGER_AXIS = { L2: 4, R2: 5 }
const TRIGGER_ON = 16384
const ZOOM_STEP = 0.1
const ZOOM_MIN = 0.6
const ZOOM_MAX = 2
const DIRECTIONS = [
  [BUTTON.UP, 'up'],
  [BUTTON.DOWN, 'down'],
  [BUTTON.LEFT, 'left'],
  [BUTTON.RIGHT, 'right'],
]

const runtime = {
  win: null,
  open: false,
  timer: null,
  lastButtons: [],
  nav: null, // the direction being repeated, and when it next fires
  navAt: 0,
  nintendo: null, // whether the hint labels need Nintendo's swapped face buttons
  mode: 'text', // 'text' for the full grid, 'pin' for the controller pad
  // What the field with the focus asks for. L3 and the shortcut open this pad, so a PIN box gets the
  // controller pad and every other field the full grid, without the player choosing it.
  ask: 'text',
  zoom: 1, // the size the player last set with L2 and R2, kept from one open to the next
  l2: false, // the triggers are read on their edge, so a held one zooms once
  r2: false,
  // Whether a game or emulator has the pad in front. It comes from the main process's watcher, which
  // is the only place that reads the window list; the keyboard is nothing for a game to answer.
  padOwner: false,
}

function isOpen() {
  return runtime.open
}

// Every other window hears the keyboard come and go: the launcher draws its global search while the
// keyboard is up, and puts it away when it closes.
function announce() {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win === runtime.win || win.isDestroyed()) continue
    win.webContents.send('shell:keyboard', runtime.open)
  }
}

// A pad owner in front — Play, an emulator, a guarded game — keeps the stick click: L3 is a button the
// game reads too, and a keyboard over it would be the one thing it cannot answer. The suspend flag is
// not the same test: RetroArch plays through the bridge's pad, so it never suspends it.
function setPadOwner(value) {
  runtime.padOwner = Boolean(value)
}

function sendAction(action) {
  if (runtime.win && !runtime.win.isDestroyed()) runtime.win.webContents.send('keyboard:action', action)
}

function sendHint(nintendo) {
  if (runtime.win && !runtime.win.isDestroyed()) runtime.win.webContents.send('keyboard:hint', Boolean(nintendo))
}

function sendMode() {
  if (runtime.win && !runtime.win.isDestroyed()) runtime.win.webContents.send('keyboard:mode', runtime.mode)
}

function frame() {
  const { scale, area } = ui.metrics()
  const margin = Math.round(24 * scale)
  const width = Math.max(320, Math.min(Math.round(WIDTH * scale * runtime.zoom), area.width - margin * 2))
  const height = Math.max(260, Math.min(Math.round(HEIGHT * scale * runtime.zoom), area.height - margin * 2))
  return {
    x: Math.round(area.x + Math.max(0, (area.width - width) / 2)),
    y: Math.round(area.y + Math.max(0, (area.height - height) / 2)),
    width,
    height,
  }
}

function create() {
  const initial = frame()
  runtime.win = new BrowserWindow({
    ...initial,
    width: initial.width,
    height: initial.height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    // Never takes focus from the window the text is going to, the way NetStar Shell's WS_EX_NOACTIVATE
    // keyboard does not.
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'keyboard-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  // A controller drives it; a click would land in whatever is underneath, not on a key.
  runtime.win.setIgnoreMouseEvents(true)
  // The grid is the core's, shared with Play and any later program; this window and its typing are
  // NetStar Shell's door into it.
  runtime.win.loadFile(path.join(__dirname, '..', 'vendor', 'netstar-core', 'src', 'keyboard', 'index.html'))
  runtime.win.on('closed', () => {
    runtime.win = null
    runtime.open = false
    announce()
  })
}

// The launcher says which pad the focused field wants each time the focus moves. A PIN box asks for
// the controller pad; everything else asks for the full grid.
function ask(mode) {
  const wanted = mode === 'pin' ? 'pin' : 'text'
  runtime.ask = wanted
  // Already up: a PIN box taking the focus switches the pad in place rather than needing a second
  // press, and the digits it holds are the ones for the field now being typed into.
  if (runtime.open && runtime.mode !== wanted) open(wanted)
}

function open(mode) {
  // A caller that names a pad gets it; L3 and the shortcut name none, so the field's own wish wins.
  const asked = mode === 'pin' || mode === 'text' ? mode : runtime.ask
  const wanted = asked === 'pin' ? 'pin' : 'text'
  if (runtime.open) {
    // Already up: a different pad is the only news, and switching starts the new one fresh.
    if (runtime.mode !== wanted) {
      runtime.mode = wanted
      sendMode()
      sendAction('reset')
    }
    return
  }
  if (!runtime.win) create()
  runtime.mode = wanted
  runtime.open = true
  announce()
  runtime.nav = null
  runtime.nintendo = null
  // Opening from a press (A in Settings) must not type that press: whatever is down now is the
  // baseline the first poll compares against.
  const opening = gamepad.read()
  runtime.lastButtons = (opening && opening.buttons) || []
  // A trigger held while the keyboard opens is the baseline too, not a zoom.
  const openingAxes = (opening && opening.axes) || []
  runtime.l2 = Number(openingAxes[TRIGGER_AXIS.L2] || 0) > TRIGGER_ON
  runtime.r2 = Number(openingAxes[TRIGGER_AXIS.R2] || 0) > TRIGGER_ON
  // Nothing is put away here: the keyboard never takes focus itself, so the window that was in
  // front — the launcher and the field in it as much as any app — keeps the keyboard and is what the
  // keys are typed into.

  runtime.win.setBounds(frame())
  const show = () => {
    if (!runtime.win || runtime.win.isDestroyed()) return
    sendMode()
    sendAction('reset')
    sendHint(false)
    runtime.win.showInactive()
    runtime.win.setAlwaysOnTop(true, 'screen-saver')
    // Settled here rather than at creation: Windows can show a hidden, frameless window at the top
    // left instead of where it was placed, and only does the right thing once it is on screen.
    ui.settle(runtime.win, frame)
  }
  if (runtime.win.webContents.isLoading()) runtime.win.webContents.once('did-finish-load', show)
  else show()
}

function close() {
  runtime.open = false
  runtime.nav = null
  if (runtime.win && !runtime.win.isDestroyed()) runtime.win.hide()
  announce()
}

function toggle() {
  if (runtime.open) close()
  else open()
}

// L2 and R2 make the whole keyboard smaller or larger, a step at a time, and the page scales its
// keys from the window's width, so the grid grows with it instead of leaving empty space.
function zoomBy(delta) {
  const next = Math.round((runtime.zoom + delta) * 10) / 10
  const clamped = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next))
  if (clamped === runtime.zoom) return
  runtime.zoom = clamped
  relayoutKeyboard()
}

// The right stick drags the window, with a radial deadzone so a resting stick leaves it alone.
function relayoutKeyboard() {
  if (!runtime.open || !runtime.win || runtime.win.isDestroyed()) return
  runtime.win.setBounds(frame())
}

function moveWindow(axes) {
  if (!runtime.win || runtime.win.isDestroyed()) return
  const x = Number(axes[2]) / 32767
  const y = Number(axes[3]) / 32767
  const travel = Math.hypot(x, y)
  if (travel < MOVE_DEADZONE) return
  const scale = Math.min(1, (travel - MOVE_DEADZONE) / (1 - MOVE_DEADZONE)) / travel
  const step = Math.round(MOVE_PER_TICK * ui.metrics().scale)
  const dx = Math.round(x * scale * step)
  const dy = Math.round(y * scale * step)
  if (!dx && !dy) return

  const bounds = runtime.win.getBounds()
  const area = screenChoice.workArea()
  const target = frame()
  // The size comes from the frame, never from the window's own bounds. On a scaled display Windows
  // rounds the width and height up by a pixel on every move, so a window pushed against the edge grew
  // a little each time — and the page scaled its keys up with it.
  runtime.win.setBounds({
    x: Math.max(area.x, Math.min(area.x + area.width - bounds.width, bounds.x + dx)),
    y: Math.max(area.y, Math.min(area.y + area.height - bounds.height, bounds.y + dy)),
    width: target.width,
    height: target.height,
  })
}

function poll() {
  const sample = gamepad.read()
  const buttons = (sample && sample.buttons) || []
  const now = Date.now()
  const pressed = (button) => Boolean(buttons[button]) && !runtime.lastButtons[button]
  const nintendo = Boolean(sample && sample.nintendo)
  if (nintendo !== runtime.nintendo) {
    runtime.nintendo = nintendo
    sendHint(nintendo)
  }

  if (!runtime.open) {
    // L3 opens it from anywhere, so it needs no other button held with it. Nothing else in NetStar Shell
    // uses the stick click, and the press is read on its edge so holding it cannot reopen the
    // keyboard the moment it is closed. A pad owner in front — Play, an emulator, a guarded game —
    // is the exception: there the stick click belongs to whatever is playing, and a keyboard over
    // the game would be the one thing it cannot answer. Both answers have to be away: the suspend
    // flag covers the owner that left the bridge's pad alone, and the owner flag covers the one that
    // plays through it, which is every emulator including RetroArch.
    if (!runtime.padOwner && !gamepad.status().suspended && pressed(BUTTON.L3)) open()
    runtime.lastButtons = buttons
    return
  }

  const axes = (sample && sample.axes) || []
  const l2 = Number(axes[TRIGGER_AXIS.L2] || 0) > TRIGGER_ON
  const r2 = Number(axes[TRIGGER_AXIS.R2] || 0) > TRIGGER_ON

  if (runtime.mode === 'pin') {
    // Windows 11's controller keypad: every button types the digit printed on it, so none of the
    // D-pad's walk or the shoulders' word pick belongs here. The face buttons keep their places,
    // not their letters: 9 is the top one, 0 the left, whichever pad is plugged in.
    const top = nintendo ? BUTTON.X : BUTTON.Y
    const left = nintendo ? BUTTON.Y : BUTTON.X
    if (pressed(BUTTON.UP)) sendAction('type:1')
    if (pressed(BUTTON.LEFT)) sendAction('type:2')
    if (pressed(BUTTON.DOWN)) sendAction('type:3')
    if (pressed(BUTTON.RIGHT)) sendAction('type:4')
    if (l2 && !runtime.l2) sendAction('type:5')
    if (r2 && !runtime.r2) sendAction('type:6')
    if (pressed(BUTTON.L1)) sendAction('type:7')
    if (pressed(BUTTON.R1)) sendAction('type:8')
    if (pressed(top)) sendAction('type:9')
    if (pressed(left)) sendAction('type:0')
    if (pressed(BUTTON.BACK)) sendAction('backspace')
    if (pressed(BUTTON.A)) sendAction('enter')
  } else {
    const held = DIRECTIONS.find(([button]) => buttons[button])
    if (held) {
      if (runtime.nav !== held[1]) {
        runtime.nav = held[1]
        runtime.navAt = now + NAV_FIRST_MS
        sendAction(held[1])
      } else if (now >= runtime.navAt) {
        runtime.navAt = now + NAV_REPEAT_MS
        sendAction(held[1])
      }
    } else {
      runtime.nav = null
    }

    if (pressed(BUTTON.A)) sendAction('accept')
    if (pressed(BUTTON.X)) sendAction('backspace')
    if (pressed(BUTTON.Y)) sendAction('space')
    if (pressed(BUTTON.R3)) sendAction('shift')
    // The shoulders work the prediction list: L1 walks down it, R1 takes the marked word.
    if (pressed(BUTTON.L1)) sendAction('nextWord')
    if (pressed(BUTTON.R1)) sendAction('predict')
    if (l2 && !runtime.l2) zoomBy(-ZOOM_STEP)
    if (r2 && !runtime.r2) zoomBy(ZOOM_STEP)
  }
  runtime.l2 = l2
  runtime.r2 = r2
  if (pressed(BUTTON.B)) close()
  // The stick click is the toggle it already is from the other side: a second press puts the
  // keyboard away instead of doing nothing. The press that opened it was seeded as the baseline, so
  // holding it cannot close what it just opened.
  if (pressed(BUTTON.L3)) close()

  if (sample && Array.isArray(sample.axes)) moveWindow(sample.axes)
  runtime.lastButtons = buttons
}

function start() {
  if (runtime.timer) return
  const fromKeyboard = (event) =>
    Boolean(runtime.win && !runtime.win.isDestroyed() && event.sender === runtime.win.webContents)

  ipcMain.on('keyboard:type', (event, text) => {
    if (fromKeyboard(event)) sendinput.typeText(String(text))
  })
  ipcMain.on('keyboard:key', (event, vk) => {
    if (fromKeyboard(event)) sendinput.pressOnce(Number(vk))
  })
  ipcMain.on('keyboard:combo', (event, vk, modifiers) => {
    if (!fromKeyboard(event)) return
    sendinput.press(Number(vk), Array.isArray(modifiers) ? modifiers.map(Number) : [])
  })
  ipcMain.on('keyboard:close', (event) => {
    if (fromKeyboard(event)) close()
  })
  screen.on('display-metrics-changed', relayoutKeyboard)
  screen.on('display-added', relayoutKeyboard)
  screen.on('display-removed', relayoutKeyboard)
  runtime.timer = setInterval(poll, PAD_MS)
}

function stop() {
  if (runtime.timer) {
    clearInterval(runtime.timer)
    runtime.timer = null
  }
  runtime.open = false
  if (runtime.win && !runtime.win.isDestroyed()) runtime.win.destroy()
  runtime.win = null
}

module.exports = { start, stop, open, ask, toggle, isOpen, setPadOwner, relayout: relayoutKeyboard }
