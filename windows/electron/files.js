'use strict'

// The launcher's own file manager: the places this PC has, one folder's entries, and one file opened
// in whatever app owns it. Nothing here reads inside a file and nothing changes one.

const fs = require('node:fs/promises')
const path = require('node:path')
const { app, shell } = require('electron')

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
const HOME_FOLDERS = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos']
// One folder is read a few entries at a time: a system folder holds thousands, and a stat for every
// one of them at once is a burst Windows does not thank us for.
const STAT_LIMIT = 64

async function mapLimit(items, limit, run) {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await run(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

// The drives this PC has: every letter that answers, with the room it has left.
async function drives() {
  const found = []
  await mapLimit(LETTERS, 8, async (letter) => {
    const root = `${letter}:\\`
    try {
      const stats = await fs.stat(root)
      if (!stats.isDirectory()) return
    } catch {
      return
    }
    let total = 0
    let free = 0
    try {
      const space = await fs.statfs(root)
      total = Number(space.blocks) * Number(space.bsize)
      free = Number(space.bavail) * Number(space.bsize)
    } catch {
      // a drive that cannot say how full it is still opens
    }
    found.push({ name: `${letter}:`, path: root, drive: true, dir: true, total, free })
  })
  found.sort((a, b) => a.name.localeCompare(b.name))
  return found
}

// This PC: the folders Windows keeps under the user, then the drives themselves.
async function places() {
  const home = app.getPath('home')
  const folders = []
  await Promise.all(
    HOME_FOLDERS.map(async (name) => {
      const full = path.join(home, name)
      try {
        const stats = await fs.stat(full)
        if (stats.isDirectory()) folders.push({ name, path: full, drive: false, dir: true })
      } catch {
        // a folder this profile does not have is not listed
      }
    }),
  )
  folders.sort((a, b) => HOME_FOLDERS.indexOf(a.name) - HOME_FOLDERS.indexOf(b.name))
  return { folders, drives: await drives() }
}

function parentOf(full) {
  const parent = path.dirname(full)
  return parent === full ? '' : parent
}

function describe(error) {
  const code = String((error && error.code) || '')
  if (code === 'EACCES' || code === 'EPERM') return 'That folder is not open to you.'
  if (code === 'ENOENT') return 'That folder is gone.'
  return 'That folder could not be read.'
}

/**
 * One folder's entries: its sub-folders first, then its files, each with the size and date it
 * carries. An entry Windows will not stat is left out rather than shown without facts.
 */
async function list(folder) {
  const full = path.resolve(String(folder || ''))
  let items = []
  try {
    items = await fs.readdir(full, { withFileTypes: true })
  } catch (error) {
    return { ok: false, error: describe(error), path: full, parent: parentOf(full), entries: [] }
  }
  const entries = await mapLimit(items, STAT_LIMIT, async (item) => {
    const target = path.join(full, item.name)
    try {
      const stats = await fs.stat(target)
      return {
        name: item.name,
        path: target,
        dir: stats.isDirectory(),
        size: stats.size,
        changed: stats.mtimeMs,
      }
    } catch {
      return null
    }
  })
  const kept = entries.filter((entry) => entry !== null)
  kept.sort(
    (a, b) =>
      Number(b.dir) - Number(a.dir) ||
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  )
  return { ok: true, path: full, parent: parentOf(full), entries: kept }
}

// The one thing copied and waiting to be pasted. A file manager of one window needs no more.
let copiedPath = ''

async function exists(target) {
  try {
    await fs.stat(target)
    return true
  } catch {
    return false
  }
}

// The name a copy takes in its new folder: the same one, then " (copy)", then " (copy 2)".
async function freeName(folder, base) {
  const ext = path.extname(base)
  const stem = ext ? base.slice(0, base.length - ext.length) : base
  let candidate = path.join(folder, base)
  let index = 0
  while (await exists(candidate)) {
    index += 1
    candidate = path.join(folder, `${stem}${index === 1 ? ' (copy)' : ` (copy ${index})`}${ext}`)
  }
  return candidate
}

function copyProblem(error) {
  const code = String((error && error.code) || '')
  if (code === 'ENOSPC') return 'That drive is full.'
  if (code === 'EEXIST') return 'There is already one with that name.'
  if (code === 'EACCES' || code === 'EPERM') return 'That is not open to you.'
  return 'That could not be copied.'
}

/** Puts one item aside, to be pasted into whichever folder is shown next. */
async function copy(source) {
  const full = path.resolve(String(source || ''))
  if (!(await exists(full))) return { ok: false, error: 'That is gone.' }
  copiedPath = full
  return { ok: true, name: path.basename(full) }
}

/** Copies the item put aside into this folder, under a name that folder does not already hold. */
async function paste(folder) {
  if (!copiedPath) return { ok: false, error: 'Nothing is copied.' }
  const source = copiedPath
  if (!(await exists(source))) {
    copiedPath = ''
    return { ok: false, error: 'The copied item is gone.' }
  }
  const target = path.resolve(String(folder || ''))
  // A folder copied into a folder inside itself would never finish.
  const inside = path.relative(source, target)
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) {
    return { ok: false, error: 'A folder cannot be copied into itself.' }
  }
  const destination = await freeName(target, path.basename(source))
  try {
    await fs.cp(source, destination, { recursive: true, errorOnExist: true, force: false })
  } catch (error) {
    return { ok: false, error: copyProblem(error) }
  }
  return { ok: true, name: path.basename(destination) }
}

/** Gives one item a new name in the folder it is in. The name cannot leave that folder. */
async function rename(target, name) {
  const full = path.resolve(String(target || ''))
  const wanted = String(name || '').trim()
  if (!wanted) return { ok: false, error: 'Type a name.' }
  if (wanted === '.' || wanted === '..') return { ok: false, error: 'That is not a name.' }
  if (/[\\/:*?"<>|]/.test(wanted)) return { ok: false, error: 'A name cannot hold any of \\ / : * ? " < > |' }
  if (!(await exists(full))) return { ok: false, error: 'That is gone.' }
  const next = path.join(path.dirname(full), wanted)
  if (next === full) return { ok: true, name: wanted }
  if (await exists(next)) return { ok: false, error: 'That name is already in this folder.' }
  try {
    await fs.rename(full, next)
  } catch {
    return { ok: false, error: 'That could not be renamed.' }
  }
  return { ok: true, name: wanted }
}

/** Moves one item to the Recycle Bin, so a mistaken press can be taken back. */
async function remove(target) {
  const full = path.resolve(String(target || ''))
  if (!(await exists(full))) return { ok: false, error: 'That is gone.' }
  try {
    await shell.trashItem(full)
  } catch {
    return { ok: false, error: 'That could not be moved to the Recycle Bin.' }
  }
  if (copiedPath === full) copiedPath = ''
  return { ok: true }
}

/** A file in the app Windows opens it with; the string back is that app's own complaint, if any. */
async function open(target) {
  const file = String(target || '')
  if (!file) return { ok: false, error: 'Nothing was chosen.' }
  const problem = await shell.openPath(file)
  return problem ? { ok: false, error: problem } : { ok: true }
}

module.exports = { places, list, open, drives, copy, paste, rename, remove }
