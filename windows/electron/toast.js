'use strict'

// NetStar Launcher's notifications, ported from GridShell's ScreenshotToastWindow: a dark card in the
// top-right corner of the working area with the accent as a hairline, sliding in from the right
// while it fades up, gone again after a few seconds. It never takes the keyboard or the foreground
// — Notifications are not something to be interrupted by — and clicking one runs its action.
//
// One transparent window holds the cards, sized to exactly the stack they make, so nothing of the
// desktop behind is covered and no click is swallowed outside a card.
//
// Every card is also kept in a short history, which the bar's notifications button reads: a card is
// on screen for five seconds, and what it said should still be there when the screen was busy.

const path = require('node:path')
const { BrowserWindow, ipcMain, screen } = require('electron')
const ui = require('./ui')

// The card is read from a sofa, so it is sized for a television rather than a desktop notification:
// 480 by 112 points, with the icon and both lines of text scaled to match (src/toast/toast.css), and
// it stays up long enough to be read from that distance.
const CARD_WIDTH = 480
const CARD_HEIGHT = 112
const GAP = 14
const MARGIN = 28
const VISIBLE_MS = 5000
const LEAVE_MS = 220
const MAX_CARDS = 3
const HISTORY_MAX = 40

let win = null
let cards = [] // { id, title, text, icon, action }
const timers = new Map()
const leaving = new Set()
let nextId = 1
let displayListeners = false
// Newest first. A card leaving the screen takes its timer with it but not its entry here.
let history = [] // { id, title, text, icon, at, action, seen }
const listeners = []

function stackHeight() {
  const { scale } = ui.metrics()
  const count = Math.max(1, cards.length)
  return count * Math.round(CARD_HEIGHT * scale) + (count - 1) * Math.round(GAP * scale)
}

function frame() {
  const { scale, area } = ui.metrics()
  const width = Math.round(CARD_WIDTH * scale)
  const height = stackHeight()
  const margin = Math.round(MARGIN * scale)
  return {
    width,
    height,
    // GridShell puts it at the top right of the working area: right edge less its width, 20 in.
    x: Math.round(area.x + area.width - width - margin),
    y: Math.round(area.y + margin),
  }
}

// How much of the list has not been looked at yet. The bar's badge asks only for this: it polls
// every 1.5s, and it has no use for the notifications themselves.
function unread() {
  let count = 0
  for (const entry of history) if (!entry.seen) count += 1
  return count
}

// What the notifications panel reads: the list, and its unread count.
function snapshot() {
  return {
    unread: unread(),
    items: history.map((entry) => ({
      id: entry.id,
      title: entry.title,
      text: entry.text,
      icon: entry.icon,
      at: entry.at,
      seen: entry.seen,
      replyTo: entry.replyTo,
    })),
  }
}

function announce() {
  const state = snapshot()
  for (const listener of listeners) {
    try {
      listener(state)
    } catch {
      // a listener that fails is not a reason to lose the notification
    }
  }
}

function push() {
  if (!win || win.isDestroyed()) return
  win.webContents.send(
    'toast:cards',
    cards.map((card) => ({ id: card.id, title: card.title, text: card.text, icon: card.icon })),
  )
}

function open() {
  if (win && !win.isDestroyed()) {
    if (!win.isVisible()) win.showInactive()
    return
  }
  const bounds = frame()
  win = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // A notification must never take the keyboard from what the user is doing.
    focusable: false,
    hasShadow: false,
    title: 'NetStar Launcher notification',
    webPreferences: {
      preload: path.join(__dirname, 'toast-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.loadFile(path.join(__dirname, '..', 'src', 'toast', 'index.html'))
  win.once('ready-to-show', () => {
    if (!win || win.isDestroyed()) return
    win.setBounds(frame())
    win.showInactive()
    ui.settle(win, frame)
    push()
  })
  win.on('closed', () => {
    win = null
  })
  if (!displayListeners) {
    displayListeners = true
    const relayout = () => {
      if (!win || win.isDestroyed()) return
      ui.settle(win, frame)
    }
    screen.on('display-metrics-changed', relayout)
    screen.on('display-added', relayout)
    screen.on('display-removed', relayout)
  }
}

function remove(id) {
  const index = cards.findIndex((card) => card.id === id)
  if (index < 0) return
  cards.splice(index, 1)
  const timer = timers.get(id)
  if (timer) clearTimeout(timer)
  timers.delete(id)
  leaving.add(id)
  push()
  // The card fades out where it is first; the window only shrinks once that has played.
  setTimeout(() => {
    leaving.delete(id)
    if (!win || win.isDestroyed()) return
    if (!cards.length) {
      // Closed rather than hidden: a transparent window left behind would still swallow clicks in
      // the corner it covers.
      win.close()
      return
    }
    ui.settle(win, frame)
  }, LEAVE_MS)
}

// A card raised by something that can be answered carries where the answer goes: the phone that sent
// it, named for the panel and identified for the reply. Anything else has nothing to reply to.
function replyTarget(input) {
  if (!input || typeof input !== 'object') return null
  const id = String(input.id || '').slice(0, 80)
  if (!id) return null
  return { id, name: String(input.name || '').slice(0, 80) }
}

/**
 * Raises a notification: a title, a line of text, a Material icon name, an action to run when the
 * card is clicked, and the phone to answer when there is one. It goes on top of any others and
 * disappears after five seconds unless the caller asks for longer. The card stays in the
 * notifications list after it leaves the screen.
 */
function show(input) {
  const source = input || {}
  const id = nextId++
  const card = {
    id,
    title: String(source.title || '').slice(0, 120),
    text: String(source.text || '').slice(0, 300),
    icon: String(source.icon || 'notifications').slice(0, 40),
    action: typeof source.action === 'function' ? source.action : null,
    replyTo: replyTarget(source.replyTo),
  }
  cards.push(card)
  while (cards.length > MAX_CARDS) {
    const gone = cards.shift()
    const timer = timers.get(gone.id)
    if (timer) clearTimeout(timer)
    timers.delete(gone.id)
  }
  history.unshift({
    id: card.id,
    title: card.title,
    text: card.text,
    icon: card.icon,
    at: Date.now(),
    action: card.action,
    replyTo: card.replyTo,
    seen: false,
  })
  if (history.length > HISTORY_MAX) history.length = HISTORY_MAX
  const duration = Number(source.duration)
  timers.set(id, setTimeout(() => remove(id), Number.isFinite(duration) && duration > 0 ? duration : VISIBLE_MS))
  open()
  if (win && !win.isDestroyed()) {
    // A second card makes the window taller while it is already on screen, and a transparent window
    // moved with setBounds can end up at the top left corner; settling re-applies the frame.
    ui.settle(win, frame)
    push()
  }
  announce()
  return id
}

/** The list and the unread count, for the bar's notifications panel. */
function state() {
  return snapshot()
}

/** One entry as it is stored, for the panel's reply route: the title gives the answer its context. */
function find(id) {
  const entry = history.find((item) => item.id === Number(id))
  if (!entry) return null
  return { id: entry.id, title: entry.title, replyTo: entry.replyTo }
}

/** The list has been opened: nothing in it is new any more. */
function seen() {
  let changed = false
  for (const entry of history) {
    if (entry.seen) continue
    entry.seen = true
    changed = true
  }
  if (changed) announce()
  return snapshot()
}

/** Takes one notification out of the list, and its card off the screen if it is still there. */
function dismiss(id) {
  const index = history.findIndex((entry) => entry.id === Number(id))
  if (index < 0) return snapshot()
  history.splice(index, 1)
  remove(Number(id))
  announce()
  return snapshot()
}

/** Runs a notification's action, then takes it out of the list. */
function activate(id) {
  const entry = history.find((item) => item.id === Number(id))
  if (entry && entry.action) {
    try {
      entry.action()
    } catch {
      // a notification's action is not worth crashing the shell over
    }
  }
  return dismiss(id)
}

/** Empties the list. The cards on screen keep their own timers. */
function clearHistory() {
  history = []
  announce()
  return snapshot()
}

function onChange(callback) {
  if (typeof callback === 'function') listeners.push(callback)
}

/** Takes every card away at once, for a shell that is closing. */
function clear() {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  cards = []
  if (win && !win.isDestroyed()) win.close()
}

ipcMain.on('toast:action', (_event, id) => activate(Number(id)))

ipcMain.on('toast:ready', () => push())

module.exports = { show, clear, state, find, unread, seen, dismiss, activate, clearHistory, onChange }
