'use strict'

// Saving and loading a state is the launcher's, not a hotkey's: no pad button is bound to either in
// the kiosk fragment, so a couch press cannot overwrite a save by resting on the pad. Instead the
// panel hides, the game gets the focus back, and one function key goes to it — the keys that fragment
// binds for this. The states folder is then watched, because "the key went out" is not "a file was
// written", and a card that says "saved" has to have a file behind it.

const fs = require('node:fs')
const path = require('node:path')

// What netshell-retroarch.cfg binds: F2 saves, F4 loads.
const SAVE_KEY = 0x71
const LOAD_KEY = 0x73
const SAVE_MS = 3000 // a state is on disk well before this is up
const POLL_MS = 250

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Every file under a folder, two levels deep, which is as far as the states tree goes. */
function walk(folder, depth, visit) {
  let entries = []
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = path.join(folder, entry.name)
    if (entry.isDirectory()) {
      if (depth < 2) walk(full, depth + 1, visit)
      continue
    }
    let stat = null
    try {
      stat = fs.statSync(full)
    } catch {
      continue
    }
    visit(full, stat)
  }
}

/**
 * The states folder the running install writes to: the active profile's folder when profiles are
 * on, otherwise the one core's folder inside the install's own states folder.
 */
function statesFolder(installDir, core, profileStates = '') {
  if (profileStates) return String(profileStates)
  const root = path.join(String(installDir || ''), 'states')
  const named = core ? path.join(root, String(core)) : ''
  if (named) {
    try {
      if (fs.statSync(named).isDirectory()) return named
    } catch {
      // no folder for that core yet: the whole tree is watched instead
    }
  }
  return root
}

/** The newest file in the tree — a save rewrites one of these, so its timestamp moving is the proof. */
function newest(folder) {
  let best = { time: 0, name: '' }
  walk(folder, 0, (full, stat) => {
    if (stat.mtimeMs > best.time) best = { time: stat.mtimeMs, name: path.relative(folder, full) }
  })
  return best
}

/** Whether any real state file exists, thumbnails aside. */
function anyState(folder) {
  let found = false
  walk(folder, 0, (full) => {
    if (/\.state$/i.test(full)) found = true
  })
  return found
}

/**
 * Save the running game to RetroArch's current slot. `press` sends one function key to the game and
 * answers whether it went out; the states folder decides whether anything came of it.
 */
async function save(installDir, core, press, profileStates = '') {
  const folder = statesFolder(installDir, core, profileStates)
  const before = newest(folder)
  const sent = await press(SAVE_KEY)
  if (!sent) return { ok: false, reason: 'nofocus' }
  const deadline = Date.now() + SAVE_MS
  while (Date.now() < deadline) {
    await wait(POLL_MS)
    const after = newest(folder)
    if (after.time > before.time) return { ok: true, file: after.name }
  }
  return { ok: false, reason: 'nothing' }
}

/**
 * Load the running game's current slot. Only offered when a state file exists at all: with none,
 * RetroArch would do nothing and the card would be claiming something that never happened.
 */
async function load(installDir, core, press, profileStates = '') {
  const folder = statesFolder(installDir, core, profileStates)
  if (!anyState(folder)) return { ok: false, reason: 'empty' }
  const sent = await press(LOAD_KEY)
  return sent ? { ok: true } : { ok: false, reason: 'nofocus' }
}

module.exports = { save, load, statesFolder, anyState, newest, SAVE_KEY, LOAD_KEY }
