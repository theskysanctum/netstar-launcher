'use strict'

// Parental controls for the Adult section. Two things are kept: a PIN, and whether the section is
// allowed at all. The section is only there once a PIN has been set; the switch then keeps it away
// while the PIN stays in use. Only a salted scrypt hash is written, so the file cannot be read to
// learn the PIN, and changing the PIN, moving the switch or removing the PIN all need it.
//
// The section is a session, not a setting: the PIN opens it, and putting the launcher away, leaving the
// section or changing any of these settings locks it again. That is the difference between a switch a
// child can leave on and a PIN that actually guards the shelf.

const path = require('node:path')
const { app } = require('electron')
const { readJson, writeJson } = require('./store-file')
const pinHash = require('./pin-hash')

const FREE_TRIES = 5
const BLOCK_MS = 30 * 1000
const BLOCK_MAX_MS = 5 * 60 * 1000

const EMPTY = { pinSet: false, salt: '', hash: '', hidden: false, attempts: 0, blockedUntil: 0 }

let cache = null
// Saves are serialized, so two quick clicks cannot both start from the same older state.
let writeQueue = Promise.resolve()
// The shelf is open while the launcher is in use. Putting the launcher away or leaving the section
// closes it again, so the next person to walk up finds it locked.
let open = false
const listeners = new Set()

function filePath() {
  return path.join(app.getPath('userData'), 'parental.json')
}

function clean(input) {
  const salt = String((input && input.salt) || '')
  const hash = String((input && input.hash) || '')
  // A PIN needs both halves of the hash; without one there is no section to hide either.
  const pinSet = Boolean(salt && hash)
  // Files written when the PIN and the switch were one setting said `enabled`; that was the switch.
  const wanted = input && input.hidden !== undefined ? input.hidden : input && input.enabled
  const attempts = Number(input && input.attempts)
  const blocked = Number(input && input.blockedUntil)
  return {
    pinSet,
    salt: pinSet ? salt : '',
    hash: pinSet ? hash : '',
    hidden: pinSet ? Boolean(wanted) : false,
    attempts: Number.isFinite(attempts) ? Math.max(0, Math.min(1000, Math.round(attempts))) : 0,
    blockedUntil: Number.isFinite(blocked) && blocked > 0 ? Math.round(blocked) : 0,
  }
}

async function read() {
  if (cache) return cache
  cache = clean(await readJson(filePath(), EMPTY))
  return cache
}

function write(next) {
  const run = writeQueue.then(async () => {
    cache = next
    try {
      await writeJson(filePath(), next)
    } catch {
      // The choice still applies for this session even if it cannot be written.
    }
    return next
  })
  writeQueue = run.catch(() => {})
  return run
}

function emit() {
  const current = isUnlocked()
  for (const listener of listeners) {
    try {
      listener(current)
    } catch {
      // a listener that fails is not a reason to lose the lock state
    }
  }
}

function isUnlocked() {
  return open
}

function lock() {
  const was = open
  open = false
  if (was) emit()
  return { unlocked: false }
}

function unlockForWindow() {
  open = true
  emit()
}

function secondsLeft(blockedUntil) {
  return Math.max(1, Math.ceil((Number(blockedUntil) - Date.now()) / 1000))
}

/**
 * Checks the digits against the saved PIN, with a small backoff after repeated misses. Both the
 * settings pane and the unlock prompt come through here, so neither is a way around the other.
 */
async function attempt(pin) {
  const saved = await read()
  if (!saved.pinSet) return { ok: false, error: 'No PIN is set.' }
  const now = Date.now()
  if (saved.blockedUntil > now) {
    return {
      ok: false,
      error: `Too many tries. Wait ${secondsLeft(saved.blockedUntil)} seconds and try again.`,
      blocked: true,
    }
  }
  if (pinHash.matches(saved, pin)) {
    if (saved.attempts || saved.blockedUntil) await write({ ...saved, attempts: 0, blockedUntil: 0 })
    return { ok: true }
  }
  const attempts = saved.attempts + 1
  // Five free tries, then a wait that doubles each time, up to five minutes. Persisted, so closing
  // the launcher is not a way to start over.
  const blockedUntil =
    attempts >= FREE_TRIES ? now + Math.min(BLOCK_MAX_MS, BLOCK_MS * 2 ** (attempts - FREE_TRIES)) : 0
  await write({ ...saved, attempts, blockedUntil })
  return {
    ok: false,
    error: blockedUntil
      ? `Too many tries. Wait ${secondsLeft(blockedUntil)} seconds and try again.`
      : 'That PIN is not right.',
    blocked: Boolean(blockedUntil),
  }
}

/** What the pane and the Games tab ask about: the settings, and whether this session is unlocked. */
async function state() {
  const saved = await read()
  return { pinSet: saved.pinSet, hidden: saved.hidden, unlocked: isUnlocked() }
}

/** Opens the Adult section after a correct PIN, for as long as the launcher is in use. */
async function unlock(pin) {
  const checked = await attempt(pin)
  if (!checked.ok) return checked
  unlockForWindow()
  return { ok: true, state: await state() }
}

/** Checks a PIN without opening the Adult section, for the kiosk switch. */
async function check(pin) {
  return attempt(pin)
}

/**
 * The pane's one action: set or change the PIN, move the switch, or remove the PIN. With no PIN set,
 * the digits in the PIN field become the new one. With a PIN set, that field is the current PIN and
 * every change needs it, so neither the switch nor the PIN can be moved without it.
 */
async function save(input = {}) {
  const saved = await read()
  const pin = String(input.pin || '').trim()
  const next = String(input.newPin || '').trim()

  if (saved.pinSet) {
    const checked = await attempt(pin)
    if (!checked.ok) return checked
  }

  // Removing the PIN takes the Adult section away with it, which is where no PIN leaves it.
  if (input.remove === true) {
    lock()
    await write({ ...EMPTY })
    return { ok: true, state: await state() }
  }

  const chosen = saved.pinSet ? next : pin
  if (!saved.pinSet && !chosen) return { ok: false, error: 'Choose a PIN of 4 to 8 digits.' }
  if (chosen && !pinHash.validPin(chosen)) return { ok: false, error: 'A PIN is 4 to 8 digits.' }

  const salt = chosen ? pinHash.newSalt() : saved.salt
  const hash = chosen ? pinHash.hashPin(chosen, salt) : saved.hash
  // Any change to the PIN re-locks the section: the old unlock was permission for the old state.
  lock()
  await write(clean({ pinSet: true, salt, hash, hidden: Boolean(input.hidden) }))
  return { ok: true, state: await state() }
}

/** A listener for the lock state, so an open launcher can redraw when the shelf locks itself. */
function onChange(listener) {
  if (typeof listener !== 'function') return () => {}
  listeners.add(listener)
  return () => listeners.delete(listener)
}

module.exports = {
  state,
  save,
  unlock,
  lock,
  check,
  attempt,
  isUnlocked,
  onChange,
  filePath,
}
