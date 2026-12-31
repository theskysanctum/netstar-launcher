'use strict'

// NetStar Shell's pointer, system-wide: an accent dot that breathes inside a turning black-and-white
// ring. Windows draws the pointer itself, so the dot is a real system cursor — an animated .ani
// built from the chosen accent (see cursor-format.js) and handed to SetSystemCursor by the window
// helper. Only the standard arrow is replaced unless the user asks for the text and link cursors to
// be replaced too; a dot over an I-beam costs more than it gains.
//
// The helper puts the user's own cursor back when it exits, so not even a killed NetStar Shell leaves the
// dot behind for the session. The size and motion are part of the file, so a display or accessibility
// change rebuilds it instead of leaving Windows to stretch a 32px frame.
//
// The pointer is also taken off the screen entirely while the guide card is up — the card is walked
// with the pad, so a dot resting over the game behind it is only noise. That is a system-wide swap to
// a transparent cursor rather than the card's page hiding its own pointer, and it is undone when the
// card closes.

const fs = require('node:fs')
const path = require('node:path')
const { app } = require('electron')
const format = require('./cursor-format')
const windowList = require('./windows')

let applied = null // { key, accent, options, files }
// What the pointer should be doing, which is not yet what Windows is drawing: every swap is answered
// by the window helper a moment later, and the card can be closed again in between.
let wantHidden = false
// Whether the blank is what Windows draws, or is about to be.
let hidden = false
// The helper answers one cursor request at a time and the last one to land is what Windows draws, so
// requests are queued: a close that arrives while an open is still being applied cannot have its dot
// overwritten by that open's blank.
let queue = Promise.resolve()

function serial(task) {
  const next = queue.then(task, task)
  // A request that failed must not stop the ones after it.
  queue = next.then(
    () => {},
    () => {},
  )
  return next
}

// The arrow keeps the plain dot; text and links get the dot with a line through it.
const SHAPES = [
  { name: 'netstar-pointer.ani', shape: 'dot' },
  { name: 'netstar-pointer-text.ani', shape: 'crossed' },
  { name: 'netstar-pointer-hand.ani', shape: 'crossed' },
]

function folder() {
  return path.join(app.getPath('userData'), 'cursor')
}

function normalise(options = {}) {
  const size = Number(options.size)
  const motion = String(options.motion || '')
  const shapes = String(options.shapes || '')
  return {
    size: [32, 48, 64].includes(size) ? size : 32,
    motion: ['spin', 'slow', 'still'].includes(motion) ? motion : 'spin',
    shapes: shapes === 'arrow' ? 'arrow' : 'all',
  }
}

// The blank cursor is a few bytes, written again each time so a cleaned-out folder cannot leave the
// pointer off the screen with no file to draw.
function blankFile() {
  const file = path.join(folder(), 'netstar-pointer-blank.cur')
  fs.mkdirSync(folder(), { recursive: true })
  fs.writeFileSync(file, format.blank())
  return file
}

function blankPaths() {
  const file = blankFile()
  return [file, file, file]
}

// The work of apply(), without the queue: it is called from queued tasks as well, and a task that
// waited on the queue from inside itself would wait for ever.
async function applyNow(accent, options = {}) {
  const next = normalise(options)
  const colour = String(accent || '').toLowerCase()
  const key = `${colour}|${next.size}|${next.motion}|${next.shapes}`
  // The frames are a few milliseconds of pixel work, so they are only drawn again when the accent,
  // size, motion or shape set changes — unless the pointer is off the screen, where the files still
  // have to be handed over as the blank.
  if (applied && applied.key === key && !hidden) return { ok: true }

  // Changing from the full set to the arrow alone has to put text and links back as well, and the
  // helper has one call that restores them all. A brief native cursor while the new files are
  // written is better than a stale crossed dot left on a link.
  if (applied) await restoreNow()

  const chosen = next.shapes === 'arrow' ? SHAPES.slice(0, 1) : SHAPES
  const files = chosen.map((entry) => path.join(folder(), entry.name))
  try {
    fs.mkdirSync(folder(), { recursive: true })
    chosen.forEach((entry, index) => {
      fs.writeFileSync(files[index], format.build(colour, entry.shape, next))
    })
  } catch (error) {
    return { ok: false, error: `could not write the pointer: ${error.message}` }
  }
  const result = await windowList.systemCursor(hidden ? blankPaths() : files)
  if (result.ok) applied = { key, accent: colour, options: next, files }
  return result
}

// The user's own cursor comes back.
async function restoreNow() {
  applied = null
  return windowList.systemCursor(null)
}

/** What re-drawing the dot means: the saved files again, or the user's own pointer if none was ever applied. */
async function paintDot() {
  const previous = applied
  // applyNow() answers "already applied" when the key has not changed, which is true of the dot but
  // not of what Windows is drawing: clearing it is what hands the files over again.
  applied = null
  return previous ? applyNow(previous.accent, previous.options) : restoreNow()
}

async function apply(accent, options = {}) {
  return serial(() => applyNow(accent, options))
}

function restore() {
  return serial(restoreNow)
}

/**
 * Takes the pointer off the screen while something else owns the display. The system cursors are
 * replaced with a transparent one rather than the card's page hiding its own, so the hiding is the
 * whole screen's: a dot parked in a corner, over a game or over the card, stops being drawn at all.
 * All three pointers go, because a text field or a link behind the card would otherwise bring its
 * I-beam or hand back. show() is what puts the dot on screen again.
 */
async function hide() {
  wantHidden = true
  if (hidden) return { ok: true }
  return serial(async () => {
    // The card closed again while this was waiting its turn: there is nothing to hide.
    if (!wantHidden) return { ok: true }
    let files = []
    try {
      files = blankPaths()
    } catch (error) {
      return { ok: false, error: `could not write the pointer: ${error.message}` }
    }
    const result = await windowList.systemCursor(files)
    // The blank counts as hidden whatever the helper answered: an answer that went missing may still
    // have replaced the pointer, and show() is the call that puts a pointer back either way.
    hidden = true
    if (!wantHidden) {
      // The card went away while the blank was landing. No later hide follows this one, so the dot
      // has to come back now — otherwise the pointer is left off the screen with nothing open.
      hidden = false
      return paintDot()
    }
    return result
  })
}

// The dot comes back, at the size and shape the settings ask for; with none ever applied, the user's
// own pointer does.
async function show() {
  wantHidden = false
  // Nothing on the screen to bring back. A hide that is still in flight checks the same flag when it
  // lands and puts the dot back itself, which is what makes a fast open-then-close safe.
  if (!hidden) return { ok: true }
  hidden = false
  return serial(async () => {
    // The card came back while this was waiting its turn: that hide owns the pointer now and applies
    // its own blank.
    if (wantHidden) return { ok: true }
    return paintDot()
  })
}

// Startup: a pointer left behind by a NetStar Shell that was killed is put back first, so a restart never
// mistakes the leftover dot for the desktop's own cursor and adopts it as the thing to restore.
async function start(accent, options) {
  try {
    await restore()
  } catch {
    // A desktop pointer that could not be put back now must not keep the dot from going on.
  }
  return apply(accent, options)
}

// A display, DPI or cursor-size change can make Windows forget the custom cursor. The files are
// already on disk, but rebuilding them is cheap and guarantees the selected size is the one drawn.
// While the pointer is off the screen there is nothing to redraw: the files are handed over again
// when the card closes, from the state kept here.
async function reapply() {
  if (!applied) return { ok: false, error: 'the pointer has not been applied' }
  if (hidden) return { ok: true }
  const { accent, options } = applied
  return serial(async () => {
    applied = null
    return applyNow(accent, options)
  })
}

function status() {
  return {
    applied: Boolean(applied),
    hidden,
    size: applied ? applied.options.size : 0,
    motion: applied ? applied.options.motion : '',
    shapes: applied ? applied.options.shapes : '',
  }
}

module.exports = { apply, restore, start, reapply, hide, show, status }
