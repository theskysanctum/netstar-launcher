'use strict'

// The Media Center's player: a full-screen window with the film in it, driven by the pad.
//
// The window takes the focus, so the pad that drives it is read here and nowhere else while it is
// up: A plays and pauses, left and right seek ten seconds, up and down change the volume, and B
// closes. A window that is closed any other way — Alt+F4, the taskbar — reports the same thing.

const path = require('node:path')
const { BrowserWindow, ipcMain, screen } = require('electron')

const gamepad = require('./gamepad')
const screenChoice = require('./screen-choice')
const { titleOf } = require('../src/shared/media-title')

const POLL_MS = 16
const SEEK_SECONDS = 10
const VOLUME_STEP = 0.1
const SEEK_REPEAT_MS = 220
const VOLUME_REPEAT_MS = 140
const BUTTON = { A: 0, B: 1, UP: 11, DOWN: 12, LEFT: 13, RIGHT: 14 }

const runtime = {
  win: null,
  file: '',
  timer: null,
  lastButtons: [],
  held: { direction: '', since: 0, last: 0 },
  // What the page last said the film was doing, for the phone's media remote.
  page: null,
}

function isOpen() {
  return Boolean(runtime.win && !runtime.win.isDestroyed() && runtime.win.isVisible())
}

function send(channel, payload) {
  if (runtime.win && !runtime.win.isDestroyed()) runtime.win.webContents.send(channel, payload)
}

function frame() {
  const area = screenChoice.bounds()
  return { x: area.x, y: area.y, width: area.width, height: area.height }
}

function startPolling() {
  if (runtime.timer) return
  runtime.lastButtons = []
  runtime.timer = setInterval(poll, POLL_MS)
}

function stopPolling() {
  if (runtime.timer) {
    clearInterval(runtime.timer)
    runtime.timer = null
  }
  runtime.held = { direction: '', since: 0, last: 0 }
}

function press(action) {
  send('player:action', action)
}

function poll() {
  const sample = gamepad.read()
  if (!sample) {
    runtime.lastButtons = []
    return
  }
  const buttons = sample.buttons || []
  const down = (index) => Boolean(buttons[index])
  const pressed = (index) => down(index) && !runtime.lastButtons[index]
  const now = Date.now()

  if (pressed(BUTTON.A)) press('toggle')
  if (pressed(BUTTON.B)) close()

  let direction = ''
  if (down(BUTTON.LEFT)) direction = 'left'
  else if (down(BUTTON.RIGHT)) direction = 'right'
  else if (down(BUTTON.UP)) direction = 'up'
  else if (down(BUTTON.DOWN)) direction = 'down'
  if (direction !== runtime.held.direction) {
    runtime.held = { direction, since: now, last: now }
    if (direction) step(direction)
  } else if (direction) {
    const wait = direction === 'up' || direction === 'down' ? VOLUME_REPEAT_MS : SEEK_REPEAT_MS
    if (now - runtime.held.since >= wait && now - runtime.held.last >= wait) {
      runtime.held.last = now
      step(direction)
    }
  }
  runtime.lastButtons = buttons
}

function step(direction) {
  if (direction === 'left') press('seek-back')
  else if (direction === 'right') press('seek-forward')
  else if (direction === 'up') press('volume-up')
  else if (direction === 'down') press('volume-down')
}

/** Opens the player on a file, or closes it when the file is the one already playing. */
function open(file) {
  const target = String(file || '')
  if (!target) return { ok: false, error: 'No film to play.' }
  if (isOpen()) {
    runtime.file = target
    send('player:open', target)
    runtime.win.focus()
    return { ok: true, file: target }
  }
  const bounds = frame()
  runtime.file = target
  runtime.win = new BrowserWindow({
    ...bounds,
    // Shown at once: the window is a black full-screen frame until the film's first paint, and
    // waiting for that paint held the picture back for many seconds on a large file.
    show: true,
    frame: false,
    backgroundColor: '#000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'NetStar Launcher media',
    webPreferences: {
      preload: path.join(__dirname, 'player-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  runtime.win.setAlwaysOnTop(true, 'screen-saver')
  runtime.win.loadFile(path.join(__dirname, '..', 'src', 'player', 'index.html'))
  runtime.win.once('ready-to-show', () => {
    if (!runtime.win || runtime.win.isDestroyed()) return
    runtime.win.setBounds(frame())
    runtime.win.show()
    runtime.win.focus()
    send('player:open', runtime.file)
    startPolling()
  })
  runtime.win.on('closed', () => {
    stopPolling()
    runtime.win = null
    runtime.file = ''
    runtime.page = null
  })
  return { ok: true, file: target }
}

function close() {
  stopPolling()
  if (runtime.win && !runtime.win.isDestroyed()) runtime.win.destroy()
  runtime.win = null
  runtime.file = ''
  runtime.page = null
  return { ok: true, open: false }
}

function start() {
  ipcMain.on('player:close', (event) => {
    if (runtime.win && !runtime.win.isDestroyed() && event.sender === runtime.win.webContents) close()
  })
  // Only the player window's own page may say what it is doing, and only while it is the film on
  // screen: a page left over from a closed window has nothing to report.
  ipcMain.on('player:state', (event, value) => {
    if (!runtime.win || runtime.win.isDestroyed() || event.sender !== runtime.win.webContents) return
    const info = value && typeof value === 'object' ? value : {}
    runtime.page = { playing: Boolean(info.playing), ended: Boolean(info.ended) }
  })
}

/**
 * The film on screen, as the phone's media remote reads it. The window is the answer, not its
 * visibility: a film that has just been started is what the person asked for, even in the moment
 * before its first frame is painted.
 */
function state() {
  if (!runtime.win || runtime.win.isDestroyed() || !runtime.file) {
    return { open: false, file: '', title: '', playing: false, ended: false }
  }
  const page = runtime.page || { playing: false, ended: false }
  return {
    open: true,
    file: runtime.file,
    title: titleOf(runtime.file),
    playing: page.playing,
    ended: page.ended,
  }
}

/**
 * A picture of the film as it is on screen now: the phone's media remote shows this in place of album
 * art, so a film on the computer looks like a film on the phone.
 */
async function snapshot() {
  if (!runtime.win || runtime.win.isDestroyed()) return null
  try {
    const image = await runtime.win.webContents.capturePage()
    if (!image || image.isEmpty()) return null
    return image.toJPEG(60)
  } catch {
    return null
  }
}

module.exports = { open, close, start, isOpen, state, snapshot }
