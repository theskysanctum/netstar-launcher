'use strict'

const path = require('node:path')
const { BrowserWindow, ipcMain, screen } = require('electron')
const ui = require('./ui')

// A right click on NetStar Launcher's bar asks first. The question is a small window of its own, one at a
// time: a second right click while it is open does nothing, so a stray double-click cannot stack
// dialogs or start two closes.
const WIDTH = 460
const HEIGHT = 220

let win = null
let settle = null
let displayListeners = false

function finish(answer) {
  const resolve = settle
  settle = null
  if (win && !win.isDestroyed()) win.destroy()
  win = null
  if (resolve) resolve(answer)
}

// Resolves true when the window should be closed, false when the question was dismissed.
function ask(title) {
  if (win && !win.isDestroyed()) {
    win.focus()
    return Promise.resolve(false)
  }
  const frame = () => {
    const { scale, area } = ui.metrics()
    const margin = Math.round(16 * scale)
    const width = Math.max(320, Math.min(Math.round(WIDTH * scale), area.width - margin * 2))
    const height = Math.max(180, Math.min(Math.round(HEIGHT * scale), area.height - margin * 2))
    return {
      width,
      height,
      x: Math.round(area.x + (area.width - width) / 2),
      y: Math.round(area.y + area.height - height - margin),
    }
  }
  if (!displayListeners) {
    displayListeners = true
    const relayout = () => {
      if (!win || win.isDestroyed() || !win.isVisible()) return
      win.setBounds(frame())
    }
    screen.on('display-metrics-changed', relayout)
    screen.on('display-added', relayout)
    screen.on('display-removed', relayout)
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
    title: 'NetStar Launcher close',
    webPreferences: {
      preload: path.join(__dirname, 'confirm-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.loadFile(path.join(__dirname, '..', 'src', 'bar', 'confirm.html'), { query: { title } })
  win.once('ready-to-show', () => {
    if (!win || win.isDestroyed()) return
    win.show()
    // Same as the other overlays: a hidden, transparent window can come up at the top left corner
    // instead of the middle of the bottom edge, so the frame is settled once it is on screen.
    ui.settle(win, frame)
  })
  win.on('closed', () => {
    win = null
    // Closed some other way (Alt+F4, the window manager): that is a no.
    if (settle) finish(false)
  })
  return new Promise((resolve) => {
    settle = resolve
  })
}

ipcMain.on('confirm:answer', (_event, answer) => finish(Boolean(answer)))

module.exports = { ask }
