'use strict'

// Where the launcher was left: the tab that was open and the chip pressed on it, so the next open
// comes back to that place instead of the front page. It is not a setting, and the page checks each
// value against the chips it draws before it uses one, so a place this build no longer has opens the
// tab without a chip rather than an empty grid.

const path = require('node:path')
const { app } = require('electron')
const { readJson, writeJson } = require('./store-file')

const TABS = new Set(['apps', 'extensions', 'gaming', 'web', 'media', 'shop', 'emulation'])
const FRONT = { version: 1, tab: 'gaming', filters: { apps: '', gaming: '', web: '', shop: '' } }
const MAX_CHARS = 40

let cache = null
// Writes go one at a time: two redraws close together would otherwise write the same temporary file
// at once, and the place that stays on disk could be the older one.
let queue = Promise.resolve()

function filePath() {
  return path.join(app.getPath('userData'), 'launcher-place.json')
}

function text(value) {
  return typeof value === 'string' ? value.slice(0, MAX_CHARS) : ''
}

function clean(input) {
  const filters = input && input.filters && typeof input.filters === 'object' ? input.filters : {}
  return {
    version: 1,
    tab: input && TABS.has(input.tab) ? input.tab : FRONT.tab,
    filters: {
      apps: text(filters.apps),
      gaming: text(filters.gaming),
      web: text(filters.web),
      shop: text(filters.shop),
    },
  }
}

async function get() {
  if (!cache) cache = clean(await readJson(filePath(), FRONT))
  return cache
}

// The page saves on every redraw, so a place it already has opened is not written again.
async function set(input) {
  const next = clean(input)
  if (cache && JSON.stringify(cache) === JSON.stringify(next)) return cache
  cache = next
  queue = queue.then(() => writeJson(filePath(), next)).catch(() => {})
  await queue
  return cache
}

module.exports = { get, set, filePath }
