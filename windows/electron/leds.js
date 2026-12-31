'use strict'

const path = require('node:path')
const { app } = require('electron')
const { readJson, writeJson } = require('./store-file')

// The pad's lights: a lightbar colour and a five-bit player dot pattern, where the bits are the
// dots left to right in front of the touchpad. 0x04 is the centre dot, the way one controller
// looks on a console.
const DEFAULTS = { colour: '#0000ff', pattern: 0x04 }

let cache = null

function filePath() {
  return path.join(app.getPath('userData'), 'leds.json')
}

// Anything missing or wrong falls back to the default, so a hand-edited file cannot leave the
// pad unlit.
function clean(input) {
  const colour = String((input && input.colour) || '').toLowerCase()
  const pattern = Number(input && input.pattern)
  return {
    colour: /^#[0-9a-f]{6}$/.test(colour) ? colour : DEFAULTS.colour,
    pattern: Number.isInteger(pattern) && pattern >= 0 && pattern <= 0x1f ? pattern : DEFAULTS.pattern,
  }
}

function cleanStore(input) {
  const store = { ...clean(input), profiles: {} }
  const profiles = input && input.profiles
  if (!profiles || typeof profiles !== 'object' || Array.isArray(profiles)) return store
  for (const [key, value] of Object.entries(profiles)) {
    if (key) store.profiles[String(key)] = clean(value)
  }
  return store
}

async function load() {
  if (cache) return cache
  try {
    cache = cleanStore(await readJson(filePath(), null))
  } catch {
    cache = cleanStore({})
  }
  return cache
}

// A pad's identity is the part of its key after the vendor and product. SDL writes a DualSense's
// Bluetooth address one way over Bluetooth (`0c-27-56-aa-b6-01`), possibly another over USB, and
// gives the model name when it has no address at all - so the same physical pad can arrive under
// two keys. Casing and punctuation are not part of the identity.
function canonical(key) {
  return String(key || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function modelOf(key) {
  const parts = String(key || '').split(':')
  if (parts.length < 2 || !parts[0] || !parts[1]) return ''
  return `${parts[0].toLowerCase()}:${parts[1].toLowerCase()}`
}

// Whether a key's identity is a hardware address (the SerialNumber SDL reports for a pad) rather
// than the model name it falls back to when there is none. Addresses are hex and punctuation only.
function isAddress(key) {
  const identity = String(key || '').split(':').slice(2).join(':')
  if (identity.length === 0 || !/^[0-9a-f:.\- ]+$/i.test(identity)) return false
  return identity.replace(/[^0-9a-f]/gi, '').length >= 12
}

/**
 * The profile this key belongs to: its own, one written with the same identity in another spelling,
 * or - when the pad came back without the details it had last time, as a Bluetooth DualSense can
 * after reconnecting - the only profile saved for that model. A model with several profiles keeps
 * them apart, because then there is no way to tell which pad this is.
 */
function profileKeyFor(store, key) {
  const id = String(key || '')
  if (!id) return ''
  if (store.profiles[id]) return id

  const wanted = canonical(id)
  if (!wanted) return ''
  const spelled = Object.keys(store.profiles).find((candidate) => canonical(candidate) === wanted)
  if (spelled) return spelled

  // The last resort: one profile for this model, and the two keys disagree about what the identity
  // even is - one an address, the other the model name. That is the same pad seen through a
  // transport that did not report its address, so its colour is kept rather than reset to white.
  // Two addresses are two pads and two names are two names; neither may borrow the other's colour.
  const model = modelOf(id)
  if (!model) return ''
  const sameModel = Object.keys(store.profiles).filter((candidate) => modelOf(candidate) === model)
  if (sameModel.length !== 1) return ''
  if (isAddress(sameModel[0]) === isAddress(id)) return ''
  return sameModel[0]
}

// A controller profile stores the same two values as the global fallback. With no key (or an
// unknown one) the fallback is returned, so a newly connected pad still gets sensible lights.
async function get(key) {
  const store = await load()
  const saved = profileKeyFor(store, key)
  return clean(saved ? store.profiles[saved] : store)
}

async function set(input, key) {
  const store = await load()
  const id = key ? String(key) : ''
  // A colour picked now belongs to the profile the pad already has, even when its identity arrived
  // in another spelling: writing a second key would leave two profiles for one pad.
  const target = id ? profileKeyFor(store, id) || id : ''
  const next = clean({ ...(target ? store.profiles[target] : store), ...(input || {}) })
  if (target) store.profiles[target] = next
  else {
    store.colour = next.colour
    store.pattern = next.pattern
  }
  cache = store
  try {
    await writeJson(filePath(), store)
  } catch {
    // The choice still applies for this session even if it cannot be written.
  }
  return next
}

module.exports = { get, set, DEFAULTS }
