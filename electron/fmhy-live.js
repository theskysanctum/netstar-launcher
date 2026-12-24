'use strict'

// NetStar Shell's own copy of the FMHY shelves, fetched from the wiki and kept in the user's store. The
// harvest checked into the repo (electron/fmhy-sites.js) is the floor: it is the list the launcher
// starts from, and this file replaces it once a newer one has arrived. A refresh that fails, or that
// comes back far too small, changes nothing, so a bad afternoon upstream cannot empty the Hubs tab.
//
// The list is read once, at start, and written only when the wiki really moved: the tiles keep their
// ids, so the place a site has on the shelf does not move under the pointer either.

const path = require('node:path')
const { app } = require('electron')
const { readJson, writeJson } = require('./store-file')
const { harvestAll, MINIMUM, sortsOf } = require('./fmhy-source')

// A day between reads: the wiki moves by the day, not by the hour.
const MAX_AGE = 24 * 60 * 60 * 1000

let cache = null
let loaded = false
let running = null

function filePath() {
  return path.join(app.getPath('userData'), 'fmhy-sites.json')
}

function text(value) {
  return typeof value === 'string' ? value.slice(0, 200) : ''
}

// Rows that have what a tile needs, and nothing else: a hand-edited file cannot put a shape into the
// launcher it cannot draw.
function cleanRows(input) {
  const rows = Array.isArray(input && input.rows) ? input.rows : []
  const out = []
  const ids = new Set()
  for (const row of rows) {
    if (!row || !row.id || !row.url || !row.kind) continue
    const id = text(row.id)
    if (!id || ids.has(id)) continue
    ids.add(id)
    out.push({
      id,
      name: text(row.name),
      url: text(row.url),
      kind: text(row.kind),
      type: text(row.type),
      tier: text(row.tier),
      section: text(row.section),
    })
  }
  return out
}

function clean(input) {
  const rows = cleanRows(input)
  // A list this short is a broken read, not a shorter wiki: the shipped harvest is better.
  if (rows.length < MINIMUM) return null
  const at = typeof input.at === 'string' ? input.at : ''
  const sorts = input.sorts && typeof input.sorts === 'object' ? input.sorts : sortsOf(rows)
  return { version: 1, at, rows, sorts }
}

function signature(rows) {
  return rows.map((row) => `${row.id}|${row.name}|${row.url}|${row.type}|${row.tier}`).join('\n')
}

async function load() {
  if (loaded) return cache
  loaded = true
  cache = clean(await readJson(filePath(), null))
  return cache
}

// The rows this copy holds, or null while the shipped harvest is still the one to draw.
function sites() {
  return cache ? cache.rows : null
}

function sorts() {
  return cache ? cache.sorts : null
}

function stamp() {
  return cache ? { at: cache.at, count: cache.rows.length } : null
}

// Reads the wiki and keeps the answer when it is whole. Only a real change is reported, so a start
// that finds the same list does not redraw the tab for nothing.
async function refresh() {
  if (running) return running
  running = (async () => {
    try {
      const { rows, sorts: read } = await harvestAll()
      if (rows.length < MINIMUM) throw new Error(`only ${rows.length} sites came back`)
      const changed = !cache || signature(cache.rows) !== signature(rows)
      cache = { version: 1, at: new Date().toISOString(), rows, sorts: read }
      await writeJson(filePath(), cache).catch(() => {})
      return { ok: true, changed, count: rows.length, at: cache.at }
    } catch (error) {
      return { ok: false, changed: false, error: String((error && error.message) || error) }
    } finally {
      running = null
    }
  })()
  return running
}

// The answer to "is the list due a read?": the age in the store decides, and a store that has never
// been written is due at once.
async function refreshIfStale(maxAge = MAX_AGE) {
  await load()
  const at = cache ? Date.parse(cache.at) : NaN
  if (Number.isFinite(at) && Date.now() - at < maxAge) {
    return { ok: true, changed: false, fresh: true, count: cache.rows.length, at: cache.at }
  }
  return refresh()
}

module.exports = { load, sites, sorts, stamp, refresh, refreshIfStale, filePath }
