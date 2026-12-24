'use strict'

// The last few things opened from the launcher, newest first. It is a convenience, not a history:
// twelve entries, deduplicated by kind and id, and clearable from the launcher itself.

const path = require('node:path')
const { app } = require('electron')
const { readJson, writeJson } = require('./store-file')

const MAX = 12
const KINDS = new Set(['program', 'site', 'launcher', 'game', 'webgame', 'mygame'])
let cache = null

function filePath() {
  return path.join(app.getPath('userData'), 'recents.json')
}

function clean(input) {
  const items = Array.isArray(input && input.items) ? input.items : []
  const seen = new Set()
  const list = []
  for (const entry of items) {
    if (!entry || !KINDS.has(entry.kind) || !entry.id || !entry.name) continue
    const key = `${entry.kind}:${entry.id}`
    if (seen.has(key)) continue
    seen.add(key)
    list.push({
      kind: entry.kind,
      id: String(entry.id),
      name: String(entry.name),
      at: String(entry.at || new Date().toISOString()),
      // Kept so the recent strip can leave an adult tile out while the section is locked.
      adult: Boolean(entry.adult),
    })
    if (list.length >= MAX) break
  }
  return list
}

async function list() {
  if (cache) return cache
  cache = clean(await readJson(filePath(), { version: 1, items: [] }))
  return cache
}

async function add(input) {
  const entry = clean({ items: [{ ...input, at: new Date().toISOString() }] })[0]
  if (!entry) return list()
  const current = await list()
  cache = clean({
    version: 1,
    items: [entry, ...current.filter((old) => !(old.kind === entry.kind && old.id === entry.id))],
  })
  await writeJson(filePath(), { version: 1, items: cache }).catch(() => {})
  return cache
}

async function clear() {
  cache = []
  await writeJson(filePath(), { version: 1, items: [] }).catch(() => {})
  return cache
}

module.exports = { list, add, clear, filePath }
