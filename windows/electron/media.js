'use strict'

// The Media Center's library: the folders the user picked in Settings, and the films and episodes
// inside them. Nothing is streamed and nothing is looked up on the web — a file is a tile only when
// it is on this PC, in a folder the user chose.
//
// The scan walks each folder three levels down and stops at a few thousand files, so a folder that
// holds a whole drive cannot hold the launcher for minutes. Its result is kept in memory until the
// user asks for another scan or changes the folders.

const fsp = require('node:fs/promises')
const path = require('node:path')
const { app, dialog } = require('electron')
const { readJson, writeJson } = require('./store-file')
// The one rule for a film's name, shared with the player page.
const { titleOf } = require('../src/shared/media-title')

const VIDEO = new Set([
  '.mp4',
  '.mkv',
  '.webm',
  '.mov',
  '.m4v',
  '.avi',
  '.wmv',
  '.mpg',
  '.mpeg',
  '.ts',
  '.m2ts',
  '.flv',
  '.ogv',
])
// Deep enough for Films/2024/Title.mkv and Shows/Season 1/Episode.mkv, and no deeper.
const MAX_DEPTH = 3
const MAX_ITEMS = 3000
// Anything under this is a test clip or a trailer, not a film.
const MIN_BYTES = 5 * 1024 * 1024
const SKIP = new Set(['node_modules', '$RECYCLE.BIN', 'System Volume Information'])

function filePath() {
  return path.join(app.getPath('userData'), 'media.json')
}

async function walk(root, depth, out) {
  if (out.length >= MAX_ITEMS || depth > MAX_DEPTH) return
  let entries = []
  try {
    entries = await fsp.readdir(root, { withFileTypes: true })
  } catch {
    // a folder that cannot be read is skipped, not fatal
    return
  }
  for (const entry of entries) {
    if (out.length >= MAX_ITEMS) return
    const full = path.join(root, entry.name)
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue
      await walk(full, depth + 1, out)
      continue
    }
    if (!entry.isFile()) continue
    const ext = path.extname(entry.name).toLowerCase()
    if (!VIDEO.has(ext)) continue
    let stat = null
    try {
      stat = await fsp.stat(full)
    } catch {
      continue
    }
    if (stat.size < MIN_BYTES) continue
    out.push({
      id: full,
      path: full,
      title: titleOf(full),
      folder: root,
      ext: ext.slice(1),
      size: stat.size,
      mtime: stat.mtimeMs,
    })
  }
}

async function scan(folders) {
  const items = []
  for (const folder of folders) await walk(folder, 0, items)
  items.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }))
  return items
}

let cache = null

async function save(folders) {
  await writeJson(filePath(), { folders })
  cache = { folders, items: [] }
  cache.items = await scan(folders)
  return cache
}

/** The library as the launcher draws it: the folders, and the films found in them. */
async function read() {
  if (cache) return cache
  const saved = await readJson(filePath(), { folders: [] })
  const folders = (Array.isArray(saved && saved.folders) ? saved.folders : []).filter(
    (folder) => typeof folder === 'string' && folder.length > 0,
  )
  cache = { folders, items: [] }
  cache.items = await scan(folders)
  return cache
}

async function rescan() {
  const current = await read()
  current.items = await scan(current.folders)
  return current
}

/** Asks for folders with Windows' own picker, then adds them and scans. */
async function pick(parent) {
  const result = await dialog.showOpenDialog(parent, {
    title: 'Media folders',
    buttonLabel: 'Add',
    properties: ['openDirectory', 'multiSelections'],
  })
  if (result.canceled) return []
  return result.filePaths.filter((folder) => folder.length > 0)
}

async function add(folders) {
  const current = await read()
  const next = [...current.folders]
  for (const folder of folders) {
    const resolved = path.resolve(folder)
    if (!next.some((known) => path.resolve(known) === resolved)) next.push(resolved)
  }
  return save(next)
}

async function remove(folder) {
  const current = await read()
  const resolved = path.resolve(String(folder || ''))
  const next = current.folders.filter((known) => path.resolve(known) !== resolved)
  return save(next)
}

module.exports = { read, rescan, add, remove, pick, titleOf, filePath }
