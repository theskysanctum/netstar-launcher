'use strict'

// Which display NetStar Shell lives on. Windows' taskbar is hidden on its own primary display; the shell's
// windows follow the display picked in Settings → Display, so a television can be the screen that is
// used without moving Windows' primary display around.

const { screen, BrowserWindow } = require('electron')

let chosen = ''

// The launcher is the window showing the launcher page. The bar, the panels and the cards place
// themselves from their own frames on the next show, so a display change only has to carry this one.
const LAUNCHER_PAGE = 'desktop/index.html'

function launcherWindows() {
  return BrowserWindow.getAllWindows().filter((win) => {
    if (win.isDestroyed()) return false
    return String(win.webContents.getURL() || '').includes(LAUNCHER_PAGE)
  })
}

// A display change carries the launcher to the chosen screen. Full screen, that is the whole display
// and the shell places it itself on the next layout; windowed, the window keeps the size it was given
// and moves to the same distance from the new working area's corner, trimmed to fit where it lands.
// Without this the windowed launcher stayed on the screen it was opened on, because the full-screen
// placement is skipped in that mode and nothing else moved it.
function carryLauncher() {
  const area = workArea()
  for (const win of launcherWindows()) {
    const bounds = win.getBounds()
    const from = screen.getDisplayMatching(bounds)
    // A launcher exactly filling its display is the full-screen one: layout() has just re-placed it.
    // Tested for equality rather than "at least", because a window carried from a larger screen can
    // be bigger than the one it is on and still be a windowed one.
    const fills = Math.abs(bounds.width - from.bounds.width) <= 2 && Math.abs(bounds.height - from.bounds.height) <= 2
    if (fills) continue
    const width = Math.min(bounds.width, area.width)
    const height = Math.min(bounds.height, area.height)
    // The gap it had from the old working area's corner, kept where it still fits.
    const left = Math.max(0, Math.min(bounds.x - from.workArea.x, area.width - width))
    const top = Math.max(0, Math.min(bounds.y - from.workArea.y, area.height - height))
    win.setBounds({ x: area.x + left, y: area.y + top, width, height })
  }
}

function set(id) {
  const next = String(id || '')
  const moved = next !== chosen
  chosen = next
  if (moved) carryLauncher()
}

function displays() {
  return screen.getAllDisplays()
}

function display() {
  const list = displays()
  return list.find((entry) => String(entry.id) === chosen) || screen.getPrimaryDisplay()
}

function workArea() {
  return display().workArea
}

function bounds() {
  return display().bounds
}

// What Settings → Display lists: the displays Electron can actually draw on, with a stable id.
function choices() {
  const current = String(display().id)
  return displays().map((entry, index) => ({
    id: String(entry.id),
    label: entry.label || `Display ${index + 1}`,
    primary: String(screen.getPrimaryDisplay().id) === String(entry.id),
    current: String(entry.id) === current,
    width: entry.bounds.width,
    height: entry.bounds.height,
    scale: entry.scaleFactor,
  }))
}

// Windows are moved as one set when the chosen display changes or a monitor is plugged in.
function relayoutAll(overlay) {
  const area = bounds()
  if (overlay && !overlay.isDestroyed()) {
    overlay.setBounds(area)
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || win === overlay) continue
    // Small panels place themselves from their own frame functions on the next show; moving the
    // full-screen launcher is the part that matters here. A bar or menu that is open is asked to
    // place itself by its own module.
    win.emit('netstar:display-changed')
  }
}

module.exports = { set, display, displays, workArea, bounds, choices, relayoutAll }
