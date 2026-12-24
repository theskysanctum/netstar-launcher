'use strict'

const screenChoice = require('./screen-choice')

// NetStar Shell is used as a living-room shell as often as a desktop one. The short side of the work
// area drives the window sizes so a 720p display gets the same readable proportions as a 4K one,
// and a rotated display gets the same treatment as the landscape version.
const SHORT_SIDE = 900
const MIN_SCALE = 1
const MAX_SCALE = 2.4

function metrics(display) {
  // The display picked in Settings → Display, so every window that sizes itself from the launcher
  // follows the television rather than Windows' primary monitor.
  const target = display || screenChoice.display()
  const area = target.workArea
  const shortSide = Math.max(1, Math.min(area.width, area.height))
  const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, shortSide / SHORT_SIDE))
  return {
    scale,
    area,
    portrait: area.height > area.width,
  }
}

function px(value, display) {
  return Math.round(Number(value || 0) * metrics(display).scale)
}

// NetStar Shell's overlays are transparent, frameless windows placed while they are still hidden. Windows
// can drop the bounds such a window was given and show it at the top left instead, and even when the
// window itself lands correctly a transparent window keeps painting on the surface it was first
// drawn on — it is a relayout that moves the content, not the bounds. Re-applying the frame once the
// window is on screen, then nudging it a pixel and back, settles both; the later pass covers a window
// that only catches up after a frame or two.
const SETTLE_MS = [60, 140]

function settle(win, bounds) {
  if (!win || win.isDestroyed()) return
  const read = () => (typeof bounds === 'function' ? bounds() : bounds)
  const area = read()
  if (!area) return
  const place = (height) => {
    if (!win || win.isDestroyed()) return
    const target = { ...read(), height }
    if (!Number.isFinite(target.x) || !Number.isFinite(target.y)) return
    win.setBounds(target)
    // Sometimes the resize goes through but the window stays at the corner it had fallen back to.
    // Asked for on its own, the position is honoured.
    const actual = win.getBounds()
    if (Math.abs(actual.x - target.x) > 1 || Math.abs(actual.y - target.y) > 1) {
      win.setPosition(target.x, target.y)
    }
  }
  place(area.height)
  setTimeout(() => place(area.height + 1), SETTLE_MS[0])
  setTimeout(() => place(area.height), SETTLE_MS[1])
}

module.exports = { metrics, px, settle, SHORT_SIDE, MIN_SCALE, MAX_SCALE }
