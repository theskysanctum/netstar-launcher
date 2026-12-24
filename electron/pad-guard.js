'use strict'

// A PC game NetStar Shell starts can be guarded for as long as it runs: while one of its windows is open
// the bridge's virtual pad stays unplugged and the pointer mapping stands aside, the way both do for
// the emulators.
//
// The game is held by the program it runs, not by whatever opens next. A tile's target is resolved
// to the program behind it — a shortcut's own target for a .lnk — and only windows running an
// executable of that name are held, so a message box, a store, or anything else that opens in the
// same few seconds is left alone. The name rather than the whole path is what counts, because a
// Windows app can be started by a stub that hands off to its packaged copy.
//
// Which games asked is written down as they ask, because the window handles are not: a NetStar Shell
// restarted (or killed and started again) beside a guarded game would otherwise have forgotten the
// guard and plug its pad in next to the controller that game reads itself. The names are dropped
// again as soon as the game's last window closes, and at once if its "Hold NetStar Shell's pad back" is
// switched off in the Edit dialog, so the file holds only games that are running and still asking.

const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { app } = require('electron')
const { readJsonSync, writeJsonSync } = require('./store-file')

const run = promisify(execFile)

// How long a game that asked for the guard has to put a window up. It is a launch that never got
// that far — or a launcher killed before the game opened — not a guard to keep forever.
const ARM_MS = 30000

const holds = new Map() // hwnd -> the game's executable name, one entry per window the game has open
// executable name -> { label, seen, askedAt, restored }: the games that asked, kept on disk. `seen`
// is whether this run has looked at the window list and found the game in it, so a window that has
// closed can be told apart from one that has not opened yet.
const asked = new Map()
let lastAsked = ''
let loaded = false

function filePath() {
  return path.join(app.getPath('userData'), 'pad-guard.json')
}

function load() {
  if (loaded) return
  loaded = true
  let data = null
  data = readJsonSync(filePath(), null)
  if (!data) return // no store yet, or one that cannot be read: nothing is held until a game asks again
  const games = data && typeof data.games === 'object' && data.games ? data.games : {}
  for (const [image, label] of Object.entries(games)) {
    const name = String(image || '').toLowerCase()
    if (!name) continue
    // The clock starts again with this run: a game still open is matched on the first look at the
    // windows, and one that has closed since is dropped when it is not.
    asked.set(name, { label: String(label || ''), seen: false, askedAt: Date.now(), restored: true })
  }
}

function save() {
  const games = {}
  for (const [image, entry] of asked) games[image] = entry.label
  try {
    writeJsonSync(filePath(), { games })
  } catch {
    // A guard that cannot be written down still holds for this run; it is remembered next time only
    // when the write works.
  }
}

// The executable name a target resolves to, or '' when there is none to hold: anything but an .exe
// or a shortcut to one is left unguarded rather than guessed at.
async function programName(target) {
  const file = String(target || '')
  if (/\.exe$/i.test(file)) return path.win32.basename(file)
  if (!/\.lnk$/i.test(file)) return ''

  try {
    const { stdout } = await run(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(New-Object -ComObject WScript.Shell).CreateShortcut('${file.replace(/'/g, "''")}').TargetPath`,
      ],
      { windowsHide: true, timeout: 5000 },
    )
    const resolved = String(stdout || '').trim()
    return /\.exe$/i.test(resolved) ? path.win32.basename(resolved) : ''
  } catch {
    return ''
  }
}

function imageOf(item) {
  return path.win32.basename(String((item && item.exe) || '')).toLowerCase()
}

/**
 * A game that no longer asks for the guard stops being one: its entry leaves the store and any of its
 * windows already held are let go there and then, so the pad can come back while it keeps running.
 */
async function forget(target) {
  const name = await programName(target)
  if (!name) return false
  load()
  const image = name.toLowerCase()
  let changed = asked.delete(image)
  for (const [hwnd, held] of [...holds]) {
    if (held !== image) continue
    holds.delete(hwnd)
    changed = true
  }
  if (changed) save()
  return changed
}

/**
 * Starts watching for a game's windows. Called before the game is started, so its very first window
 * is already inside the watch; a target with no executable behind it leaves the guard off, which is
 * the same as the game never asking for it. The ask is written down before the game runs, so the
 * guard outlives this launcher rather than only its window handles.
 */
async function arm(label, target) {
  lastAsked = '' // a launch that resolves to nothing must not cancel whatever was asked before it
  const name = await programName(target)
  if (!name) {
    // Nothing to hold by name: the game is left unguarded, as if it had never asked.
    return
  }
  load()
  const image = name.toLowerCase()
  asked.set(image, { label: String(label || ''), seen: false, askedAt: Date.now() })
  lastAsked = image
  save()
}

/** The launch failed, so there is no game to watch for. */
function cancel() {
  if (!lastAsked) return
  asked.delete(lastAsked)
  lastAsked = ''
  save()
}

/** One look at the window list, from the pad watch: forget closed windows and hold the game's. */
function observe(items) {
  load()
  const list = Array.isArray(items) ? items : []
  const open = new Set(list.map((item) => String(item.hwnd)))
  for (const hwnd of [...holds.keys()]) if (!open.has(hwnd)) holds.delete(hwnd)

  let changed = false
  const now = Date.now()
  for (const [image, entry] of [...asked]) {
    const windows = list.filter((item) => imageOf(item) === image)
    if (windows.length > 0) {
      for (const item of windows) holds.set(String(item.hwnd), image)
      if (!entry.seen) {
        entry.seen = true
        changed = true
        if (entry.restored) {
          console.log(`Pad guard: ${entry.label || image} was already running, so the virtual pad stays away`)
        }
      }
      continue
    }
    // Its windows are gone, or never came: the guard goes with them. `seen` covers a game that has
    // closed since NetStar Shell started; the delay covers a launch that failed while the launcher was
    // killed before the game came up.
    if (entry.seen || now - entry.askedAt > ARM_MS) {
      asked.delete(image)
      changed = true
    }
  }
  if (changed) save()
}

/** Whether this window belongs to a guarded game. */
function matches(item) {
  const hwnd = String((item && item.hwnd) || '')
  if (!hwnd) return false
  if (holds.has(hwnd)) return true
  // Asked for but not yet adopted by an observe pass: still the game's window.
  load()
  const image = imageOf(item)
  return image !== '' && asked.has(image)
}

module.exports = { arm, cancel, forget, observe, matches, filePath }
