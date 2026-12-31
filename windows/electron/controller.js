'use strict'

const gamepad = require('./gamepad')

// SDL3's buttons in the order gamepad.js lists them: GUIDE is the pad's own logo key, the one that
// opens NetStar Shell's card, and START/MENU is the one that opens the launcher. Both are edge-triggered,
// so a held button opens its panel once, not on every poll.
const GUIDE_BUTTON = 5
const START_BUTTON = 6
const POLL_MS = 50

let timer = null
let lastStart = false
let lastGuide = false

function start(options) {
  if (timer) return { running: true }
  const onStart = (options && options.onStart) || (() => {})
  const onGuide = (options && options.onGuide) || (() => {})
  const shouldHandle = (options && options.shouldHandle) || (() => true)
  const read = (options && options.sample) || (() => gamepad.read())
  timer = setInterval(() => {
    let sample = null
    try {
      sample = read()
    } catch {
      sample = null
    }
    if (!sample) {
      lastStart = false
      lastGuide = false
      return
    }
    const buttons = (sample && sample.buttons) || []
    const guide = Boolean(buttons[GUIDE_BUTTON])
    if (guide && !lastGuide) onGuide()
    lastGuide = guide
    const pressed = Boolean(buttons[START_BUTTON]) && shouldHandle()
    if (pressed && !lastStart) onStart()
    lastStart = pressed
  }, POLL_MS)
  return { running: true }
}

function stop() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  lastStart = false
  lastGuide = false
}

module.exports = { start, stop }
