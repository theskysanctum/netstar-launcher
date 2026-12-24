'use strict'

const path = require('node:path')
const { app } = require('electron')
const { readJson, writeJson } = require('./store-file')

// DualSense trigger-motor presets, one per trigger. These are the static effects DS4Windows
// exposes: a fixed resistance, a pulse and a full-click stop. A real game normally owns these
// motors; NetStar Shell uses the virtual Xbox pad, so on the desktop it can only offer a fixed effect.
const MODES = new Set(['off', 'rigid', 'pulse', 'fullClick'])
const DEFAULTS = { left: { mode: 'off', strength: 60 }, right: { mode: 'off', strength: 60 } }

let cache = null

function filePath() {
  return path.join(app.getPath('userData'), 'triggers.json')
}

// Anything missing or wrong falls back to the default, so a hand-edited file cannot leave the
// trigger motors in an unknown mode.
function cleanSide(input) {
  const mode = input && MODES.has(input.mode) ? input.mode : DEFAULTS.left.mode
  const strength = Number(input && input.strength)
  return {
    mode,
    strength: Number.isFinite(strength) ? Math.max(0, Math.min(100, Math.round(strength))) : DEFAULTS.left.strength,
  }
}

// Files written before the split hold one preset for both triggers; that shape still applies to
// both sides, so an existing choice is not lost.
function clean(input) {
  const legacy = input && (input.mode !== undefined || input.strength !== undefined) ? input : null
  return {
    left: cleanSide(input && input.left ? input.left : legacy),
    right: cleanSide(input && input.right ? input.right : legacy),
  }
}

async function load() {
  if (cache) return cache
  try {
    cache = clean(await readJson(filePath(), null))
  } catch {
    cache = clean({})
  }
  return cache
}

async function get() {
  const store = await load()
  return { left: { ...store.left }, right: { ...store.right } }
}

async function set(input) {
  const store = await load()
  const legacy = input && (input.mode !== undefined || input.strength !== undefined) ? input : null
  const merge = (name) => {
    const patch = input && input[name] ? input[name] : legacy
    return cleanSide({ ...store[name], ...(patch || {}) })
  }
  const next = { left: merge('left'), right: merge('right') }
  cache = next
  try {
    await writeJson(filePath(), next)
  } catch {
    // The choice still applies for this session even if it cannot be written.
  }
  return { left: { ...next.left }, right: { ...next.right } }
}

module.exports = { get, set, DEFAULTS, MODES }
