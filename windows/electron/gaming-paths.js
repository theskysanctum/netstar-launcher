'use strict'

// Where the Gaming tab reads from and where emulators are installed.
//
// Both used to be baked in: the ROM root was always ~/NetStar Shell/ROMs, and emulator detection only
// looked in the usual program folders. Neither suits a machine that keeps its games on another
// drive, so both are settings. The games side also takes pools — more folders, on any drive — which
// the library reads as one set, and the emulators side is searched one level down, because that is
// how NetStar Store lays an install out (Emulators/<emulator>/<program folder>/<exe>).
//
// The file is deliberately in the shared NetStar Shell settings folder (%APPDATA%\netstar), not this
// app's private corner of it: NetStar Store, ROMs, Downloads and Config each copy a paths.js that
// reads and writes the same file, so the emulators folder chosen here is where the store installs
// and the games folder chosen here is what the other programs read.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { readJsonSync, writeJsonSync } = require('./store-file')
const { app, dialog } = require('electron')

/** A folder as an absolute path, or '' when there is nothing usable in it. */
function absolute(value) {
  const text = String(value || '').trim()
  return text.length === 0 ? '' : path.resolve(text)
}

function unique(list) {
  const seen = new Set()
  const kept = []
  for (const folder of list) {
    if (!folder) continue
    const key = folder.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(folder)
  }
  return kept
}

/** The folders NetStar Shell sets up by default, so a fresh profile needs no choice at all. */
function defaults() {
  const home = os.homedir()
  return {
    romsRoot: path.join(home, 'NetStar Shell', 'ROMs'),
    emulatorsRoot: path.join(home, 'NetStar Shell', 'Emulators'),
    pools: [],
  }
}

function normalize(settings = {}) {
  const base = defaults()
  const romsRoot = absolute(settings.romsRoot) || base.romsRoot
  const emulatorsRoot = absolute(settings.emulatorsRoot) || base.emulatorsRoot
  // A pool that is the games folder itself would list every game twice.
  const pools = unique(Array.isArray(settings.pools) ? settings.pools.map(absolute) : []).filter(
    (folder) => folder.length > 0 && folder.toLowerCase() !== romsRoot.toLowerCase(),
  )
  return { romsRoot, emulatorsRoot, pools }
}

function file() {
  // The path every NetStar Shell program computes for this file: the same on all of them, since the
  // shared folder is named, not taken from whichever app is asking.
  return path.join(app.getPath('appData'), 'netstar-shell', 'gaming.json')
}

// The folders each program saved before this file existed: the store's installRoot and the romsRoot
// it wired MAME with, and a romsRoot in the library, the config and the downloads. A key the shared
// file has not answered yet is taken from the first of those that has one; once written, no key is
// missing again, so the import happens once per machine and a shared value always wins.
const LEGACY = [
  { program: 'NetStar ROMs', file: 'roms.json', keys: { romsRoot: 'romsRoot' } },
  { program: 'NetStar Downloads', file: 'downloads.json', keys: { romsRoot: 'romsRoot' } },
  { program: 'NetStar Store', file: 'store.json', keys: { emulatorsRoot: 'installRoot', romsRoot: 'romsRoot' } },
  { program: 'NetStar Setup', file: 'setup.json', keys: { romsRoot: 'romsRoot' } },
]

/** The file as written, or an empty object when it has never been written or cannot be read. */
function stored() {
  const raw = readJsonSync(file(), null)
  return raw !== null && typeof raw === 'object' ? raw : {}
}

function legacyFolders() {
  const found = {}
  for (const entry of LEGACY) {
    let saved
    try {
      saved = JSON.parse(fs.readFileSync(path.join(app.getPath('appData'), entry.program, entry.file), 'utf8'))
    } catch {
      continue
    }
    for (const [sharedKey, savedKey] of Object.entries(entry.keys)) {
      const value = saved && typeof saved[savedKey] === 'string' ? saved[savedKey].trim() : ''
      if (found[sharedKey] === undefined && value.length > 0) found[sharedKey] = value
    }
  }
  return found
}

function persist(settings) {
  writeJsonSync(file(), settings)
  return settings
}

function read() {
  const raw = stored()
  const missing = ['romsRoot', 'emulatorsRoot'].filter((key) => !String(raw[key] || '').trim())
  if (missing.length === 0) return normalize(raw)

  const found = legacyFolders()
  const patch = {}
  for (const key of missing) {
    if (found[key] !== undefined) patch[key] = found[key]
  }
  if (Object.keys(patch).length === 0) return normalize(raw)

  return persist(normalize({ ...raw, ...patch }))
}

function write(next) {
  return persist(normalize(next))
}

/** Every folder the ROM library reads: the games folder first, then the pools, without repeats. */
function romRoots(settings = read()) {
  return unique([settings.romsRoot, ...settings.pools])
}

/**
 * The folders an emulator may sit in: one per sub-folder of the emulators root, plus the root
 * itself for an emulator put straight there. Detection looks one level into each of them, which is
 * the shape NetStar Store installs (Emulators/retroarch/RetroArch-Win64/retroarch.exe).
 */
function emulatorRoots(settings = read()) {
  const roots = []
  try {
    for (const entry of fs.readdirSync(settings.emulatorsRoot, { withFileTypes: true })) {
      if (entry.isDirectory()) roots.push(path.join(settings.emulatorsRoot, entry.name))
    }
  } catch {
    // Not created yet: the root below is still the default place to look.
  }
  roots.push(settings.emulatorsRoot)
  return roots
}

function exists(folder) {
  try {
    return fs.statSync(folder).isDirectory()
  } catch {
    return false
  }
}

/** The settings as the Advanced pane shows them. */
function describe() {
  const settings = read()
  return {
    ...settings,
    romsRootExists: exists(settings.romsRoot),
    emulatorsRootExists: exists(settings.emulatorsRoot),
    pools: settings.pools.map((folder) => ({ folder, exists: exists(folder) })),
  }
}

const TITLES = {
  roms: 'Choose the games folder',
  emulators: 'Choose the emulators folder',
  pool: 'Add a folder of ROMs',
}

const BUTTONS = {
  roms: 'Use folder',
  emulators: 'Use folder',
  pool: 'Add folder',
}

/** Asks for one of the folders. Nothing is written until the answer is applied. */
async function choose(kind, parent) {
  const title = TITLES[kind]
  if (title === undefined) return { ok: false, error: 'That is not a folder NetStar Launcher knows.' }

  const settings = read()
  const defaultPath = kind === 'emulators' ? settings.emulatorsRoot : settings.romsRoot
  const result = await dialog.showOpenDialog(parent || undefined, {
    title,
    buttonLabel: BUTTONS[kind],
    defaultPath,
    properties: ['openDirectory', 'createDirectory'],
  })
  if (result.canceled || result.filePaths.length === 0) return { ok: false, cancelled: true }
  return { ok: true, folder: path.resolve(result.filePaths[0]) }
}

/** Points the games or the emulators at another folder, or adds one more pool. */
function apply(kind, folder) {
  const target = absolute(folder)
  if (target.length === 0) return { ok: false, error: 'Choose a folder first.' }

  const settings = read()
  if (kind === 'roms') write({ ...settings, romsRoot: target })
  else if (kind === 'emulators') write({ ...settings, emulatorsRoot: target })
  else if (kind === 'pool') write({ ...settings, pools: [...settings.pools, target] })
  else return { ok: false, error: 'That is not a folder NetStar Launcher knows.' }

  return { ok: true, paths: describe() }
}

function removePool(folder) {
  const target = absolute(folder)
  const settings = read()
  const kept = settings.pools.filter((pool) => pool.toLowerCase() !== target.toLowerCase())
  write({ ...settings, pools: kept })
  return { ok: true, paths: describe() }
}

module.exports = {
  defaults,
  file,
  read,
  write,
  normalize,
  romRoots,
  emulatorRoots,
  describe,
  choose,
  apply,
  removePool,
  absolute,
}
