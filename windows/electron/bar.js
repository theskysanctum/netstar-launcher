'use strict'

const path = require('node:path')
const { BrowserWindow, app, screen } = require('electron')

const favicons = require('./favicons')
const apps = require('./apps')
const programs = require('./programs')
const netstarPrograms = require('./netstar-programs')
const fullscreen = require('./fullscreen')
const appbar = require('./taskbar')
const sfx = require('./sfx')
const toast = require('./toast')
const ui = require('./ui')
const screenChoice = require('./screen-choice')
const windowList = require('./windows')

// NetStar Shell's own taskbar: a strip along the bottom edge that lists the windows that are open and
// brings one forward when clicked. Windows' own bar is auto-hidden while NetStar Shell runs (see
// taskbar.js). While the bar floats, it claims no work area, so maximised windows run underneath and
// nothing resizes when it hides or comes back. While it is reserved, it holds its strip out of the
// work area, so a maximised window stops above it.
// The bar is two lines of window buttons with a rule on a line of its own above them.
const BASE_HEIGHT = 100
const MIN_HEIGHT = 124
// Start 7 is a small panel over the bar, not the grid: for it the bar draws at this fraction of
// its height, and its page is scaled by the same number, so the panel keeps a shorter strip
// reserved underneath and the programs on the bar still draw at their own places and click as they
// always do.
const COMPACT = 0.66
const POLL_MS = 1500
// The buttons' names, icons and the Apps list behind them are rebuilt on a real change, or after
// this long so a window icon that had none at first still reaches the bar.
const FULL_REBUILD_MS = 15000
// Auto-hide: the bar slides away once the pointer has been off it for two seconds, and comes back as
// soon as it touches the bottom edge. The reveal has no rest period of its own, so how quickly the
// bar answers is bounded only by the cursor tick below.
const CURSOR_MS = 250
const HIDE_AFTER_MS = 2000
const REVEAL_REST_MS = 2
const SLIDE_MS = 160
const EDGE_PX = 3

let barWin = null
let timer = null
let recreateTimer = null
let listeners = false
// A reveal sets the foot of its slide itself and then shows the window, so the frame is already the
// one it wants; show() must not put the bar back to the bottom before the slide starts.
let revealing = false
let busy = false
let lastPayload = ''
let lastSignature = ''
let fullAt = 0
let hiddenForFullscreen = false
// Something of NetStar Shell's own is open over the bar's strip; while it is, resting on the bottom edge
// must not bring the bar back up over it.
let panelHold = false
// Whether Start 7 has the bar drawn at its smaller height; the panel reserves that strip below.
let compact = false
// Whether Start 7 reserves the bar's strip: it stays up in place rather than sliding away with the
// pointer, so the screen under the panel has a taskbar at all times.
let reserved = false
// An emulator started from the Emulation level owns the screen while it runs. The bar steps aside
// for it the way it does for any fullscreen app, but without the second poll that keeps an alt-tab
// from making it blink, and with no way back from the bottom edge: the game's own menu is the way out
// of it, and nothing of NetStar Shell's belongs over the game.
let playHold = false
// The launcher's grid is open over the whole display; the bar belongs on top of it and stays up.
let launcherOpenNow = false
let autoHidden = false
let awaySince = 0
let restingSince = 0
// The tick before this one, so a clock that jumped (the PC was asleep) is not read as a long absence.
let lastTick = 0
let cursorTimer = null
let slideTimer = null
let slideToken = 0
let statusPaused = false
let statusActive = ''
let lastFocusedWindow = '0' // handle of the foreground window at the last poll
let focusReturn = '0' // handle of the user's window, the one a click on the bar hands the keyboard back to
const icons = new Map() // executable path -> data URL, so each icon is read once
const windowIcons = new Map() // window handle -> data URL of the icon that window shows
const groups = new Map() // group key -> its windows, from the last poll
const lastUsed = new Map() // group key -> the window its button dealt with last
// How many clicks are deciding a window's state right now, so the bar's focus hand-back can stand
// down while one is: it hands the keyboard to the window that had it, and that is the very window a
// minimize is putting away.
let pressBusy = 0

// The bar grows with the display rather than staying a desktop-sized 46px strip: its clock and
// window labels must remain readable from across a room. 52px is the floor even at 720p.
function height() {
  const base = Math.max(MIN_HEIGHT, Math.round(BASE_HEIGHT * ui.metrics().scale))
  return compact ? Math.round(base * COMPACT) : base
}

// Start 7 keeps the bar up as a shorter strip: the page is scaled to the same fraction, so the
// buttons stay where they were, and the panel above reserves the smaller band rather than the full
// status bar's.
function setCompact(on) {
  const next = Boolean(on)
  if (next === compact) return
  compact = next
  // The strip is shorter or taller with the style, so a reserved bar hands the work area its new
  // height.
  if (reserved) appbar.setStrip(height())
  if (!barWin || barWin.isDestroyed()) return
  place()
  barWin.webContents.send('bar:compact', compact ? COMPACT : 1)
}

// Start 7 reserves the bar's strip: it comes up in its place and stays there, whatever the pointer
// does. The style that no longer reserves it lets the bar slide away again as it always did.
function setReserved(on) {
  const next = Boolean(on)
  if (next === reserved) return
  reserved = next
  awaySince = 0
  restingSince = 0
  // A reserved bar keeps its strip out of the work area, so a maximised window stops above it. A
  // floating bar gives the display back to whatever was maximised under it.
  appbar.setStrip(reserved ? height() : 0)
  if (!reserved) return
  autoHidden = false
  clearInterval(slideTimer)
  slideTimer = null
  if (!barWin || barWin.isDestroyed() || hiddenForFullscreen) return
  place()
  show()
  refresh()
}

function barBounds() {
  const area = screenChoice.bounds()
  const strip = height()
  return { x: area.x, y: area.y + area.height - strip, width: area.width, height: strip }
}

// The window's handle as a number, for comparing it against the foreground window.
function handle() {
  const buffer = barWin.getNativeWindowHandle()
  return buffer.length >= 8 ? buffer.readBigUInt64LE(0) : BigInt(buffer.readUInt32LE(0))
}

function place() {
  if (!barWin || barWin.isDestroyed()) return
  // A slide owns the vertical position while it runs. Moving the window under it would fight the
  // timer, and the settle on the next refresh puts the bar right once it has finished.
  if (slideTimer) return
  barWin.setBounds(barBounds())
}

function layout() {
  if (!barWin || barWin.isDestroyed()) return
  // A display change drops a slide in flight: its target was worked out for the display that has
  // just gone, and landing on the old strip is the bounce this avoids.
  clearInterval(slideTimer)
  slideTimer = null
  place()
  // The bar's height follows the display's scale, so its reserved strip is set again on a change.
  if (reserved) appbar.setStrip(height())
}

// The strip is worked out from the display every time, so a placement made before a resolution,
// scale or taskbar change leaves the bar short of the bottom edge - 48 px high on a screen that had
// been switched under it, and nothing moved it back. A resting bar is put on the strip the display
// gives it now; one that is sliding, hidden, or out of the way for a fullscreen app is left alone,
// because each of those is a frame this must not touch.
const SETTLE_PX = 1
function settle() {
  if (!barWin || barWin.isDestroyed() || !barWin.isVisible()) return
  if (autoHidden || hiddenForFullscreen || slideTimer) return
  const want = barBounds()
  const have = barWin.getBounds()
  const off =
    Math.abs(have.x - want.x) > SETTLE_PX ||
    Math.abs(have.y - want.y) > SETTLE_PX ||
    Math.abs(have.width - want.width) > SETTLE_PX ||
    Math.abs(have.height - want.height) > SETTLE_PX
  if (off) barWin.setBounds(want)
}

// A fresh bar window starts from nothing: no comparison with the window that went away, and no
// icons remembered for windows that may be gone too.
function reset() {
  lastPayload = ''
  lastSignature = ''
  icons.clear()
  windowIcons.clear()
  groups.clear()
  lastUsed.clear()
}

// Shown without focus so whatever the user was typing in keeps it, and re-asserted as topmost in
// case Windows dropped that while a fullscreen app came and went.
function show() {
  if (!barWin || barWin.isDestroyed() || playHold) return
  // The frame is put right before the window comes up. A hidden bar keeps the frame it went away
  // in, and a window shown there paints that frame for a moment before it can be moved - the
  // bounce back to the bottom edge. A reveal has already set the frame it wants (the foot of its
  // slide) and a slide in flight owns the position, so both are left alone.
  if (!slideTimer && !revealing) place()
  barWin.setAlwaysOnTop(true, 'screen-saver')
  if (typeof barWin.showInactive === 'function') barWin.showInactive()
  else barWin.show()
  keepOnTop()
}

// The bar belongs over everything, including apps that mark themselves topmost, and Windows can bury
// a topmost window when another one is raised. Re-asserting that on every poll, though, forced a
// z-order change and a repaint of the strip each 1.5 s for a window that had not moved: it is put
// back at once when the flag was lost, and otherwise only now and then for a window that went
// topmost above the bar. moveTop changes the z-order without taking focus from what is being used.
const TOP_MS = 10000
let toppedAt = 0

function keepOnTop() {
  if (!barWin || barWin.isDestroyed() || !barWin.isVisible()) return
  const lost = typeof barWin.isAlwaysOnTop === 'function' ? !barWin.isAlwaysOnTop() : true
  const now = Date.now()
  if (!lost && now - toppedAt < TOP_MS) return
  toppedAt = now
  barWin.setAlwaysOnTop(true, 'screen-saver')
  if (typeof barWin.moveTop === 'function') barWin.moveTop()
}

// The bar leaves by sliding off the bottom edge and comes back the same way; it is hidden only once
// it is out of sight, so the movement is seen rather than jumped.
function slideTo(targetY, done) {
  if (!barWin || barWin.isDestroyed()) return
  const token = ++slideToken
  // Only the vertical position moves. A window pushed past the screen edge reports a taller frame
  // afterwards, and feeding that height back on the next frame grew the window as it went: the page
  // was resized mid-slide and its buttons jumped to a new row height.
  const base = barBounds()
  const startY = barWin.getBounds().y
  const started = Date.now()
  clearInterval(slideTimer)
  slideTimer = setInterval(() => {
    if (token !== slideToken || !barWin || barWin.isDestroyed()) {
      clearInterval(slideTimer)
      slideTimer = null
      return
    }
    const progress = Math.min(1, (Date.now() - started) / SLIDE_MS)
    const eased = 1 - (1 - progress) * (1 - progress)
    barWin.setBounds({ ...base, y: Math.round(startY + (targetY - startY) * eased) })
    if (progress < 1) return
    clearInterval(slideTimer)
    slideTimer = null
    if (done) done()
  }, 16)
}

// Out of the way: slide down and hide. Nothing was reserved, so nothing changes behind it.
function autoHide() {
  if (!barWin || barWin.isDestroyed() || autoHidden) return
  autoHidden = true
  awaySince = 0
  if (hiddenForFullscreen) return
  slideTo(barBounds().y + height() + 2, () => {
    if (!barWin || barWin.isDestroyed()) return
    barWin.hide()
  })
}

// NetStar Shell's own windows — the Wi-Fi, Bluetooth and Audio quick controls, and the question before a
// window is closed — open over the bottom of the screen, where the bar floats. The bar gets out of
// their way at once instead of covering them, then comes back the usual way, by the pointer resting
// on the bottom edge.
function hideForPanel() {
  panelHold = true
  if (!barWin || barWin.isDestroyed() || autoHidden) return
  autoHidden = true
  awaySince = 0
  restingSince = 0
  clearInterval(slideTimer)
  slideTimer = null
  if (hiddenForFullscreen) return
  barWin.hide()
}

// The quick controls or the close question are gone: the pointer resting on the bottom edge may bring
// the bar back again. It still never comes up on its own.
function releasePanel() {
  panelHold = false
}

// The launcher is open over the whole display. The bar is part of that picture — it rides over the
// grid so its buttons stay reachable — and it goes back to its own rules once the grid is gone.
// The launcher's window drives this: main calls in on its show, hide and close, so the flag follows
// the window rather than a request that might never send its opposite.
function setLauncherOpen(open) {
  const next = Boolean(open)
  if (next === launcherOpenNow) return
  launcherOpenNow = next
  if (!next) {
    // Back to the bar's own rules: it stays until the pointer has been away from it for a moment.
    awaySince = Date.now()
    return
  }
  // Up at once, inside the grid, whatever kept it down before — an auto-hide leaves the window below
  // the edge, so it is placed back in its strip before it is shown.
  autoHidden = false
  hiddenForFullscreen = false
  awaySince = 0
  restingSince = 0
  place()
  show()
}

/**
 * Whether an emulation session has the screen. Down at once and down for as long as it lasts, so the
 * bar never crosses the game; when it ends, the bar waits below the edge for the pointer like it
 * always does rather than appearing by itself.
 */
function setPlayHold(on) {
  const next = Boolean(on)
  if (next === playHold) return
  playHold = next
  autoHidden = true
  restingSince = 0
  awaySince = 0
  clearInterval(slideTimer)
  slideTimer = null
  if (!barWin || barWin.isDestroyed()) return
  if (!next) {
    // The game is gone. The display can have been switched under it — an exclusive fullscreen mode
    // leaves Windows holding a mode the bar was not placed in — so the bar goes back to the bottom
    // edge of the display as it is now, instead of waiting for the pointer to find it there.
    if (hiddenForFullscreen) return
    autoHidden = false
    place()
    show()
    refresh()
    return
  }
  if (!hiddenForFullscreen) barWin.hide()
}

function reveal() {
  if (!barWin || barWin.isDestroyed() || !autoHidden || panelHold || playHold) return
  autoHidden = false
  restingSince = 0
  if (hiddenForFullscreen) return
  // The bar comes back from below the edge and slides up into its place. The foot of the slide is
  // set while the window is still hidden, so the first frame it paints is that one and not the
  // frame it was hidden in.
  const base = barBounds()
  const target = base.y
  barWin.setBounds({ ...base, y: target + base.height + 2 })
  revealing = true
  show()
  revealing = false
  slideTo(target)
  refresh()
}

// Where the pointer is decides both halves of the auto-hide: away from the bar for a while puts it
// down, resting on the bottom edge for a while brings it back.
function cursorTick() {
  if (!barWin || barWin.isDestroyed()) return
  const now = Date.now()
  // A PC waking from sleep arrives with hours between two ticks. That gap is not the pointer leaving
  // or resting, so the clocks restart: otherwise the bar slides itself away on the first tick after
  // the wake, with the pointer never having moved.
  if (lastTick && now - lastTick > CURSOR_MS * 8) {
    awaySince = 0
    restingSince = 0
  }
  lastTick = now
  // Play has the screen: nothing at the bottom edge brings the bar up over it.
  if (playHold) {
    restingSince = 0
    awaySince = 0
    if (barWin.isVisible()) {
      autoHidden = true
      barWin.hide()
    }
    return
  }
  const point = screen.getCursorScreenPoint()
  const chosen = screenChoice.bounds()
  const bottom = chosen.y + chosen.height
  // The grid is open: the bar sits over it, so neither the pointer being off the bar nor a
  // fullscreen window behind the launcher may put it away.
  if (launcherOpenNow) {
    restingSince = 0
    awaySince = 0
    // A quick control opened from the bar still owns the bottom of the screen.
    if (panelHold) return
    if (!barWin.isVisible()) show()
    return
  }
  if (autoHidden) {
    // The bar stays down while NetStar Shell's own panel has the bottom of the screen.
    if (panelHold || point.y < bottom - EDGE_PX) {
      restingSince = 0
      return
    }
    if (!restingSince) restingSince = now - REVEAL_REST_MS
    if (now - restingSince >= REVEAL_REST_MS) reveal()
    return
  }
  restingSince = 0
  if (hiddenForFullscreen || !barWin.isVisible()) {
    awaySince = 0
    return
  }
  const bounds = barWin.getBounds()
  if (point.y >= bounds.y && point.y <= bounds.y + bounds.height) {
    awaySince = 0
    return
  }
  // Start 7 reserves the strip, so the bar stays up wherever the pointer is on the screen.
  if (reserved) {
    awaySince = 0
    return
  }
  if (!awaySince) awaySince = now
  else if (now - awaySince >= HIDE_AFTER_MS) autoHide()
}

function create() {
  barWin = new BrowserWindow({
    ...barBounds(),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    skipTaskbar: true,
    alwaysOnTop: true,
    // The window has to be one Windows will activate. A bar created unfocusable is sent the release
    // of a click but never its press, so none of its buttons ever fired; the focus a click takes is
    // handed straight back (see the focus handler below), so typing carries on where it was.
    focusable: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    thickFrame: false,
    webPreferences: {
      preload: path.join(__dirname, 'bar-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // A bar that is never focused and always covered by its own windows is treated as a
      // background page, and Chromium then holds its frames back: the window sat as a black strip
      // until something else made it repaint.
      backgroundThrottling: false,
    },
  })
  barWin.setAlwaysOnTop(true, 'screen-saver')
  place()
  // The bar's page is what makes NetStar Shell's sounds, so the cues follow it when it is recreated, and
  // they wait for it to finish loading rather than being sent into an empty page.
  sfx.attach(barWin.webContents)
  barWin.loadFile(path.join(__dirname, '..', 'src', 'bar', 'index.html'))
  barWin.webContents.on('did-finish-load', () => {
    place()
    barWin.webContents.send('bar:compact', compact ? COMPACT : 1)
    barWin.webContents.send('bar:status-paused', statusPaused)
    barWin.webContents.send('bar:status-active', statusActive)
  })
  barWin.on('closed', () => {
    barWin = null
    // The bar is meant to be on screen while NetStar Shell runs: if something closed it, it comes back.
    // One recreate is ever pending, so a window that closes twice cannot stack windows or timers.
    if (!timer || recreateTimer) return
    recreateTimer = setTimeout(() => {
      recreateTimer = null
      if (barWin || !timer) return
      reset()
      start()
    }, 1000)
  })
  // A click activates the bar so the page receives it; the keyboard goes back to the window the
  // user was working in as soon as that click is over.
  barWin.on('focus', () => {
    const back = focusReturn && focusReturn !== '0' ? focusReturn : ''
    if (!back || back === String(handle())) return
    setTimeout(async () => {
      // A click on a window's button decides that window's state, and handing the keyboard back
      // would undo the decision: focusing a window Windows has just minimised restores it and
      // maximises it, which is why minimising from the bar came straight back up. The hand-back is
      // for the clock, the status buttons and the arrows.
      if (pressBusy > 0) return
      if (!barWin || barWin.isDestroyed() || !barWin.isFocused()) return
      const state = await windowList.state(back)
      if (state.minimized) return
      Promise.resolve(windowList.focus(back)).catch(() => {})
    }, 60)
  })
  // Shown only once the page has painted: a transparent window shown before its first frame keeps
  // presenting an empty (black) surface until something else forces a repaint.
  barWin.once('ready-to-show', () => {
    place()
    show()
  })
  // A page that never paints must not leave the bar invisible.
  const fallback = setTimeout(show, 1500)
  barWin.once('closed', () => clearTimeout(fallback))
}

// The icon a window draws for itself, read once per window. The handle alone is not a safe key —
// Windows recycles them — so the process id is part of it. Windows with nothing of their own are
// not remembered, since they may draw one later.
async function windowIcon(window) {
  const hwnd = String((window && window.hwnd) || '')
  if (!hwnd) return ''
  const key = `${hwnd}:${String((window && window.pid) || '')}`
  const known = windowIcons.get(key)
  if (known) return known
  let url = ''
  try {
    url = await windowList.icon(hwnd)
  } catch {
    url = ''
  }
  if (url) windowIcons.set(key, url)
  return url
}

// The program's own icon, and its initial when Windows will not give one (a window whose program
// has no readable path, or an executable that has since been deleted).
async function programIcon(group) {
  const key = group.exe ? String(group.exe).toLowerCase() : `process:${String(group.process || '').toLowerCase()}`
  const known = icons.get(key)
  if (known) return known
  let url = ''
  if (group.exe) {
    try {
      const image = await app.getFileIcon(group.exe, { size: 'small' })
      if (image && !image.isEmpty()) url = image.toDataURL()
    } catch {
      url = ''
    }
  }
  const picture =
    url && url.startsWith('data:image/')
      ? url
      : favicons.letterFor(
          group.process || path.basename(String(group.exe || '')) || 'App',
          group.exe || group.process || key,
        )
  icons.set(key, picture)
  return picture
}

// NetStar Shell's own programs are separate apps that share one Electron binary, and so is any other
// Electron app started from the rail or by hand: the executable says nothing about which program a
// window belongs to, and keying a group on it folded all of them into one button wearing whichever
// name came first. The process is the program: every window of one Electron app shares its pid, and
// no two programs do.
function sharedRuntime(item) {
  return String(item.process || '').toLowerCase() === 'electron'
}

// One button per app. Windows of the same program share it, except web app windows: each site is
// its own thing, so those keep a button each.
function groupWindows(items, focusedPid, focusedHwnd) {
  const byKey = new Map()
  const focused = String(focusedHwnd || '')
  for (const item of items) {
    const web = windowList.isWebApp(item)
    const exe = String(item.exe || '').toLowerCase()
    const key = web
      ? `web:${item.hwnd}`
      : sharedRuntime(item)
        ? `electron:${item.pid}`
        : `app:${exe || String(item.process || '').toLowerCase() || item.hwnd}`
    let group = byKey.get(key)
    if (!group) {
      group = {
        key,
        exe: item.exe || '',
        process: item.process || '',
        windows: [],
        foreground: null,
        web,
      }
      byKey.set(key, group)
    }
    group.windows.push({ hwnd: item.hwnd, title: item.title, pid: item.pid })
    // A pid is not enough: a browser's web app and its regular window share one, so another
    // Chromium window could make this group look focused and turn the click into a minimise.
    const isFocused = focused && focused !== '0' ? String(item.hwnd) === focused : item.pid === focusedPid
    if (isFocused) group.foreground = item.hwnd
  }
  return [...byKey.values()]
}

// The site a browser's app window belongs to. The launcher names it on a tile, and the window title
// carries that name, so the button can wear the site's own icon instead of the browser's. A page may
// add words after the name ("YouTube Music — …"), and the longest name that prefixes the title wins,
// so a site called "YouTube Music" is not taken for one called "YouTube".
function siteFor(title, sites) {
  const wanted = String(title || '').trim().toLowerCase()
  if (!wanted) return null
  let partial = null
  for (const site of sites || []) {
    const name = String(site.name || '').trim().toLowerCase()
    if (!name) continue
    if (name === wanted) return site
    if (!wanted.startsWith(`${name} —`) && !wanted.startsWith(`${name} -`)) continue
    if (!partial || name.length > String(partial.name || '').trim().length) partial = site
  }
  return partial
}

function appName(group) {
  const name = group.process || path.basename(group.exe, path.extname(group.exe))
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Window'
}

function windowsPath(value) {
  return String(value || '')
    .replace(/\//g, '\\')
    .replace(/\\+$/, '')
    .toLowerCase()
}

// The Apps entry a group belongs to, when it has one. An entry points at a program's executable,
// and a launcher can start the window's program from a folder next to it — RetroBat's entry is
// RetroBat.exe while its window belongs to emulationstation\emulationstation.exe — so an .exe entry
// covers its own folder and one folder beneath it, and the nearest folder wins. Anything deeper is
// a launcher's games tree (Steam, Epic, GOG), where each window is its own program.
function appFor(group, entries) {
  const exe = windowsPath(group.exe)
  if (!exe) return null
  let inFolder = null
  let folderDepth = -1
  for (const entry of entries) {
    // A program added as a shortcut stands for the executable it points at, which is what the window
    // says it is. Matching on the shortcut's own path would leave that button on its window's icon
    // while its tile wears the program's.
    const target = windowsPath(entry.exe || entry.target)
    if (!target) continue
    if (target === exe) return entry
    if (!target.endsWith('.exe')) continue
    const cut = target.lastIndexOf('\\')
    if (cut <= 0) continue
    const folder = target.slice(0, cut)
    if (!exe.startsWith(`${folder}\\`)) continue
    // The entry's own folder, or one folder beneath it: deeper than that is a games tree.
    const inside = exe.slice(folder.length + 1).split('\\')
    if (inside.length > 2 || inside.some((part) => !part)) continue
    const depth = folder.split('\\').length
    if (depth > folderDepth) {
      inFolder = entry
      folderDepth = depth
    }
  }
  if (inFolder) return inFolder
  // A program that updates into a new folder — Discord's app-1.0.9270 becomes app-1.0.9xxx — leaves
  // the entry pointing at the executable that was there when it was added. The executable's own name
  // still says which program the window belongs to, so one entry naming that file takes the button,
  // and with it the icon its tile wears.
  const file = path.win32.basename(exe)
  const named = entries.filter(
    (entry) => path.win32.basename(windowsPath(entry.exe || entry.target)) === file,
  )
  return named.length === 1 ? named[0] : null
}

// What a button shows for anything that is not a site: what the window itself draws (where Electron
// apps keep their logo), else the executable's icon, else the program's initial.
async function pictureFor(group) {
  return (await windowIcon(group.windows[0])) || (await programIcon(group))
}

// The windows as they are now, grouped for the buttons. This is the part of a poll a click needs:
// no program list, no icons, and no waiting on a window that has none to give.
async function pollGroups() {
  const found = await windowList.windows()
  // The launcher and this bar are not apps; nothing in their list is the user's work.
  lastFocusedWindow = String(found.focusedWindow || '0')
  const workWindow = found.items.find((item) => String(item.hwnd) === lastFocusedWindow)
  if (workWindow && !isNetStarWindow(workWindow)) focusReturn = lastFocusedWindow
  const mine = found.items.filter((item) => item.pid !== process.pid)
  const list = groupWindows(mine, found.focused, found.focusedWindow)
  groups.clear()
  for (const group of list) groups.set(group.key, group)
  return list
}

async function build(listing) {
  const list = listing || (await pollGroups())
  let entries = []
  try {
    entries = (await programs.list()).programs
  } catch {
    // the Apps list is only needed for the names and logos it holds
  }
  // A browser's app window is a site the launcher already draws, so the site list is read only when
  // there is one of those windows, and its icons come from the same place the tiles' do.
  let sites = []
  if (list.some((group) => group.web)) {
    try {
      sites = (await apps.getSites()).sites || []
    } catch {
      // the site list is only needed for the names and icons it holds
    }
  }
  const items = []
  for (const group of list) {
    // A window whose program was added to the Apps tab wears that tile's name and logo, so the
    // button says what the user calls the thing rather than what the window calls itself.
    const app = group.web ? null : appFor(group, entries)
    const site = group.web ? siteFor(group.windows[0].title, sites) : null
    // NetStar Shell's own programs share the launcher's Electron, so no path in them matches an Apps
    // entry: the process the rail started says which program it is, and the window title covers
    // one started by hand. Either way the button wears the glyph that program's tile wears.
    const shipped =
      app === null && !group.web
        ? netstarPrograms.forWindow({
            pid: group.windows[0].pid,
            title: group.windows[0].title,
            exe: group.exe,
          })
        : null
    const named = app ?? shipped
    items.push({
      key: group.key,
      title:
        (site && site.name) ||
        (named && named.name) ||
        (group.windows.length === 1 ? group.windows[0].title : appName(group)),
      count: group.windows.length,
      icon:
        (site && site.icon) ||
        (app && app.icon) ||
        (shipped ? shipped.art || '' : await pictureFor(group)),
      glyph: (app && app.glyph) || (shipped && shipped.glyph) || '',
      active: Boolean(group.foreground),
      web: group.web,
    })
  }
  // The notifications button wears how much of the list has not been read yet; it rides in the same
  // push as the window buttons, so the badge updates with the poll. Only the count is asked for: the
  // bar has no use for the notifications themselves.
  return { items, notifications: { unread: toast.unread() } }
}

// What the bar's buttons are made of, read cheaply: the windows and the unread count. Everything
// else a build produces — the Apps list, window and program icons — only changes when the windows
// do, so it is rebuilt on a change rather than on every tick.
function signatureOf(list) {
  const parts = list.map(
    (group) => `${group.key}|${group.windows.length}|${group.windows[0].title}|${group.foreground ? 1 : 0}`,
  )
  return `${toast.unread()}|${parts.join('~')}`
}

// The window a button acts on when none of its own has the foreground: the next one in turn.
function nextWindow(group) {
  const last = lastUsed.get(group.key)
  const index = group.windows.findIndex((item) => item.hwnd === last)
  return group.windows[(index + 1) % group.windows.length] || null
}

// A click decides on the foreground as it is now, not as the last poll saw it — but it needs the
// windows only: rebuilding the buttons' names and icons first put the whole list between the click
// and the window it was meant for.
async function currentGroup(key) {
  try {
    await pollGroups()
  } catch {
    // the window helper may be restarting; the last list is better than nothing
  }
  return groups.get(String(key))
}

// Left click: maximise what is behind the button, minimise it if it already has the foreground.
async function press(key) {
  pressBusy += 1
  try {
    return await pressWindow(key)
  } finally {
    pressBusy -= 1
  }
}

async function pressWindow(key) {
  // The click activates the bar, so by the time this runs the bar holds the foreground and no window
  // is named as the app the click was aimed at. What had the foreground is what the last poll saw,
  // and that is what decides whether this click raises the window or puts it away; the fresh poll
  // still answers which windows exist and where they are.
  const beforeClick = lastFocusedWindow
  const group = await currentGroup(key)
  if (!group || group.windows.length === 0) return { ok: false }
  const foregroundNow = group.foreground
    ? group.windows.find((item) => item.hwnd === group.foreground)
    : null
  const foregroundBefore = group.windows.find((item) => item.hwnd === beforeClick) || null
  const current = foregroundNow || foregroundBefore || nextWindow(group)
  if (!current) return { ok: false }
  const target = current.hwnd
  // Nothing has taken the foreground since the button raised it, so this click puts it away again.
  // The foreground has to be the bar itself, not just this process: NetStar Shell's fake Progman also
  // belongs to this process, but clicking a button from the bare desktop must raise the app.
  const raisedByUs =
    lastUsed.get(group.key) === target && (beforeClick === '0' || beforeClick === String(handle()))
  lastUsed.set(group.key, target)

  // Only a window that is already up full screen goes away; anything else comes up maximised, so a
  // click never leaves a window floating. The poll can still name a window that has only just been
  // minimised as the foreground one, and minimising it again would look like the click did nothing.
  const info = await windowList.state(target)
  // A borderless fullscreen window — a game, a fullscreen video — is up on the screen without being
  // maximised, so it is put away like any other window that already has the screen; the next click
  // brings it back without maximising it out of that mode.
  const up = info.maximized || info.fullscreen
  const putAway = up && !info.minimized && (Boolean(foregroundNow || foregroundBefore) || raisedByUs)
  const result = putAway ? await windowList.minimize(target) : await windowList.maximize(target)
  setTimeout(refresh, 400)
  return result
}

// Which window a button stands for right now: its foreground window, or the next one in turn.
async function target(key) {
  const group = await currentGroup(key)
  if (!group || group.windows.length === 0) return null
  const picked = group.foreground
    ? group.windows.find((item) => item.hwnd === group.foreground)
    : nextWindow(group)
  if (!picked) return null
  lastUsed.set(group.key, picked.hwnd)
  return { hwnd: picked.hwnd, title: picked.title }
}

// The arrows in the middle of the bar are the browser's Back and Forward shortcuts, aimed at one
// window: the one the user was working in. Aiming is what makes them work — every keystroke goes to
// the foreground window, the click lands on the bar, and so the window holding the keyboard when the
// key is made need not be the window the user meant.
async function navTarget() {
  try {
    const found = await windowList.windows()
    const focused = String(found.focusedWindow || '0')
    const item = found.items.find((entry) => String(entry.hwnd) === focused)
    if (item && !isNetStarWindow(item)) return focused
  } catch {
    // The helper may be restarting: the window the last poll saw is the next best answer.
  }
  return lastFocusedWindow && lastFocusedWindow !== '0' ? lastFocusedWindow : ''
}

// NetStar Shell's own windows are Electron's. They hold the keyboard when the launcher or the bar is
// clicked, and a Back sent there goes nowhere.
function isNetStarWindow(item) {
  return String(item.exe || '').toLowerCase() === String(process.execPath || '').toLowerCase()
}

async function navKey(direction) {
  const target = await navTarget()
  if (!target) return { ok: false }
  const result = await windowList.navigate(target, direction)
  // The window navigates, so its title can change; the bar picks that up shortly after.
  setTimeout(refresh, 300)
  return result
}

function navBack() {
  return navKey('back')
}

function navForward() {
  return navKey('forward')
}

// Right click: close the window behind the button, once the user has said yes. The handle is the
// one the question named, so a window that changed in the meantime is never the one closed.
async function closeWindow(hwnd) {
  const handle = String(hwnd || '')
  if (!handle) return { ok: false }
  const result = await windowList.close(handle)
  setTimeout(refresh, 400)
  return result
}

// A fullscreen app owns the screen, so the bar steps aside until that window is gone from the
// foreground. Nothing was reserved, so no window resizes while it is away.
//
// Hiding waits for a second poll: a foreground that is fullscreen for a moment only — an alt-tab,
// a dialog on top of a game — would otherwise make the bar blink out and back.
const HIDE_AFTER_POLLS = 2
let fullscreenPolls = 0

function syncVisibility() {
  if (!barWin || barWin.isDestroyed()) return
  // The launcher is a fullscreen window of NetStar Shell's own: only another program's fullscreen window
  // makes the bar step aside.
  // An emulation session counts as the fullscreen app it is, from the moment it is known rather than
  // after the second poll that keeps an alt-tab from making the bar blink.
  const full = playHold || (!launcherOpenNow && fullscreen.isFullscreenOnPrimary())
  fullscreenPolls = full ? fullscreenPolls + 1 : 0
  const hide = full && (playHold || fullscreenPolls >= HIDE_AFTER_POLLS)
  if (hide === hiddenForFullscreen) return
  hiddenForFullscreen = hide
  // An auto-hidden bar stays down until the pointer brings it back, whichever way it went down.
  if (hide) {
    if (!autoHidden) barWin.hide()
    return
  }
  if (autoHidden) return
  // The display can have changed while the bar was away: it goes back to the bottom edge before it
  // is shown again.
  place()
  show()
}

// The bar asks for nothing: it is pushed a fresh list whenever the set of windows changes.
async function refresh() {
  if (!barWin || barWin.isDestroyed()) return
  // The shell can put its bar back (a display change, say); it is not wanted while NetStar Shell runs.
  appbar.ensureHidden()
  syncVisibility()
  settle()
  keepOnTop()
  if (busy) return
  if (barWin.webContents.isLoading()) return
  busy = true
  try {
    // The windows are the bar's whole subject, so a tick only has to notice when they changed:
    // asking for the Apps list, resolving every window icon and serialising the lot to compare
    // payloads took 60–240 ms on each 1.5 s tick for a picture that had not moved.
    const list = await pollGroups()
    const signature = signatureOf(list)
    const now = Date.now()
    if (signature === lastSignature && now - fullAt < FULL_REBUILD_MS) return
    const next = await build(list)
    lastSignature = signature
    fullAt = now
    const key = JSON.stringify(next)
    if (key === lastPayload) return
    lastPayload = key
    barWin.webContents.send('bar:windows', next)
  } catch {
    // the window helper may be restarting; the next tick tries again
  } finally {
    busy = false
  }
}

function start() {
  if (!barWin) create()
  if (!listeners) {
    listeners = true
    screen.on('display-metrics-changed', layout)
    screen.on('display-added', layout)
    screen.on('display-removed', layout)
  }
  if (!timer) timer = setInterval(refresh, POLL_MS)
  if (!cursorTimer) cursorTimer = setInterval(cursorTick, CURSOR_MS)
  refresh()
}

// The launcher and the quick controls are the only things polling system state at that moment.
function setStatusPaused(paused) {
  statusPaused = Boolean(paused)
  if (barWin && !barWin.isDestroyed() && !barWin.webContents.isLoading()) {
    barWin.webContents.send('bar:status-paused', statusPaused)
  }
}

// Keep the matching status button lit while its quick controls are open.
function setStatusActive(kind) {
  statusActive = String(kind || '')
  // The controls that just opened sit above the bar's strip: it must not be in front of them, and it
  // stays down until they are closed.
  if (statusActive) hideForPanel()
  else releasePanel()
  if (barWin && !barWin.isDestroyed() && !barWin.webContents.isLoading()) {
    barWin.webContents.send('bar:status-active', statusActive)
  }
}

function stop() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  if (cursorTimer) {
    clearInterval(cursorTimer)
    cursorTimer = null
  }
  if (slideTimer) {
    clearInterval(slideTimer)
    slideTimer = null
  }
  if (recreateTimer) {
    clearTimeout(recreateTimer)
    recreateTimer = null
  }
  if (listeners) {
    listeners = false
    screen.removeListener('display-metrics-changed', layout)
    screen.removeListener('display-added', layout)
    screen.removeListener('display-removed', layout)
  }
  if (barWin && !barWin.isDestroyed()) barWin.destroy()
  barWin = null
}

module.exports = {
  height,
  // The chosen display can change while the bar is up; main asks it to place itself again.
  layout,
  start,
  stop,
  press,
  target,
  closeWindow,
  navBack,
  navForward,
  autoHidden: () => autoHidden,
  // Whether the bar window exists at all, which is what the start-up check asks.
  running: () => Boolean(barWin && !barWin.isDestroyed()),
  reveal,
  hideForPanel,
  releasePanel,
  setCompact,
  setReserved,
  setLauncherOpen,
  setPlayHold,
  setStatusPaused,
  setStatusActive,
  build,
  groupWindows,
  pictureFor,
}
