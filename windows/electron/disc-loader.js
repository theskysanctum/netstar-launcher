'use strict'

// NetStar Disc Loader: reads a disc in a drive and starts its ROM with the emulator its platform
// asks for. It follows the Loader of the Batocera SkyDisc add-on: the same disc format, the same
// SkySet folders, and the same BIOS copy from the disc root bios/ folder.
//
// It is part of NetStar Launcher itself: the page draws the sheet from `scan`, starts a disc with
// `start`, and a drive coming or going is reported through `watch`.
//
// A folder counts as a disc when it holds root, emu and rom:
//
//   root   marks the folder as a disc this loader owns; its content is not read
//   emu    the platform key (psx, saturn, gamecube, ...)
//   rom    one line: the ROM file, relative to the disc folder
//
// A folder with root and emu but no rom marker is a SkySet: every ROM file directly in it is one
// game for that platform, and a .cue wins over its .bin tracks. A drive is read whole: each drive's
// root and every folder under it are checked, so a disc or a SkySet can sit at the root or inside
// folders. Discs that share a folder form a collection, and that folder's path is the collection's
// name.
//
// The key picks the emulator the same way the Emulation section does, through netstar-core and the
// emulators the launcher already finds. Nothing here starts a download or reads the web: the disc
// is the only source.
//
// A drive root can hold a bios/ folder beside its games. At start, the BIOS files the game's system
// asks for are copied from there into the launcher's BIOS folder, only when the target file is
// missing, and the copied files are removed again when the emulator closes. An existing BIOS file is
// never overwritten.
//
// NETSTAR_DISC_ROOT points the scan at one folder instead of the drives, so the format can be
// tried without a disc. It is a test seam, not a setting.

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { app } = require('electron')
const emulation = require('./emulation')
const format = require('./disc-format')
const gamingPaths = require('./gaming-paths')
const installer = require('./disc-install')
const BIOS_TABLE = require('./data/batocera-bios.json')

// A disc sits a folder or two down; a deep or huge tree must not hold the sheet.
const MAX_DEPTH = 4
const MAX_FOLDERS = 2000
const WATCH_MS = 5000

/**
 * Every drive on this PC with its volume label; a folder instead when the test seam is set.
 * A network drive (type 4) is skipped: it is not a disc, and a drive that is away can hold the
 * scan for seconds.
 */
function drives() {
  const fixed = String(process.env.NETSTAR_DISC_ROOT || '').trim()
  if (fixed) return [{ root: path.resolve(fixed), label: '', optical: false, ready: true, test: true }]

  let text = ''
  try {
    text = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        "[System.IO.DriveInfo]::GetDrives() | ForEach-Object { '{0}|{1}|{2}|{3}' -f $_.Name.Substring(0,2), $_.DriveType, $(if ($_.IsReady) { '1' } else { '0' }), $(if ($_.IsReady) { $_.VolumeLabel } else { '' }) }",
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 },
    )
  } catch {
    return []
  }

  const found = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Za-z]:)\|([^|]*)\|([01])\|(.*)$/.exec(line.trim())
    if (!match) continue
    if (match[2].trim() === 'Network') continue
    found.push({
      root: `${match[1]}\\`,
      label: match[4].trim(),
      // An optical drive may hold a native game disc with none of the SkyDisc markers.
      optical: match[2].trim() === 'CDRom',
      ready: match[3] === '1',
      test: false,
    })
  }
  return found
}

/** One card for a disc folder that cannot be read, with the reason on it. */
function problemCard(drive, folder, collection, error) {
  return {
    drive: drive.test ? 'Folder' : drive.root.slice(0, 2),
    label: drive.label,
    collection,
    folder: path.resolve(folder),
    name: path.basename(folder) || 'disc',
    key: format.firstLine(path.join(folder, format.EMU_FILE)),
    slug: '',
    platform: '',
    rom: '',
    romPath: '',
    emulator: '',
    skyset: '',
    mount: drive.root,
    warning: '',
    error: String((error && error.message) || error),
  }
}

/** Every disc and SkySet game under one drive, the drive's own root folder included. */
function discsUnder(drive) {
  const discs = []
  let budget = MAX_FOLDERS
  const place = (disc, collection) => ({
    ...disc,
    drive: drive.test ? 'Folder' : drive.root.slice(0, 2),
    label: drive.label,
    collection,
  })

  const walk = (folder, depth) => {
    if (budget <= 0) return
    budget -= 1

    const relative = path.relative(drive.root, folder)
    const parent = relative === '' ? '' : path.dirname(relative)
    const collection = parent === '' || parent === '.' ? '' : parent.split(path.sep).join(' / ')
    const options = { collection, mount: drive.root, driveLabel: drive.label }

    if (format.isFile(path.join(folder, format.MARKER))) {
      try {
        if (fs.existsSync(path.join(folder, format.ROM_FILE))) {
          discs.push(place(format.resolveDisc(folder, options), collection))
        } else {
          const { games, problems } = format.resolveSet(folder, options)
          if (problems.length) games[0].warning = problems.join(' ')
          for (const game of games) discs.push(place(game, collection))
        }
      } catch (error) {
        discs.push(problemCard(drive, folder, collection, error))
      }
    } else {
      // A plain romset folder has no markers: its own name, or the disc label, names the platform.
      try {
        const plain = format.resolvePlainSet(folder, options)
        if (plain) {
          if (plain.problems.length) plain.games[0].warning = plain.problems.join(' ')
          for (const game of plain.games) discs.push(place(game, collection))
        }
      } catch {
        // a folder that cannot be read is skipped, like any other plain folder
      }
    }

    if (depth >= MAX_DEPTH) return
    let entries = []
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      return
    }
    for (const entry of entries) {
      if (budget <= 0) return
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      if (entry.name.startsWith('.')) continue
      walk(path.join(folder, entry.name), depth + 1)
    }
  }

  walk(drive.root, 0)
  return discs
}

/**
 * What tells the sheet that a drive came or went: the drive roots themselves, and whether each
 * root carries the disc marker. A letter or marker that differs is a change, so a disc pushed into
 * a drive that keeps its letter is seen too. This is a handful of checks, not a scan.
 */
function watchSignature() {
  const fixed = String(process.env.NETSTAR_DISC_ROOT || '').trim()
  if (fixed) {
    const root = path.resolve(fixed)
    return `${root}|${format.isFile(path.join(root, format.MARKER)) ? 1 : 0}`
  }

  const parts = []
  for (let code = 65; code <= 90; code += 1) {
    const root = `${String.fromCharCode(code)}:\\`
    if (!fs.existsSync(root)) continue
    parts.push(`${root}${format.isFile(path.join(root, format.MARKER)) ? '*' : ''}`)
  }
  return parts.join(' ')
}

const BOXART_TYPES = [
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
]
const MAX_BOXART_BYTES = 12 * 1024 * 1024

function folderFiles(folder, cache) {
  if (cache.has(folder)) return cache.get(folder)
  let files = []
  try {
    files = fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
  } catch {
    files = []
  }
  cache.set(folder, files)
  return files
}

/**
 * The optional box art next to a game: a PNG, JPG or JPEG with the same name as the entry,
 * returned as a data URL the page can show without opening another file route.
 */
function boxartFor(disc, cache = new Map()) {
  const folders = []
  if (disc.romPath) folders.push(path.dirname(disc.romPath))
  if (disc.folder) folders.push(path.resolve(disc.folder))
  const names = []
  if (disc.name) names.push(String(disc.name))
  if (disc.romPath) names.push(path.basename(disc.romPath, path.extname(disc.romPath)))
  if (disc.rom) names.push(path.basename(disc.rom, path.extname(disc.rom)))
  const wantedNames = [...new Set(names.filter(Boolean))]
  if (wantedNames.length === 0) return ''

  for (const folder of [...new Set(folders)]) {
    const files = folderFiles(folder, cache)
    if (files.length === 0) continue
    for (const [extension, type] of BOXART_TYPES) {
      for (const name of wantedNames) {
        const wanted = `${name}${extension}`.toLowerCase()
        const found = files.find((file) => file.toLowerCase() === wanted)
        if (!found) continue
        const file = path.join(folder, found)
        try {
          const stat = fs.statSync(file)
          if (!stat.isFile() || stat.size === 0 || stat.size > MAX_BOXART_BYTES) continue
          return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`
        } catch {
          continue
        }
      }
    }
  }
  return ''
}

let lastSignature = ''

/**
 * Every disc on this PC, with the emulator each one opens in. `launcherNames` comes from the
 * Emulation module, so the card names the same emulator a press on Start really uses.
 */
function scan() {
  lastSignature = watchSignature()
  const summary = emulation.launcherNames()
  const discs = []
  const native = []
  const boxartCache = new Map()
  for (const drive of drives()) {
    if (!format.isDirectory(drive.root)) continue
    const found = discsUnder(drive)
    for (const disc of found) {
      disc.boxart = boxartFor(disc, boxartCache)
      if (!disc.error) {
        disc.emulator = summary.names[disc.slug] || ''
        if (!disc.emulator) disc.error = `No emulator for ${disc.platform} yet. Install one, or RetroArch.`
      }
      discs.push(disc)
    }
    // An optical drive whose disc holds no SkyDisc or romset folder is a native game disc: the
    // emulator boots the drive itself in its own disc mode.
    if (drive.optical && drive.ready && found.length === 0) {
      native.push({ drive: drive.root.slice(0, 2), root: drive.root, label: drive.label })
    }
  }
  return { discs, emulators: summary.installed, native, discEmulators: emulation.discEmulators() }
}

// --- BIOS files ---------------------------------------------------------------------------------

let activeBios = null

function biosFolder() {
  try {
    return emulation.biosFolder()
  } catch {
    return ''
  }
}

function stateFile() {
  return path.join(app.getPath('userData'), 'disc-bios-state.json')
}

/** A relative path that stays under the BIOS folder: no drive, no root, no '..'. */
function safeRelative(value) {
  if (typeof value !== 'string' || !value || value.includes('\0') || value.includes(':')) return false
  if (value.startsWith('/') || value.startsWith('\\')) return false
  return value.split('/').every((part) => part !== '' && part !== '.' && part !== '..' && part !== '\\')
}

function readState() {
  try {
    const data = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    if (!data || typeof data !== 'object' || !Array.isArray(data.files)) return null
    return {
      files: data.files.filter(safeRelative),
      dirs: Array.isArray(data.dirs) ? data.dirs.filter(safeRelative) : [],
      target: typeof data.target === 'string' ? data.target : '',
    }
  } catch {
    return null
  }
}

function saveState(state) {
  const file = stateFile()
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(state)}\n`)
    fs.renameSync(`${file}.tmp`, file)
    return true
  } catch {
    try {
      fs.unlinkSync(`${file}.tmp`)
    } catch {
      // nothing to clean
    }
    return false
  }
}

/** Removes only the files and empty folders the state names, under target. */
function removeEntries(state, target) {
  if (!state || !target) return 0
  let removed = 0
  for (const relative of state.files) {
    const file = path.join(target, ...relative.split('/'))
    try {
      if (format.isFile(file) && !format.isLink(file)) {
        fs.unlinkSync(file)
        removed += 1
      }
    } catch {
      // a file already gone is not a problem
    }
  }
  const dirs = [...new Set(state.dirs)].sort((a, b) => b.split('/').length - a.split('/').length)
  for (const relative of dirs) {
    try {
      fs.rmdirSync(path.join(target, ...relative.split('/')))
    } catch {
      // a folder that is not empty stays
    }
  }
  return removed
}

/** Removes the files copied for one launch and the state file. */
function cleanupBios(state) {
  if (!state) return 0
  const removed = removeEntries(state, state.target || biosFolder())
  try {
    fs.unlinkSync(stateFile())
  } catch {
    // the state file is already gone
  }
  return removed
}

/** Removes files an earlier launch left behind when it did not reach its cleanup. */
function cleanupSaved() {
  const target = biosFolder()
  try {
    if (!fs.existsSync(stateFile())) return 0
    const state = readState()
    const removed = state && target ? removeEntries(state, target) : 0
    try {
      fs.unlinkSync(stateFile())
    } catch {
      // the state file is already gone
    }
    return removed
  } catch {
    return 0
  }
}

/**
 * Copies the missing BIOS files for one platform from <drive root>/bios into the launcher's BIOS
 * folder. Never replaces a file that exists, and ignores files the platform does not ask for.
 * Returns the state to remove after the game, or null when nothing was copied.
 */
function copyBios(slug, driveRoot) {
  const target = biosFolder()
  const expected = Array.isArray(BIOS_TABLE[slug]) ? BIOS_TABLE[slug] : []
  if (!target || expected.length === 0) return null

  const sourceRoot = path.join(driveRoot, 'bios')
  if (format.isLink(sourceRoot) || !format.isDirectory(sourceRoot)) return null
  const sourceReal = format.real(sourceRoot)

  try {
    fs.mkdirSync(target, { recursive: true })
  } catch {
    return null
  }

  const files = []
  const dirs = []
  for (const relative of expected) {
    const parts = relative.split('/')
    const source = path.join(sourceRoot, ...parts)
    let real
    try {
      real = format.real(source)
    } catch {
      continue
    }
    if (!format.inside(sourceReal, real)) continue
    if (!format.isFile(real)) continue

    const dest = path.join(target, ...parts)
    if (fs.existsSync(dest)) continue

    let usable = true
    let current = target
    for (const part of parts.slice(0, -1)) {
      current = path.join(current, part)
      if (format.isLink(current)) {
        usable = false
        break
      }
      if (format.isDirectory(current)) continue
      if (fs.existsSync(current)) {
        usable = false
        break
      }
      try {
        fs.mkdirSync(current)
        dirs.push(path.relative(target, current).split(path.sep).join('/'))
      } catch {
        usable = false
        break
      }
    }
    if (!usable) continue

    try {
      fs.copyFileSync(real, dest, fs.constants.COPYFILE_EXCL)
      files.push(relative)
    } catch {
      try {
        fs.unlinkSync(dest)
      } catch {
        // nothing was written
      }
    }
  }

  if (files.length === 0) {
    for (const relative of [...new Set(dirs)].sort((a, b) => b.split('/').length - a.split('/').length)) {
      try {
        fs.rmdirSync(path.join(target, ...relative.split('/')))
      } catch {
        // the folder is not empty, so it stays
      }
    }
    return null
  }

  const state = { files, dirs, target }
  if (!saveState(state)) {
    removeEntries(state, target)
    return null
  }
  return state
}

// --- Starting a disc ----------------------------------------------------------------------------

/** A path without its trailing separators, so a drive root "H:\\" matches "H:\\folder". */
function trimRoot(value) {
  return path.resolve(value).replace(/[\\/]+$/, '')
}

/** Reads one entry from the drives currently mounted: { folder } or { folder, file } for a set. */
function mountedEntry(payload) {
  const folder = path.resolve(String((payload && payload.folder) || ''))
  const mounted = drives().find((drive) => {
    const root = trimRoot(drive.root)
    const target = trimRoot(folder)
    return target === root || target.startsWith(`${root}${path.sep}`)
  })
  if (!mounted) throw new Error('That disc is not in the drive any more.')

  const disc = format.resolveEntry(
    { folder, file: payload && payload.file, plain: Boolean(payload && payload.plain) },
    { mount: mounted.root, driveLabel: mounted.label },
  )
  return { disc, mounted }
}

/** Starts the ROM of one disc entry: { folder } or { folder, file } for a SkySet game. */
async function start(payload) {
  try {
    const { disc, mounted } = mountedEntry(payload)

    cleanupSaved()
    activeBios = null
    const bios = copyBios(disc.slug, mounted.root)
    try {
      // The launch gets the same emulators the card showed; the emulation module hides the launcher
      // while the game runs, the same as a game started from the Emulation shelf.
      const result = await emulation.launchFile(disc.slug, disc.romPath)
      activeBios = bios
      return { ok: true, emulator: result.emulator, bios: bios ? bios.files.length : 0 }
    } catch (error) {
      cleanupBios(bios)
      throw error
    }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

/** Installs scanned games into the launcher's games folder, under each platform's folder. */
async function install(payload) {
  try {
    const { romsRoot } = gamingPaths.read()
    return await installer.install(payload, {
      romsRoot,
      resolve: (item) => mountedEntry(item).disc,
    })
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

/**
 * Starts a native game disc in an optical drive with the chosen emulator, in its own disc mode.
 * The drive is one of the native discs the scan found; the emulator boots the drive itself.
 */
async function startNative(payload) {
  try {
    const drive = String((payload && payload.drive) || '').trim().toUpperCase()
    const emulatorId = String((payload && payload.emulator) || '')
    const mounted = drives().find(
      (entry) => entry.optical && entry.ready && entry.root.slice(0, 2).toUpperCase() === drive,
    )
    if (!mounted) throw new Error(`There is no game disc in ${drive || 'the drive'} any more.`)
    cleanupSaved()
    activeBios = null
    const result = await emulation.launchDisc(emulatorId, drive)
    return { ok: true, emulator: result.emulator, drive }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

/** Called by the launcher when the emulator closes: removes the BIOS files this launch copied. */
function sessionEnded() {
  const state = activeBios
  activeBios = null
  return cleanupBios(state)
}

/**
 * A drive coming or going is the only thing that rescans on its own. The scan itself is on the
 * button, on the sheet's focus, and after a start. `onChanged` is called from the timer.
 */
function watch(onChanged) {
  lastSignature = watchSignature()
  const timer = setInterval(() => {
    const now = watchSignature()
    if (now === lastSignature) return
    lastSignature = now
    if (typeof onChanged === 'function') onChanged()
  }, WATCH_MS)
  timer.unref?.()
  return () => clearInterval(timer)
}

module.exports = { scan, start, install, startNative, watch, sessionEnded, biosFolder }
