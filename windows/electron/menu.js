'use strict'

// The panel the guide button opens: a small card in the middle of the screen over whatever is playing,
// so a game can be left, the music stopped and the pointer put back without reaching for a keyboard.
//
// It takes the focus — a focused window is what a d-pad can drive — which means the game behind it
// loses the keyboard for as long as the panel is up. That is also why leaving the game happens after
// the panel has hidden again: Alt+F4 goes to the window in front, and the window in front has to be
// the game, not this card.

const path = require('node:path')

const { app, BrowserWindow, ipcMain } = require('electron')

const audio = require('./audio')
const cursor = require('./cursor')
const gamepad = require('./gamepad')
const pointer = require('./pointer')
const retroarch = require('./retroarch')
const toast = require('./toast')
const ui = require('./ui')
const windows = require('./windows')

// Wide enough that the larger TV type still leaves each label on one line, at the same television
// scale the bar and the quick controls are drawn at (ui.metrics().scale).
const WIDTH = 560
// The height the card opens at. It is a starting point: the page measures its rows and asks for the
// height they need, so a row added later is never below the bottom of a window that stayed fixed.
const HEIGHT = 600
const NAV_MS = 50
const FIRST_REPEAT_MS = 380
const REPEAT_MS = 140
const REFOCUS_MS = 250 // long enough for the game to be the window in front again

// SDL3's gamepad button order, the same one the launcher's samples use.
const BUTTON = { A: 0, B: 1, UP: 11, DOWN: 12, LEFT: 13, RIGHT: 14 }
const DIRECTION_DEADZONE = 0.55

const ROWS = [
  { id: 'resume', section: 'Game', label: 'Resume', icon: 'play_arrow' },
  { id: 'exit-game', section: 'Game', label: 'Exit game', icon: 'power_settings_new', needsGame: true },
  { id: 'save-state', section: 'Game', label: 'Save state', icon: 'save', needsRetroarch: true },
  { id: 'load-state', section: 'Game', label: 'Load state', icon: 'restore', needsRetroarch: true },
  { id: 'media-playpause', section: 'Media', label: 'Play / Pause', icon: 'pause' },
  { id: 'media-next', section: 'Media', label: 'Next track', icon: 'skip_next' },
  { id: 'media-prev', section: 'Media', label: 'Previous track', icon: 'skip_previous' },
  { id: 'pointer', section: 'System', label: 'Controller pointer', icon: 'sports_esports' },
  // A wireless pad is switched off by dropping the Bluetooth radio for a moment: Windows has no call
  // that disconnects a paired device, and unpairing one would cost the pairing.
  { id: 'controller-off', section: 'System', label: 'Turn off controller', icon: 'power_settings_new', needsWireless: true },
  { id: 'volume-up', section: 'System', label: 'Volume up', icon: 'volume_up' },
  { id: 'volume-down', section: 'System', label: 'Volume down', icon: 'volume_down' },
  { id: 'volume-mute', section: 'System', label: 'Mute', icon: 'volume_off' },
  { id: 'restart', section: 'System', label: 'Restart Launcher', icon: 'restart_alt' },
]

// What each row asks the Windows helper for: the keyboard's own media and volume keys, so whatever is
// playing answers them and NetStar Launcher never has to know who that is.
const KEYS = {
  'media-playpause': 'playpause',
  'media-next': 'next',
  'media-prev': 'prev',
  'volume-up': 'volup',
  'volume-down': 'voldown',
  'volume-mute': 'mute',
}

let win = null
let timer = null
let started = false
let deps = {
  preload: '',
  page: '',
  gameInFront: async () => null,
  exitGame: async () => ({ ok: false }),
  endProcess: async () => ({ ok: false }),
  pressKey: async () => ({ ok: false }),
  retroArchStates: () => '',
  windows: async () => ({ items: [] }),
  bringFront: () => false,
  setPanelOpen: () => {},
  readPad: null,
  turnOffController: async () => ({ ok: false }),
}
let pageHeight = 0
let gameWindow = null
// Where the running RetroArch keeps its states, when the game in front is RetroArch at all: the only
// emulator the panel can save and load for, since its network commands are the only ones wired here.
let retroarchGame = null
let held = { direction: '', since: 0, last: 0 }
// Left and right are held apart from up and down only so each has its own repeat clock.
let heldSide = { direction: '', since: 0, last: 0 }
let pressed = { confirm: false, back: false }

function create() {
  if (win && !win.isDestroyed()) return win
  // The card's default height, for as long as the page has yet to measure its rows: the first open
  // grows or shrinks to the measured height a moment after it appears, and every later open reuses
  // the window at the height the card last asked for.
  const frame = bounds()
  win = new BrowserWindow({
    width: frame.width,
    height: frame.height,
    show: false,
    frame: false,
    // The card is rounded, so the window behind it has to be see-through.
    transparent: true,
    backgroundColor: '#00000000',
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    // A frameless, transparent window keeps a resize frame on Windows unless it asks for it off, and
    // that frame takes its edges out of the client area the card is drawn in. The quick controls ask
    // for the same thing, for the same reason.
    thickFrame: false,
    hasShadow: true,
    webPreferences: {
      preload: deps.preload,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  win.loadFile(deps.page)
  // The first open can come before the page has finished loading, and the state pushed at that moment
  // is lost with it: the rows are handed over again once the page is there, and it measures them.
  win.webContents.on('did-finish-load', () => {
    if (!isOpen()) return
    refresh()
  })
  // Above everything, including a fullscreen game: the card is the only thing the player should see.
  win.setAlwaysOnTop(true, 'screen-saver')
  return win
}

/** The window's own handle, which is what Windows needs to put it in front. */
function nativeHandle(window) {
  try {
    const buffer = window.getNativeWindowHandle()
    const handle = typeof buffer.readBigUInt64LE === 'function' ? buffer.readBigUInt64LE(0) : buffer.readUInt32LE(0)
    return Number(handle) || 0
  } catch {
    return 0
  }
}

/** How long to wait before asking Windows again for a foreground change it refused. */
const HANDOFF_RETRIES = [180, 250]

/**
 * Puts one window in front, asking again when Windows refuses.
 *
 * Both directions of the card need this: the card has to come up over a fullscreen game, and the game
 * has to have the foreground back when the card goes away, or an emulator that pauses whenever it
 * loses that foreground stays frozen. A request made while windows are still appearing or going away
 * is refused rather than queued, so it is asked again a couple of times — but only while that is
 * still the right thing to want, since the card can be closed or reopened in between.
 */
function handFocus(hwnd, stillWanted) {
  if (!hwnd) return
  const ask = (delays) => {
    if (deps.bringFront(hwnd) || !delays.length) return
    setTimeout(() => {
      if (stillWanted()) ask(delays.slice(1))
    }, delays[0])
  }
  ask(HANDOFF_RETRIES)
}

/**
 * Sizes the card to the rows it holds, centred and never taller than the screen: past that the card's
 * own list scrolls rather than pushing its last rows out of the window.
 */
function bounds(height = 0) {
  const { scale, area } = ui.metrics()
  // The width is the one length the page cannot ask for: the card fills the window, and its type is
  // scaled by the same --ui, so the window is the card's baseline width at the shell's TV scale.
  const width = Math.min(Math.round(WIDTH * scale), area.width - 24)
  // The height comes back from the page already measured at that scale, so it is not scaled again.
  const wanted = Math.round(Number(height) || HEIGHT * scale)
  const bounded = Math.max(240, Math.min(wanted, area.height - 24))
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - bounded) / 2),
    width,
    height: bounded,
  }
}

function place(height = 0) {
  // The height the page last asked for, kept here as well: a later open places the window before the
  // page has measured its rows again, and it must not fall back to the default height meanwhile — the
  // card then came up short and its last rows were behind the bottom of the window.
  pageHeight = Math.round(Number(height) || pageHeight)
  const frame = bounds(pageHeight)
  const now = win.getBounds()
  // A setBounds that asks for what the window already has still re-lays out a transparent window,
  // and past the surface it was drawn on that shows as the card twitching. Only a real change is
  // sent; the settle pass below is what corrects a window Windows placed while it was hidden.
  if (now.x !== frame.x || now.y !== frame.y || now.width !== frame.width || now.height !== frame.height) {
    win.setBounds(frame)
  }
  return { width: frame.width, height: frame.height }
}

/**
 * A transparent window paints on the surface it was first drawn on, so a card placed while it was
 * still hidden comes up with whatever lay outside that older surface missing — the right edge of the
 * card among it. The quick controls and the other panels settle their frame once they are on screen;
 * the card is the same kind of window and needs the same pass.
 */
function settleFrame() {
  if (!win || win.isDestroyed()) return
  ui.settle(win, () => bounds(win.getBounds().height))
}

function isOpen() {
  return Boolean(win && !win.isDestroyed() && win.isVisible())
}

async function pointerEnabled() {
  try {
    return Boolean((await pointer.get()).enabled)
  } catch {
    return false
  }
}

/**
 * The running RetroArch, read off the window in front: its exe gives the install (and so the states
 * folder) and its title carries the core, which is the folder states are kept in.
 */
function retroarchTarget(game) {
  if (!game) return null
  const exe = String(game.exe || '')
  if (!/retroarch\.exe$/i.test(exe)) return null
  const words = String(game.title || '').split(/\s+/)
  return { installDir: path.dirname(exe), core: words.length > 1 ? words[1] : '' }
}

function stateEnabled(row, pad) {
  // A cable keeps a pad powered whatever the radio does, so only a wireless one can be turned off.
  if (row.needsWireless) return pad.attached && pad.transport === 'Bluetooth'
  if (row.needsGame) return gameWindow !== null
  if (row.needsRetroarch) return retroarchGame !== null
  return true
}

/** What the card shows: every row, which of them can act, and the pointer's state. */
async function state() {
  const pointerOn = await pointerEnabled()
  const level = audio.level(0)
  const volume = level && level.ok ? (level.mute ? 'Muted' : `${Math.round(level.level * 100)}%`) : ''
  const pad = gamepad.status()
  return {
    game: gameWindow === null ? '' : String(gameWindow.title || ''),
    items: ROWS.map((row) => {
      const enabled = stateEnabled(row, pad)
      // A row reports its own value, and most are blank.
      const detail = row.needsWireless
        ? enabled
          ? ''
          : 'Wireless only'
        : row.id === 'pointer'
          ? (pointerOn ? 'On' : 'Off')
          : row.id.startsWith('volume-')
            ? volume
            : ''
      return {
        id: row.id,
        section: row.section,
        label: row.label,
        icon: row.icon,
        detail,
        enabled,
      }
    }),
  }
}

function push(target, channel, payload) {
  if (!target || target.isDestroyed()) return
  try {
    target.webContents.send(channel, payload)
  } catch {
    // a window that is going away has nothing to be told
  }
}

async function refresh() {
  push(win, 'menu:state', await state())
  return { ok: true }
}

function stopPolling() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  held = { direction: '', since: 0, last: 0 }
  heldSide = { direction: '', since: 0, last: 0 }
  pressed = { confirm: false, back: false }
}

function readSample() {
  try {
    return deps.readPad ? deps.readPad() : gamepad.read()
  } catch {
    return null
  }
}

/**
 * The pad that opened the panel is usually still holding the button it did it with when the card
 * appears, and this poll would read that as a fresh press and shut it again at once. So the buttons
 * the pad is holding count as already seen, and the panel closes on the next press, not this one.
 */
function prime() {
  const sample = readSample()
  if (!sample) return
  const buttons = sample.buttons || []
  const down = (index) => Boolean(buttons[index])
  pressed = {
    confirm: down(BUTTON.A),
    back: down(BUTTON.B),
  }
}

function poll() {
  const sample = readSample()
  if (!sample) {
    pressed = { confirm: false, back: false, guide: false }
    return
  }

  const buttons = sample.buttons || []
  const axes = sample.axes || []
  const down = (index) => Boolean(buttons[index])
  const now = Date.now()

  // B is the way out of the card. The guide button toggles the whole card from the controller's own
  // poll, so it opens and closes it there rather than being read a second time here.
  const back = down(BUTTON.B)
  if (back && !pressed.back) {
    pressed.back = true
    close()
    return
  }
  pressed.back = back

  const y = Number(axes[1] || 0) / 32767
  let direction = ''
  if (down(BUTTON.UP) || y < -DIRECTION_DEADZONE) direction = 'up'
  else if (down(BUTTON.DOWN) || y > DIRECTION_DEADZONE) direction = 'down'

  if (direction !== held.direction) {
    held = { direction, since: now, last: now }
    if (direction) push(win, 'menu:nav', { type: 'move', delta: direction === 'up' ? -1 : 1 })
  } else if (direction && now - held.since >= FIRST_REPEAT_MS && now - held.last >= REPEAT_MS) {
    held.last = now
    push(win, 'menu:nav', { type: 'move', delta: direction === 'up' ? -1 : 1 })
  }

  // Sideways walks the rows as well: the card has no picker now, so a direction that did nothing
  // would be a dead control on the pad.
  const x = Number(axes[0] || 0) / 32767
  let side = ''
  if (down(BUTTON.LEFT) || x < -DIRECTION_DEADZONE) side = 'left'
  else if (down(BUTTON.RIGHT) || x > DIRECTION_DEADZONE) side = 'right'
  if (side !== heldSide.direction) {
    heldSide = { direction: side, since: now, last: now }
    if (side) push(win, 'menu:nav', { type: 'move', delta: side === 'left' ? -1 : 1 })
  } else if (side && now - heldSide.since >= FIRST_REPEAT_MS && now - heldSide.last >= REPEAT_MS) {
    heldSide.last = now
    push(win, 'menu:nav', { type: 'move', delta: side === 'left' ? -1 : 1 })
  }

  const confirm = down(BUTTON.A)
  if (confirm && !pressed.confirm) push(win, 'menu:nav', { type: 'confirm' })
  pressed.confirm = confirm
}

function startPolling() {
  if (timer) return
  held = { direction: '', since: 0, last: 0 }
  heldSide = { direction: '', since: 0, last: 0 }
  prime()
  timer = setInterval(poll, NAV_MS)
}

async function open() {
  const window = create()
  // Captured before the panel takes the focus, because afterwards the window in front is this one.
  gameWindow = await deps.gameInFront()
  retroarchGame = retroarchTarget(gameWindow)
  place()
  window.show()
  window.focus()
  settleFrame()
  // The rows are measured again now the card is on screen: opened before its page had drawn them, it
  // would otherwise keep the height the window came up at.
  push(window, 'menu:shown')
  // `focus()` is a request, and once the game owns the foreground Windows refuses it from a
  // background process: the card was shown with the game still in front, so it sat behind a
  // fullscreen picture and looked like it never came up. The launcher puts its own window there for
  // real, through the same handoff that gives the game the foreground back on the way out.
  handFocus(nativeHandle(window), isOpen)
  // The pointer comes off the screen with the card, everywhere: the pad walks it, so a dot left
  // resting over the game behind it is only noise. close() puts it back.
  cursor.hide().catch(() => {})
  // The panel has the pad from here: whatever is behind it must stop reading the same presses.
  deps.setPanelOpen(true)
  startPolling()
  push(window, 'menu:state', await state())
  return { open: true }
}

function close() {
  stopPolling()
  // The card is the window in front while it is up, and RetroArch pauses the moment it loses the
  // foreground. Going away is therefore not enough on its own — the game has to be put back in
  // front, or Resume leaves a frozen picture that takes no input. The hide comes first, so this
  // window is out of the way of the handoff rather than the thing it has to push past.
  if (win && !win.isDestroyed()) win.hide()
  deps.setPanelOpen(false)
  cursor.show().catch(() => {})
  if (gameWindow !== null) handFocus(gameWindow.hwnd, () => !isOpen())
  return { open: false }
}

async function toggle() {
  if (isOpen()) return close()
  return open()
}

async function run(id) {
  if (id === 'resume') return close()

  if (id === 'restart') {
    // The card is hidden first, so a game behind it gets the foreground back while the shell goes
    // away; the game itself is untouched by the relaunch.
    close()
    setTimeout(() => {
      app.relaunch()
      // Quit the ordinary way, so the taskbar is handed back before the new process takes it.
      app.quit()
    }, 350)
    return { ok: true, open: false }
  }

  if (id === 'exit-game') {
    const game = gameWindow
    // Hidden first: the game gets the focus back, so the keystroke lands on it and not on this card.
    close()
    if (game === null) return { ok: false }
    // "The keystroke went out" is not "the game is gone": an emulator that answers Alt+F4 with a
    // question of its own leaves its window up, so each attempt is judged by the window list.
    const gone = async () => {
      try {
        const list = await deps.windows()
        return !(list.items || []).some(
          (item) => String(item.hwnd) === String(game.hwnd) || Number(item.pid) === Number(game.pid),
        )
      } catch {
        return false
      }
    }
    // The focus does not always come back at the same speed — a game in exclusive fullscreen, or a
    // window manager with its own idea about it — so the request is repeated before giving up on it.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? REFOCUS_MS : 400))
      await deps.exitGame(game.hwnd)
      await new Promise((resolve) => setTimeout(resolve, 900))
      if (await gone()) return { ok: true }
    }
    // A dialog of its own is holding it open: the process behind that window goes instead. The
    // launcher would rather not, which is why the polite way is tried twice first.
    console.log(`Controller: "${game.title || ''}" ignored the close request; ending its process`)
    const ended = await deps.endProcess(game.pid)
    await new Promise((resolve) => setTimeout(resolve, 700))
    const closed = await gone()
    toast.show({
      title: 'Exit game',
      text: closed
        ? `${String(game.title || 'The game')} was closed the hard way — it was holding a dialog.`
        : 'The game would not close.',
      icon: 'power_settings_new',
    })
    return { ok: closed && Boolean(ended && ended.ok) }
  }

  if (id === 'save-state' || id === 'load-state') {
    const game = gameWindow
    const target = retroarchGame
    if (game === null || target === null) return { ok: false }
    const saving = id === 'save-state'
    // Hidden first, like Exit game: the key has to land on the game, and the game only has the
    // keyboard once this card has let go of it.
    close()
    await new Promise((resolve) => setTimeout(resolve, REFOCUS_MS))
    const press = async (key) => {
      const ack = await deps.pressKey(game.hwnd, key)
      return Boolean(ack && ack.ok)
    }
    const states = typeof deps.retroArchStates === 'function' ? deps.retroArchStates() : ''
    const result = saving
      ? await retroarch.save(target.installDir, target.core, press, states)
      : await retroarch.load(target.installDir, target.core, press, states)
    let text = saving ? 'Saved to the current slot.' : 'Loaded from the current slot.'
    if (!result.ok) {
      if (result.reason === 'empty') text = 'No saved state for this game yet.'
      else if (result.reason === 'nothing') text = 'RetroArch did not write a state.'
      else text = 'The game did not take the keyboard back.'
    }
    toast.show({ title: saving ? 'Save state' : 'Load state', text, icon: saving ? 'save' : 'restore' })
    return { ok: result.ok, open: false }
  }

  if (id === 'controller-off') {
    const pad = gamepad.status()
    if (!pad.attached || pad.transport !== 'Bluetooth') return refresh()
    // Hidden first, so the card is not left up with no pad to walk it.
    close()
    const result = await deps.turnOffController()
    toast.show({
      title: 'Controller',
      text: result.ok
        ? 'The pad is off. Press its PS button to turn it on again.'
        : String(result.error || 'The pad did not turn off.'),
      icon: 'power_settings_new',
    })
    return { ok: Boolean(result.ok), open: false }
  }

  if (id === 'pointer') {
    try {
      const current = await pointer.get()
      const next = await pointer.set({ enabled: !current.enabled })
      toast.show({
        title: 'Controller pointer',
        text: next.enabled
          ? 'On — the stick moves the desktop pointer again.'
          : 'Off — the pad no longer moves the desktop pointer.',
        icon: 'sports_esports',
      })
    } catch {
      // The switch still applies for this session even when the setting cannot be written.
    }
    return refresh()
  }

  const key = KEYS[id]
  if (key !== undefined) {
    await windows.mediaKey(key)
    return refresh()
  }

  return { ok: false }
}

function init(options = {}) {
  deps = { ...deps, ...options }
  if (started) return
  started = true
  ipcMain.handle('menu:state', async () => state())
  // The page reports the height its rows need; the window is the card, so it follows.
  ipcMain.handle('menu:resize', (_event, height) => {
    if (!win || win.isDestroyed()) return { ok: false }
    return { ...place(height), ok: true }
  })
  ipcMain.handle('menu:action', async (_event, id) => run(String(id || '')))
  ipcMain.handle('menu:close', async () => close())
}

function relayout() {
  if (!isOpen()) return
  // The remembered page height, not the window's: the window may be the screen's cap rather than the
  // height the rows asked for.
  place()
  settleFrame()
}

module.exports = { init, toggle, open, close, isOpen, state, run, relayout }
