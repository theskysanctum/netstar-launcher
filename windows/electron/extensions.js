'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')

// Extensions: programs people write for the launcher, kept out of its repository.
//
// An extension is a folder with an extension.json in it:
//
//   {
//     "name": "Hello",                  shown on the tile
//     "description": "Says hello",      the line under the name
//     "version": "1.0.0",
//     "kind": "python",                 "python" or "app"
//     "entry": "main.py",               the file Python runs; an app uses its own package.json
//     "glyph": "extension"              the mark the tile draws, or "" to tint from the name
//   }
//
// The folder draws a tile on the launcher's Extensions tab, one row per extension, A to Z.
//
// Two places hold extension folders: %APPDATA%\NetStar Shell\Extensions\<id>\ for the ones people write,
// and the NetStar Shell program folders beside the launcher (netstar-store and the like), which carry the
// manifest in their own repository. So a program is a tile of its own folder, not an entry in a list
// here. A folder in the Extensions folder wins over a checkout of the same name.
//
// A python extension is started with the Python on this PC, as a child process of its own, and the
// launcher reads nothing back from it. An app extension is an Electron app folder, started with the
// launcher's own Electron. Nothing of an extension is loaded in the launcher's page or in its main
// process. A folder without a readable manifest is skipped, so a half-copied extension leaves no
// broken tile behind.

// The folders that may hold an extension of the user's own: made when missing, so a first drop has
// somewhere to go.
function folder() {
  const { app } = require('electron')
  const root = path.join(app.getPath('appData'), 'NetStar Shell', 'Extensions')
  try {
    fs.mkdirSync(root, { recursive: true })
  } catch {
    // A folder that cannot be made is a folder with no extensions in it.
  }
  return root
}

/** A folder name is the id, so it has to be one: lower case letters, digits, a dash or underscore. */
function isId(name) {
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)
}

/** A NetStar Shell program folder: the manifest of its own is the only thing that makes it a tile. */
function isProgramFolder(name) {
  return /^netstar-[a-z0-9][a-z0-9_-]{0,63}$/.test(name)
}

function readDirectory(target) {
  try {
    return fs.readdirSync(target, { withFileTypes: true })
  } catch {
    return []
  }
}

/** Where a program of the family may be checked out: inside the launcher's folder, then beside it. */
function programBases() {
  const netstarPrograms = require('./netstar-programs')
  try {
    return [netstarPrograms.appBase(), netstarPrograms.siblingBase()]
  } catch {
    return []
  }
}

/**
 * Every extension folder on this PC, by id. The user's own folder comes first, so it wins over a
 * checkout of a program with the same name; beside the launcher only the family's own folders are
 * read, so a manifest in any other folder is not a tile.
 */
function directories() {
  const found = new Map()
  for (const entry of readDirectory(folder())) {
    if (entry.isDirectory() && isId(entry.name)) found.set(entry.name, path.join(folder(), entry.name))
  }
  for (const base of programBases()) {
    for (const entry of readDirectory(base)) {
      if (!entry.isDirectory() || !isProgramFolder(entry.name) || found.has(entry.name)) continue
      const directory = path.join(base, entry.name)
      if (!isFile(path.join(directory, 'extension.json'))) continue
      found.set(entry.name, directory)
    }
  }
  return found
}

/**
 * What an extension declares about itself, with the defaults its folder implies, or null when the
 * folder is not an extension at all.
 */
function describe(id, directory) {
  if (!isId(id) || !directory) return null
  let manifest = null
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(directory, 'extension.json'), 'utf8'))
  } catch {
    return null
  }
  if (!manifest || typeof manifest !== 'object') return null

  const name = typeof manifest.name === 'string' ? manifest.name.trim() : ''
  if (name.length === 0) return null

  const hasPython = isFile(path.join(directory, 'main.py'))
  const hasPackage = isFile(path.join(directory, 'package.json'))
  const kind = manifest.kind === 'app' || manifest.kind === 'python' ? manifest.kind : hasPackage ? 'app' : 'python'
  if (kind === 'python' && !hasPython) return null
  if (kind === 'app' && !hasPackage) return null

  return {
    id,
    name,
    description: typeof manifest.description === 'string' ? manifest.description.trim() : '',
    version: typeof manifest.version === 'string' ? manifest.version.trim() : '',
    kind,
    entry: typeof manifest.entry === 'string' && manifest.entry.trim().length > 0 ? manifest.entry.trim() : 'main.py',
    glyph: typeof manifest.glyph === 'string' ? manifest.glyph.trim() : '',
    tint: Number.isFinite(manifest.tint) ? manifest.tint : undefined,
    folder: directory,
  }
}

function isFile(target) {
  try {
    return fs.statSync(target).isFile()
  } catch {
    return false
  }
}

/** Every extension on this PC, A to Z by name. */
function list() {
  return [...directories()]
    .map(([id, directory]) => describe(id, directory))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name))
}

function read(id) {
  const name = String(id || '')
  return describe(name, directories().get(name))
}

/**
 * The extension behind a window, when the window's title carries its name. Every one runs on the
 * launcher's own Electron, so no path in a window names it and the title is all there is. The
 * extension's own mark rides along, so the bar wears the same one its tile does.
 */
function forWindow({ title, exe } = {}) {
  const binary = path.basename(String(exe || '')).toLowerCase().replace(/\.exe$/, '')
  if (binary !== 'electron') return null

  const wanted = String(title || '').trim().toLowerCase()
  if (wanted.length === 0) return null

  const found = list().find((extension) => {
    const name = extension.name.toLowerCase()
    return wanted === name || wanted.startsWith(`${name} —`) || wanted.startsWith(`${name} -`)
  })
  return found ? { name: found.name, glyph: found.glyph || 'extension', extension: true } : null
}

/** The Python on this PC: the Windows launcher first, then the plain name on the PATH. */
function python() {
  const candidates = [
    { command: 'py', args: ['-3'] },
    { command: 'python', args: [] },
    { command: 'python3', args: [] },
  ]
  for (const candidate of candidates) {
    const probe = spawnSync(candidate.command, [...candidate.args, '--version'], {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 5000,
    })
    if (probe && probe.status === 0) return candidate
  }
  return null
}

/** Starts an app extension with the launcher's Electron, the way the program rail starts a program. */
function launchApp(extension) {
  const netstarPrograms = require('./netstar-programs')
  const electron = netstarPrograms.runtime()
  if (!electron.ok) return { ok: false, error: `${extension.name} cannot start: ${electron.error}.` }
  const child = spawn(electron.execPath, [extension.folder], { detached: true, stdio: 'ignore' })
  child.unref()
  return { ok: true, pid: child.pid ?? 0 }
}

/** Starts a python extension on its own, as a tool of the user's. */
function launchPython(extension) {
  const interpreter = python()
  if (!interpreter) return { ok: false, error: `Python is not on this PC, so ${extension.name} cannot start.` }
  const child = spawn(interpreter.command, [...interpreter.args, extension.entry], {
    cwd: extension.folder,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  child.unref()
  return { ok: true, pid: child.pid ?? 0 }
}

/** The tile's click: an app is opened, a python extension is run as a tool. */
function launch(id) {
  const extension = read(id)
  if (!extension) return { ok: false, error: 'That extension is not installed.' }
  return extension.kind === 'app' ? launchApp(extension) : launchPython(extension)
}

module.exports = {
  folder,
  list,
  read,
  forWindow,
  python,
  launch,
}
