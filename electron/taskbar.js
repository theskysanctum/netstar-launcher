'use strict'

const fs = require('node:fs')
const path = require('node:path')
const koffi = require('koffi')
const { app } = require('electron')
const { backupPath, readJsonSync, writeJsonSync } = require('./store-file')

// While NetStar Shell runs Explorer's taskbar has its auto-hide trigger disabled and is hidden, so it
// cannot wake up over NetStar Shell's bar. On quit the original flags and window state are restored.
// The shell's appbar messages do this live, without restarting Explorer: ABM_GETSTATE reads the
// flags, ABM_SETSTATE sets them.
const ABM_GETSTATE = 0x00000004
const ABM_SETSTATE = 0x0000000a
const ABM_GETTASKBARPOS = 0x00000005
const ABS_AUTOHIDE = 0x01
const ABE_BOTTOM = 3
const SW_HIDE = 0
const SW_SHOW = 5

// Explorer keeps its strip out of the work area even while its taskbar is hidden. A floating bar
// claims no strip of its own, so the work area is widened to the whole display and maximised windows
// run under it. A reserved bar — the Start 7 style — holds its own strip instead: the work area ends
// above the bar, so a maximised window stops above it. Either way the original area is put back when
// Explorer's bar returns.
const SPI_GETWORKAREA = 0x0030
const SPI_SETWORKAREA = 0x002f

// The shell can live on a display other than the primary one, and the strip it reserves belongs on
// the display the bar is on.
const screenChoice = require('./screen-choice')

const NS_RECT = koffi.struct('NS_RECT', {
  left: 'int32',
  top: 'int32',
  right: 'int32',
  bottom: 'int32',
})

const APPBARDATA = koffi.struct('APPBARDATA', {
  cbSize: 'uint32',
  // An HWND is just an address; keeping it as an integer avoids marshalling a pointer.
  hWnd: 'uint64',
  uCallbackMessage: 'uint32',
  uEdge: 'uint32',
  rc: NS_RECT,
  lParam: 'int64',
})

let api = null
let restoreTo = null // the taskbar's own flags, from before the launcher changed them
let announced = false
let restoreArea = null // the work area from before NetStar Shell changed it
// The strip the bar reserves along the bottom edge, in DIPs. Zero is the floating bar.
let strip = 0
// The area this run last set, so it is never taken for the one the user had.
let appliedArea = null
// A takeover has happened: only then is the work area worth touching.
let taken = false
// Set by release(). A bar refresh already in flight can reach ensureHidden() after shutdown has
// restored Windows' taskbar; without this it would hide it again and write a fresh crash marker,
// which the next start would then "recover" from.
let stopped = false

// A crash cannot run release(), so the state that was there before the takeover is written beside
// the other NetStar Shell stores. The next start puts it back before taking the taskbar again; otherwise
// the already-hidden state would be recorded as the user's own and auto-hide would stay off.
function statePath() {
  return path.join(app.getPath('userData'), 'taskbar-state.json')
}

function saveState() {
  try {
    writeJsonSync(statePath(), { restoreTo, restoreArea })
  } catch {
    // The next start can still read the taskbar as it finds it; this is only a safety net.
  }
}

function clearState() {
  // The crash marker is transient, unlike the other stores: its .bak copy must go with it, or the
  // next start reads the backup and "recovers" a taskbar that was in fact restored cleanly.
  for (const file of [statePath(), backupPath(statePath())]) {
    try {
      fs.unlinkSync(file)
    } catch {
      // that copy was not there
    }
  }
}

/** Puts back a taskbar left behind by a NetStar Shell that did not reach will-quit. */
function recover() {
  if (restoreTo !== null || restoreArea !== null) return false
  try {
    const saved = readJsonSync(statePath())
    restoreTo = saved && saved.restoreTo !== undefined ? saved.restoreTo : null
    restoreArea = saved && saved.restoreArea ? saved.restoreArea : null
  } catch {
    return false
  }
  if (restoreTo === null && restoreArea === null) return false
  release()
  console.log('Taskbar: restored the state a previous run left behind')
  return true
}

function load() {
  if (api) return api
  const shell32 = koffi.load('shell32.dll')
  const user32 = koffi.load('user32.dll')
  api = {
    bar: user32.func('uint64 FindWindowA(const char *className, const char *windowName)'),
    message: shell32.func('int64 SHAppBarMessage(uint32 message, _Inout_ APPBARDATA *data)'),
    visible: user32.func('int IsWindowVisible(uint64 hWnd)'),
    show: user32.func('int ShowWindow(uint64 hWnd, int command)'),
    settings: user32.func('int SystemParametersInfoW(uint32 action, uint32 param, _Inout_ NS_RECT *rect, uint32 winIni)'),
  }
  return api
}

// Explorer's own taskbar window: the one whose flags are read and whose state is put back. NetStar Shell
// no longer hosts a Shell_TrayWnd of its own, so the class name finds the real taskbar.
function explorerTray() {
  try {
    return load().bar('Shell_TrayWnd', null)
  } catch {
    return 0n
  }
}

function blank() {
  return {
    cbSize: koffi.sizeof(APPBARDATA),
    hWnd: 0n,
    uCallbackMessage: 0,
    uEdge: 0,
    rc: { left: 0, top: 0, right: 0, bottom: 0 },
    lParam: 0,
  }
}

// Hiding the window is not enough: with auto-hide still enabled, the shell reacts to a pointer at
// the bottom edge by briefly showing the taskbar over NetStar Shell's bar. Turning the edge trigger off
// as well keeps it away, and release() restores the user's original setting.
function ensureHidden() {
  if (stopped) return
  try {
    const { message, visible, show } = load()
    const hWnd = explorerTray()
    if (!hWnd) return
    // A failed takeover has no original state to put back, so it must not change the setting.
    if (restoreTo !== null) {
      const state = blank()
      state.hWnd = hWnd
      const flags = Number(message(ABM_GETSTATE, state))
      if (flags & ABS_AUTOHIDE) {
        state.lParam = flags & ~ABS_AUTOHIDE
        message(ABM_SETSTATE, state)
      }
    }
    if (Number(visible(hWnd))) show(hWnd, SW_HIDE)
    applyWorkArea()
  } catch {
    // A shell that refuses is left alone; the next refresh tries again.
  }
}

// Apps read the work area when they maximise, so changing it needs no broadcast — and must not send
// one: Explorer answers WM_SETTINGCHANGE by claiming its strip again, which put the work area
// straight back. Setting it only when it differs keeps this quiet on every poll.
function sameArea(a, b) {
  return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom
}

// The area this run wants: the whole display, or the display less the strip the bar reserves at its
// foot. Windows measures the work area in physical pixels, so the DIP strip is scaled first.
function targetArea() {
  const display = screenChoice.display()
  const scale = display.scaleFactor || 1
  const bounds = display.bounds
  return {
    left: Math.round(bounds.x * scale),
    top: Math.round(bounds.y * scale),
    right: Math.round((bounds.x + bounds.width) * scale),
    bottom: Math.round((bounds.y + bounds.height) * scale) - Math.round(strip * scale),
  }
}

function applyWorkArea() {
  const { settings } = load()
  const current = blank().rc
  if (!Number(settings(SPI_GETWORKAREA, 0, current, 0))) return
  const want = targetArea()
  if (sameArea(current, want)) {
    appliedArea = want
    return
  }
  // The first area found is the user's own. One this run set earlier is not: on a restart the work
  // area may still be the one the last run left, and putting that back would keep the strip.
  if (restoreArea === null && !(appliedArea && sameArea(current, appliedArea))) {
    restoreArea = { ...current }
    saveState()
  }
  settings(SPI_SETWORKAREA, 0, want, 0)
  appliedArea = want
}

// The bar's strip, in DIPs from the bottom edge of the display. A reserved bar passes its own height,
// and the work area ends above it; the floating bar passes zero and gives the display back.
function setStrip(pixels) {
  strip = Math.max(0, Math.round(Number(pixels) || 0))
  if (stopped || !taken) return
  try {
    applyWorkArea()
  } catch {
    // A shell that refuses is left alone; the next refresh tries again.
  }
}

function takeOver() {
  try {
    // A marker from a killed run is settled first, so the flags read below are the user's own.
    // recover() releases, which stops further touches; taking over is what starts them again.
    recover()
    stopped = false
    const { message } = load()
    const hWnd = explorerTray()
    if (!hWnd) return
    const data = blank()
    data.hWnd = hWnd
    const flags = Number(message(ABM_GETSTATE, data))
    if (restoreTo === null) {
      restoreTo = flags
      saveState()
    }
    taken = true
    ensureHidden()
    if (!announced) {
      announced = true
      // Windows 11 only draws the taskbar along the bottom edge and offers no way to move it, so
      // the position is read and reported rather than forced; a bar that a shell tweaker has moved
      // is left where the user put it.
      const position = blank()
      position.hWnd = hWnd
      message(ABM_GETTASKBARPOS, position)
      const edge = ['left', 'top', 'right', 'bottom'][position.uEdge] || 'unknown'
      if (position.uEdge !== ABE_BOTTOM) {
        console.warn(`Taskbar: the bar is at the ${edge} edge; Windows 11 keeps it at the bottom`)
      }
      console.log('Taskbar: hidden while the launcher is open')
    }
  } catch (error) {
    console.warn(`Taskbar: takeover unavailable (${String((error && error.message) || error)})`)
  }
}

function release() {
  stopped = true
  taken = false
  appliedArea = null
  if (restoreArea) {
    try {
      load().settings(SPI_SETWORKAREA, 0, restoreArea, 0)
    } catch {
      // The bar's strip is not worth failing a quit over.
    }
    restoreArea = null
  }
  if (restoreTo !== null) {
    try {
      const { message, show } = load()
      const hWnd = explorerTray()
      if (hWnd) {
        show(hWnd, SW_SHOW)
        const data = blank()
        data.hWnd = hWnd
        data.lParam = restoreTo
        message(ABM_SETSTATE, data)
      }
    } catch {
      // The shell keeps its current state; this is not worth failing a quit over.
    }
  }
  restoreTo = null
  clearState()
}

module.exports = { takeOver, release, recover, ensureHidden, setStrip }
