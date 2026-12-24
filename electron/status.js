'use strict'

const path = require('node:path')
const { BrowserWindow, ipcMain, screen } = require('electron')

const gamepad = require('./gamepad')
const ui = require('./ui')

// The bar is a thin, non-focusable taskbar. A quick control is a separate small window above it:
// it can take focus for sliders and password fields, while the bar itself keeps its no-focus rule.
const WIDTH = 470
// The notifications list sets a title, a line of text and a time on one row, and is read like a feed
// rather than set like a switch, so that one panel opens wider and taller than the rest.
const WIDTHS = { notifications: 640 }
const HEIGHTS = { audio: 560, wifi: 660, bluetooth: 600, notifications: 780 }
const PAD_MS = 50

let win = null
let current = ''
let onChange = () => {}
let lastButtons = []
let displayListeners = false

function isOpen() {
  return Boolean(current && win && !win.isDestroyed() && win.isVisible())
}

function notify() {
  try {
    onChange(current)
  } catch {
    // A status change must not break the window itself.
  }
}

function frame(kind) {
  const { scale, area } = ui.metrics()
  const margin = Math.round(24 * scale)
  const width = Math.max(320, Math.min(Math.round((WIDTHS[kind] || WIDTH) * scale), 760, area.width - margin))
  const height = Math.max(260, Math.min(Math.round((HEIGHTS[kind] || HEIGHTS.wifi) * scale), area.height - margin))
  return {
    x: Math.round(area.x + area.width - width - 12 * scale),
    y: Math.round(area.y + area.height - height - 8 * scale),
    width,
    height,
  }
}

function create() {
  const initial = frame('wifi')
  win = new BrowserWindow({
    ...initial,
    width: initial.width,
    height: initial.height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    thickFrame: false,
    title: 'NetStar Launcher quick controls',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.on('closed', () => {
    win = null
    current = ''
    lastButtons = []
    notify()
  })
  // A click elsewhere dismisses the flyout, like a normal status popover. The short delay lets a
  // click on one of its own controls focus the window again before it is judged.
  win.on('blur', () => {
    setTimeout(() => {
      if (isOpen() && win && !win.isFocused()) close()
    }, 140)
  })
}

function relayout() {
  if (!isOpen()) return
  ui.settle(win, () => frame(current))
}

function listenForDisplayChanges() {
  if (displayListeners) return
  displayListeners = true
  screen.on('display-metrics-changed', relayout)
  screen.on('display-added', relayout)
  screen.on('display-removed', relayout)
}

function show(kind) {
  if (!win || win.isDestroyed()) create()
  listenForDisplayChanges()
  win.setBounds(frame(kind))
  // Loading with the panel in the query keeps one small page authoritative: the renderer never has
  // to guess which control the bar asked for.
  win.loadFile(path.join(__dirname, '..', 'src', 'status', 'index.html'), { query: { panel: kind } })
  win.webContents.once('did-finish-load', () => {
    if (!win || win.isDestroyed() || current !== kind) return
    win.show()
    win.focus()
    win.setAlwaysOnTop(true, 'screen-saver')
    // Windows shows a frameless, transparent window placed while it was still hidden at the top left
    // corner of the display; the frame is settled again now that the window is on screen.
    ui.settle(win, () => frame(current))
    win.webContents.send('status:visible', true)
  })
}

function open(kind) {
  if (!HEIGHTS[kind]) return
  if (!win || win.isDestroyed()) create()
  if (current === kind && win.isVisible()) {
    win.focus()
    return
  }
  current = kind
  notify()
  show(kind)
}

function close() {
  if (!current && (!win || !win.isVisible())) return
  current = ''
  lastButtons = []
  if (win && !win.isDestroyed()) {
    win.webContents.send('status:visible', false)
    win.hide()
  }
  notify()
}

function toggle(kind) {
  if (current === kind && isOpen()) close()
  else open(kind)
}

function send(action) {
  if (win && !win.isDestroyed() && win.webContents) win.webContents.send('status:nav', action)
}

// D-pad + A/B make the flyout usable from a controller; the controller pointer is still available
// for the bar itself. A is accept, B is close, and the four directions move focus.
function poll() {
  if (!isOpen()) {
    lastButtons = []
    return
  }
  let sample = null
  try {
    sample = gamepad.read()
  } catch {
    sample = null
  }
  const buttons = (sample && sample.buttons) || []
  const pressed = (button) => Boolean(buttons[button]) && !lastButtons[button]
  if (pressed(11)) send('up')
  if (pressed(12)) send('down')
  if (pressed(13)) send('left')
  if (pressed(14)) send('right')
  if (pressed(0)) send('accept')
  if (pressed(1)) close()
  lastButtons = buttons
}

ipcMain.handle('status:close', (event) => {
  if (win && !win.isDestroyed() && event.sender === win.webContents) close()
  return { ok: true }
})

setInterval(poll, PAD_MS).unref()

module.exports = {
  open,
  close,
  toggle,
  isOpen,
    setOnChange: (callback) => {
    onChange = typeof callback === 'function' ? callback : () => {}
  },
}
