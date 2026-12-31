'use strict'

// Talks to scripts/windows.ps1, a long-lived PowerShell process that
// enumerates real top-level windows and focuses them on request.
// One request line in, one JSON line out.

const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { app } = require('electron')

const fullscreen = require('./fullscreen')

const PENDING_LIMIT = 8

// Windows' own input window and Settings are normal top-level windows, so without this
// they turn up as windows a program owns. They belong to the OS, not to the user's work.
const HIDDEN_PROCESSES = new Set(['TextInputHost', 'SystemSettings'])
const HIDDEN_TITLES = new Set(['Windows Input Experience'])

// UWP windows are hosted by ApplicationFrameHost, and Settings leaves a frame titled
// "Settings" behind after it closes, which is the one that kept reappearing.
const HIDDEN_HOSTED_TITLES = new Set(['Settings'])

function isShellWindow(item) {
  if (HIDDEN_PROCESSES.has(item.process) || HIDDEN_TITLES.has(item.title)) return true
  return item.process === 'ApplicationFrameHost' && HIDDEN_HOSTED_TITLES.has(item.title)
}

// Windows with no area are background hosts, not apps: ShellExperienceHost keeps a 0x0
// UWP window for Windows' own flyouts. Only a size that is actually reported as zero
// counts: a payload without sizes must not make every window look empty.
function hasNoArea(item) {
  if (!Number.isFinite(item.width) || !Number.isFinite(item.height)) return false
  return item.width <= 0 || item.height <= 0
}

// Chromium browsers mark a web app window with an AppUserModelID of "<browser>.<app id>";
// the browser's own windows carry just "<browser>".
const CHROMIUM_PROCESSES = new Set(['brave', 'chrome', 'chromium', 'msedge', 'opera', 'vivaldi', 'thorium'])

function isWebApp(item) {
  const process = String(item.process || '').toLowerCase()
  if (!CHROMIUM_PROCESSES.has(process)) return false
  const aumid = String(item.aumid || '').toLowerCase()
  // The browser's own window can carry "<exe name>" ("brave.exe"); a web app never does.
  return aumid.startsWith(`${process}.`) && aumid !== `${process}.exe`
}

let child = null
let buffer = ''
let seq = 0
let stopped = false
let unavailable = false
const pending = new Map()

function failPending(error) {
  const entries = [...pending.values()]
  pending.clear()
  for (const entry of entries) {
    clearTimeout(entry.timer)
    entry.reject(error)
  }
}

// Responses are matched by request id, so a late reply can never resolve a newer request.
function handleLine(line) {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  const id = String(message.id)
  const entry = pending.get(id)
  if (!entry) return
  pending.delete(id)
  clearTimeout(entry.timer)
  entry.resolve(message)
}

function onStdout(chunk) {
  buffer += chunk
  let index
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim()
    buffer = buffer.slice(index + 1)
    if (line) handleLine(line)
  }
}

function startChild() {
  if (child || stopped || unavailable) return
  const script = path.join(app.getAppPath(), 'scripts', 'windows.ps1')
  // An install that left the helper scripts out can never run this one. Saying so once beats a
  // PowerShell every second and a half that only exits with "the argument does not exist".
  if (!fs.existsSync(script)) {
    unavailable = true
    console.warn(`Windows list: ${script} is missing, so NetStar Launcher cannot list or focus windows`)
    failPending(new Error('window helper missing'))
    return
  }
  const proc = spawn(
    'powershell.exe',
    // The helper's last argument is this app's pid: it puts the pointer back if the app vanishes.
    ['-NoProfile', '-NonInteractive', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-File', script, String(process.pid)],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  child = proc
  proc.stdout.setEncoding('utf8')
  proc.stderr.setEncoding('utf8')
  proc.stdout.on('data', onStdout)
  proc.stderr.on('data', () => {})
  // A helper that has gone leaves the pipe closed, and the next write raises EPIPE as an event on
  // the stream, not as a throw. An 'error' event with no handler is a main-process exception, which
  // Windows shows as a JavaScript error dialog over the launcher. Here it means this helper is
  // gone, so it is ended and the exit path below starts another one.
  proc.stdin.on('error', () => {
    failPending(new Error('window helper pipe closed'))
    try {
      proc.kill()
    } catch {
      // already gone
    }
  })
  proc.on('error', () => {
    unavailable = true
    child = null
    failPending(new Error('window helper unavailable'))
  })
  proc.on('exit', () => {
    if (child === proc) child = null
    failPending(new Error('window helper exited'))
    if (!stopped && !unavailable) setTimeout(startChild, 1500)
  })
}

function request(command, timeoutMs = 4000) {
  startChild()
  if (!child) return Promise.reject(new Error('window helper unavailable'))
  if (pending.size >= PENDING_LIMIT) return Promise.reject(new Error('window helper busy'))
  seq += 1
  const id = String(seq)
  return new Promise((resolve, reject) => {
    const entry = {
      resolve,
      reject,
      timer: setTimeout(() => {
        pending.delete(id)
        reject(new Error('window helper timeout'))
      }, timeoutMs),
    }
    pending.set(id, entry)
    try {
      child.stdin.write(`${command} ${id}\n`)
    } catch (error) {
      clearTimeout(entry.timer)
      pending.delete(id)
      reject(error)
    }
  })
}

/**
 * Every window the user could switch to, with the executable behind it so a taskbar button can
 * show its icon, and the pid of the window that currently has focus.
 */
async function windows() {
  const response = await request('poll', 8000)
  const list = Array.isArray(response.items) ? response.items : []
  return {
    items: list
      .filter((item) => item && typeof item.pid === 'number' && !isShellWindow(item) && !hasNoArea(item))
      .map((item) => ({
        hwnd: String(item.hwnd),
        pid: item.pid,
        title: String(item.title || ''),
        process: String(item.process || ''),
        exe: String(item.exe || ''),
        aumid: String(item.aumid || ''),
        width: Number(item.width) || 0,
        height: Number(item.height) || 0,
        owned: Boolean(item.owned),
        minimized: Boolean(item.minimized),
        maximized: Boolean(item.maximized),
      })),
    focused: Number(response.focused) || 0,
    focusedWindow: String(response.focusedWindow || 0),
  }
}

async function ack(command) {
  try {
    const response = await request(command, 5000)
    return { ok: Boolean(response.ok) }
  } catch {
    return { ok: false }
  }
}

// Only one window holds the screen. Before a window comes up, the window that was maximized goes
// away; every other window is left exactly as it is, floating windows included.
async function foldOthers(keep) {
  let list
  try {
    list = await windows()
  } catch {
    return
  }
  for (const item of list.items) {
    if (item.hwnd === keep || item.pid === process.pid) continue
    if (!item.maximized || item.minimized) continue
    await ack(`minimize:${item.hwnd}`)
  }
}

// NetStar Launcher's bar: a click brings a window up full screen, a second click puts it away, a right click
// closes it. A window is never restored to a floating size, on the way up or down.
async function maximize(hwnd) {
  const handle = String(hwnd || '')
  if (!handle) return { ok: false }
  // A borderless fullscreen window already has the screen. Maximising it would resize it — which is
  // how a game drops to the desktop, or closes — so it is only raised.
  if (fullscreen.fillsDisplay(handle)) return ack(`focus:${handle}`)
  await foldOthers(handle)
  return ack(`maximize:${handle}`)
}

// Bringing a window forward is the same promise as a click: it comes back full screen, never floating.
// One that is already up full screen is only raised, so the keyboard hand-back to the window behind
// the bar cannot fight the click that is putting another window up at that same moment.
async function focus(hwnd) {
  const handle = String(hwnd || '')
  if (!handle) return { ok: false }
  const info = await state(handle)
  if (info.maximized && !info.minimized) return ack(`focus:${handle}`)
  return maximize(handle)
}

// A window a click has just put away stays away. The watch reads a poll that can be a moment old, and
// one taken just before a minimize still describes the window as up — putting it straight back up is
// what "minimise and it re-maximises" looks like. Two watch ticks is long enough for the poll to catch
// up, and short enough that restoring the window by hand still brings it back.
const heldBack = new Map() // hwnd -> the time it may be put back up again
const HOLD_MS = 2000

async function minimize(hwnd) {
  const handle = String(hwnd || '')
  if (!handle) return { ok: false }
  const result = await ack(`minimize:${handle}`)
  if (result.ok) heldBack.set(handle, Date.now() + HOLD_MS)
  return result
}

// A window that is up but not full screen goes straight back up: restored by hand, dragged down, or
// opened small, it ends the same way as everything else NetStar Launcher puts on the screen. A window that
// is put away is left where it is — minimised is a place the user chose — and one that refuses to
// maximise is not asked again, so a fixed-size window cannot turn the watch into a busy loop.
const WATCH_MS = 700

let watchTimer = null
const refused = new Set() // hwnds that would not maximise

async function watchOnce() {
  let list
  try {
    list = await windows()
  } catch {
    return
  }
  const live = new Set(list.items.map((item) => item.hwnd))
  const now = Date.now()
  for (const [hwnd, until] of heldBack) if (until <= now) heldBack.delete(hwnd)
  for (const item of list.items) {
    // NetStar Launcher's own bar, launcher and notifications are not apps on the screen; a put-away window
    // is where the user left it.
    if (item.pid === process.pid || item.minimized || item.maximized) continue
    if ((heldBack.get(item.hwnd) || 0) > now) continue
    // A window with an owner is a dialog or a save prompt hanging off another window, answered where
    // it appears: putting it on screen full size is not the watch's business.
    if (item.owned) continue
    if (refused.has(item.hwnd)) continue
    // Borderless fullscreen windows — most games, video players, emulators — are neither minimised
    // nor maximised, so without this the watch keeps maximising them and taking their focus away.
    if (fullscreen.fillsDisplay(item.hwnd)) continue
    // The poll was taken when this pass began, and a window can be minimised while it runs: the
    // state is asked for again right before the window is touched, so a click that lands in between
    // is not undone.
    const info = await state(item.hwnd)
    if (info.minimized) continue
    await maximize(item.hwnd)
    const after = await state(item.hwnd)
    if (!after.maximized) refused.add(item.hwnd)
  }
  for (const hwnd of [...refused]) if (!live.has(hwnd)) refused.delete(hwnd)
}

/** Starts the watch that puts a window restored by hand back up full screen. */
function startWatch() {
  if (watchTimer) return
  watchTimer = setInterval(() => {
    watchOnce().catch(() => {})
  }, WATCH_MS)
}

function stopWatch() {
  if (!watchTimer) return
  clearInterval(watchTimer)
  watchTimer = null
  // A hold is only about the watch's next pass: nothing is left over for a watch started later.
  refused.clear()
  heldBack.clear()
}

// Back and Forward in one named window, for the bar's arrows: the helper brings that window to the
// front and sends Alt+Left / Alt+Right into it. It answers false when the window would not take the
// foreground, because a keystroke sent to a window in the background never arrives.
async function navigate(hwnd, direction) {
  const handle = String(hwnd || '')
  if (!handle) return { ok: false }
  return ack(`nav:${handle}:${direction === 'forward' ? 'forward' : 'back'}`)
}

async function close(hwnd) {
  const handle = String(hwnd || '')
  return handle ? ack(`close:${handle}`) : { ok: false }
}

/**
 * One function key (F2 saves a RetroArch state, F4 loads one) sent to a window, and only while that
 * window is in front — a keystroke aimed at the wrong window would type into it instead.
 */
async function pressKey(hwnd, key) {
  const handle = Number(hwnd)
  const vk = Number(key)
  if (!Number.isInteger(handle) || handle <= 0 || !Number.isInteger(vk) || vk <= 0) return { ok: false }
  return ack(`key:${vk}:${handle}`)
}

/**
 * The last resort for a game that answers Alt+F4 with a question of its own: the process is ended,
 * and only ever the pid of the window that was in front. The helper refuses its own pid and the
 * launcher's, so a bad number cannot take NetStar Launcher down.
 */
async function endProcess(pid) {
  const target = Number(pid)
  if (!Number.isInteger(target) || target <= 0) return { ok: false }
  return ack(`end:${target}`, 6000)
}

/**
 * One of the keyboard's media or volume keys (playpause, next, prev, mute, volup, voldown). Whatever
 * is playing answers it, so no player has to be named.
 */
async function mediaKey(name) {
  const key = String(name || '')
  return key ? ack(`media:${key}`) : { ok: false }
}

/**
 * The menu's way out of a game: Alt+F4 to the window in front, or a polite WM_CLOSE when it has
 * already lost the foreground. The helper decides, because it is the one looking at the screen.
 */
async function exitGame(hwnd) {
  const handle = String(hwnd || '')
  return handle ? ack(`exit:${handle}`) : { ok: false }
}

// The icon the window itself shows, as a PNG data URL ('' when it has none). Better than the .exe's
// icon for programs that carry their artwork only on the window.
async function icon(hwnd) {
  const handle = String(hwnd || '')
  if (!handle) return ''
  try {
    const response = await request(`icon:${handle}`, 6000)
    if (!response || !response.ok || typeof response.png !== 'string' || !response.png) return ''
    return `data:image/png;base64,${response.png}`
  } catch {
    return ''
  }
}

// Whether a window is currently put away or filling the screen.
async function state(hwnd) {
  const handle = String(hwnd || '')
  const idle = { ok: false, minimized: false, maximized: false, fullscreen: false }
  if (!handle) return idle
  try {
    const response = await request(`state:${handle}`, 5000)
    return {
      ok: Boolean(response.ok),
      minimized: Boolean(response.minimized),
      maximized: Boolean(response.maximized),
      // A borderless fullscreen window is up on the screen without being maximised, which the bar
      // needs to know: a click on its button should put it away, not resize it.
      fullscreen: fullscreen.fillsDisplay(handle),
    }
  } catch {
    return idle
  }
}

// Replaces the arrow, text and hand cursors with the given files, in that order; null puts all three
// back. The helper owns the swap, so it also undoes it when it exits.
async function systemCursor(files) {
  const paths = files ? [files[0], files[1], files[2]].map((file) => String(file || '')) : ['', '', '']
  return ack(`cursor:"${paths.join('|')}"`)
}

function stop() {
  stopped = true
  stopWatch()
  failPending(new Error('window helper stopped'))
  if (!child) return
  try {
    child.stdin.write('quit\n')
  } catch {
    // already gone
  }
  try {
    child.kill()
  } catch {
    // already gone
  }
  child = null
}

module.exports = {
  windows,
  isWebApp,
  focus,
  maximize,
  minimize,
  startWatch,
  stopWatch,
  close,
  exitGame,
  endProcess,
  pressKey,
  mediaKey,
  navigate,
  state,
  icon,
  systemCursor,
  stop,
}
