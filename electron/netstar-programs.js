'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')

// NetStar Launcher's own programs, shipped as permanent tiles on the Apps tab.
//
// Each is a separate repository and a separate Electron app. The launcher does not load their
// code, read their settings or talk to them at runtime: it starts one the way it starts any other
// program, with the one difference that the "executable" is an app folder and the runtime is the
// launcher's own Electron, so a program needs no install step of its own.
//
// A tile exists only while the program's folder does, so a checkout that is missing leaves no dead
// tile behind, and a packaged launcher with no siblings beside it shows none of these.

// The order here is the order of the rail, top to bottom. Store comes first because it is where
// the rest of the family is installed from, so the tile that fixes a missing program sits above the
// programs it can fix. The emulated library has no tile: it is the Emulation top level now, and a
// game is started from the launcher itself.
const PROGRAMS = [
  {
    id: 'netstar-store',
    name: 'NetStar Store',
    label: 'Store',
    folder: 'netstar-store',
    description: 'Installs emulators and tools from plain URLs, then wires them',
    glyph: 'storefront',
  },
  {
    id: 'netstar-downloads',
    name: 'NetStar Downloads',
    label: 'Downloads',
    folder: 'netstar-downloads',
    description: 'Watches the clipboard and downloads every copied link with aria2',
    // The Store installs this one, so the rail keeps its tile when the checkout is missing.
    installable: true,
    glyph: 'download',
    // Instead of the hue hashed from its name, which lands on violet: Downloads' plate is orange.
    tint: 25,
  },
  {
    id: 'netstar-escapes',
    name: 'NetStar Escapes',
    label: 'Escapes',
    folder: 'netstar-escapes',
    description: 'Animated desktop wallpapers: web, image, video and application wallpapers, with an editor and a creator',
    installable: true,
    glyph: 'wallpaper',
  },
]

// The programs the rail started, by the pid of the process it spawned. A window's owner is that
// process, so this names a program exactly instead of guessing from what its window calls itself.
const spawned = new Map()

/** The launcher's own app directory. */
function appBase() {
  const { app } = require('electron')
  return app.getAppPath()
}

/** Where a program checked out beside the launcher lives: one folder above its app directory. */
function siblingBase() {
  return path.join(appBase(), '..')
}

/** The places a program may have been checked out: inside the launcher's folder, then beside it. */
function bases(base) {
  if (base !== undefined) return [base]
  return [appBase(), siblingBase()]
}

function directoryFor(program, base) {
  return path.join(base, program.folder)
}

/** The program's folder wherever it was checked out, or '' when it is not on this PC at all. */
function locate(program, base) {
  return bases(base)
    .map((root) => directoryFor(program, root))
    .find(isReady) || ''
}

/** Whether a program is walked with the pad, and so is not opened without a controller in hand. */
function needsController(id) {
  const program = PROGRAMS.find((candidate) => candidate.id === id)
  return Boolean(program && program.needsController)
}

/** A program is runnable when its own package.json is there; an empty folder is not enough. */
function isReady(directory) {
  try {
    return fs.statSync(path.join(directory, 'package.json')).isFile()
  } catch {
    return false
  }
}

/** The programs present on this machine, as the Apps tab's permanent entries. */
function available(base, { packaged = isPackaged() } = {}) {
  // A packaged launcher has no Electron runtime to lend a program, so these tiles could never
  // start anything: showing them would be a row of buttons that only relaunch NetStar Launcher.
  if (packaged) return []

  const present = []
  for (const program of PROGRAMS) {
    const directory = locate(program, base)
    // A program the Store installs keeps its tile when it is not on this PC: faded, and a click on
    // it opens the Store. The rail then says what the launcher can have instead of hiding it, which
    // is the only way to find out that Downloads or Escapes exist before installing one.
    if (!directory && program.installable !== true) continue
    present.push({
      id: program.id,
      name: program.name,
      label: program.label,
      description: program.description,
      // Each program has its own glyph, since there is no executable to take an icon from; Play
      // has a picture of its own on top of that.
      glyph: program.glyph,
      art: program.art || '',
      // Only a program that names a hue gets one; everything else is tinted from its name.
      tint: program.tint,
      target: directory,
      missing: directory === '',
      installable: program.installable === true,
      permanent: true,
      shipped: true,
    })
  }
  return present
}

function isShipped(id) {
  return PROGRAMS.some((program) => program.id === id)
}

function isPackaged() {
  const { app } = require('electron')
  return Boolean(app && app.isPackaged)
}

/**
 * The Electron runtime a program can be started with, or why there is none.
 *
 * A program is an app folder handed to Electron as its first argument. A packaged NetStar Launcher is the
 * opposite of that: its own executable is a self-contained app that ignores extra paths, so starting
 * a program with it would only relaunch the launcher. So the runtime has to be an unpackaged one,
 * and it has to actually be Electron rather than some renamed launcher binary.
 */
function runtime({ execPath = process.execPath, packaged = isPackaged() } = {}) {
  if (packaged) {
    return { ok: false, error: 'this launcher is packaged, so it has no Electron runtime to start a program with' }
  }

  const candidate = String(execPath || '')
  if (candidate.length === 0) return { ok: false, error: 'there is no Electron runtime to start it with' }

  const name = path.basename(candidate).toLowerCase().replace(/\.exe$/, '')
  if (name !== 'electron') {
    return { ok: false, error: `${path.basename(candidate)} is not an Electron runtime, so it would start itself instead of the program` }
  }

  return { ok: true, execPath: candidate }
}

/**
 * Which program a window belongs to, when it is one of ours.
 *
 * All of them run on the launcher's own Electron, so every window's executable is electron.exe and
 * no path in it names the program. The window title does: each program sets its window to its own
 * name, which is how the bar can wear the same glyph as the program's tile.
 */
function matchWindow({ title, exe } = {}) {
  const binary = path.basename(String(exe || '')).toLowerCase().replace(/\.exe$/, '')
  if (binary !== 'electron') return null

  const wanted = String(title || '').trim().toLowerCase()
  if (wanted.length === 0) return null

  const program = PROGRAMS.find((candidate) => {
    const full = candidate.name.toLowerCase()
    return wanted === full || wanted.startsWith(`${full} —`) || wanted.startsWith(`${full} -`)
  })
  if (program) return program

  // Not one of the programs listed here, so it may be an extension: RGSX and the like carry their
  // own manifest in their own folder. They run on this same Electron too, so the title is again the
  // only thing that names one.
  return require('./extensions').forWindow({ title, exe })
}

/** The program the rail started as this pid, or null when that process is not one of ours. */
function spawnedProgram(pid) {
  const id = spawned.get(Number(pid))
  if (id === undefined) return null
  return PROGRAMS.find((program) => program.id === id) || null
}

/**
 * The program behind a window: the one this launcher started it as, else the one whose name the
 * window carries. A pid is exact, so the title is only the fallback for programs started by hand.
 */
function forWindow({ pid = 0, title = '', exe = '' } = {}) {
  return spawnedProgram(pid) || matchWindow({ title, exe })
}

/** Starts a shipped program with this Electron runtime, detached from the launcher's life. */
function launch(id, options = {}) {
  const program = PROGRAMS.find((candidate) => candidate.id === id)
  if (program === undefined) return { ok: false, error: 'That is not a NetStar Launcher program.' }

  const directory = locate(program, options.base)
  if (!directory) {
    return { ok: false, error: `${program.name} is not installed beside the launcher.` }
  }

  const electron = runtime(options)
  if (!electron.ok) return { ok: false, error: `${program.name} cannot start: ${electron.error}.` }

  // Escapes also runs with no window of its own, so its tile is what asks for the panel: the switch
  // travels with that one program, and a start from anywhere else leaves the window shut.
  const args = program.id === 'netstar-escapes' ? [directory, '--open'] : [directory]
  const child = spawn(electron.execPath, args, { detached: true, stdio: 'ignore' })
  if (Number.isInteger(child.pid)) {
    spawned.set(child.pid, program.id)
    // Windows reuses pids, so the entry goes when the program does rather than naming a stranger's
    // window later on.
    child.on('exit', () => spawned.delete(child.pid))
    child.on('error', () => spawned.delete(child.pid))
  }
  child.unref()

  return { ok: true, pid: child.pid ?? 0 }
}

/**
 * Starts a shipped program with its window shut: the launcher does this for Escapes when it opens,
 * so the desktop wallpaper is already drawn before anyone opens the program's panel. The program is
 * handed its own background switch, so this never flashes a window on the screen.
 */
function launchBackground(id, options = {}) {
  const program = PROGRAMS.find((candidate) => candidate.id === id)
  if (program === undefined) return { ok: false, error: 'That is not a NetStar Launcher program.' }

  const directory = locate(program, options.base)
  if (!directory) {
    return { ok: false, error: `${program.name} is not installed beside the launcher.` }
  }

  const electron = runtime(options)
  if (!electron.ok) return { ok: false, error: `${program.name} cannot start: ${electron.error}.` }

  // Nothing here is a window this launcher owns, so it is not added to the window-to-program map:
  // the background start ends on its own once the wallpaper host is up.
  const child = spawn(electron.execPath, [directory, '--background'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  child.unref()
  return { ok: true, pid: child.pid ?? 0 }
}

module.exports = {
  PROGRAMS,
  available,
  isShipped,
  needsController,
  matchWindow,
  spawnedProgram,
  forWindow,
  launch,
  launchBackground,
  runtime,
  appBase,
  siblingBase,
  bases,
  directoryFor,
  locate,
  isReady,
}
