'use strict'

const settings = require('./settings')

// NetStar Shell's own cues: a chime when the shell starts, a rise when a phone connects, a fall when one
// drops, and a soft bell for a notification a phone sent. The sounds are drawn in the bar's page
// (src/sfx.js); the main process only decides which one is due and whether it is wanted at all.
const CUES = new Set(['startup', 'connect', 'disconnect', 'notify'])
// A cue decided before the bar has finished loading is held rather than dropped. Four is more than a
// start-up can produce.
const HELD_MAX = 4

let target = null
const held = []

function deliver(cue) {
  if (!target || target.isDestroyed()) return false
  // A cue sent while the page is still loading reaches nobody: the listener belongs to the page's
  // own script. It is held instead and sent once the page has finished (see attach).
  if (target.isLoading()) return false
  target.send('sound:play', cue)
  return true
}

// A held cue is only taken off the list once it has actually gone out: the page is still counted as
// loading for the instant did-finish-load fires, so the flush waits a beat and puts back anything it
// could not send.
function flush() {
  if (!held.length || !target || target.isDestroyed()) return
  const pending = held.splice(0, held.length)
  for (const cue of pending) {
    if (deliver(cue)) continue
    held.unshift(cue)
    setTimeout(flush, 120)
    return
  }
}

/** Points the cues at the window that makes them, so they follow the bar when it is recreated. */
function attach(webContents) {
  target = webContents || null
  if (!target) return
  target.once('did-finish-load', () => setTimeout(flush, 60))
}

/** Plays one cue, if sounds are on. Anything due before the bar is loaded waits for it. */
function play(cue) {
  if (!CUES.has(cue)) return
  settings
    .get()
    .then((prefs) => {
      if (!prefs.sounds) return
      if (deliver(cue)) return
      held.push(cue)
      if (held.length > HELD_MAX) held.shift()
    })
    .catch(() => {})
}

module.exports = { attach, play }
