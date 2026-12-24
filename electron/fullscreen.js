'use strict'

const koffi = require('koffi')
const screenChoice = require('./screen-choice')

// A window that covers the whole display is fullscreen — a game, a video, a browser's F11 — and
// NetStar Shell's bar gets out of its way. The bar claims no work area, so a maximised window covers the
// display too; it is only maximised, though, and Windows says so with IsZoomed.
const FS_RECT = koffi.struct('FS_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' })
const FS_INT = koffi.struct('FS_INT', { value: 'int32' })

// Screen-sized surfaces that belong to Windows rather than to an app: the desktop, the taskbar,
// the lock screen. They are never a reason for the bar to step aside.
const SHELL_CLASSES = new Set([
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
  'Windows.UI.Core.CoreWindow',
  'ApplicationManager_DesktopShellWindow',
  'MultitaskingViewFrame',
])

const GW_HWNDNEXT = 2
const GWL_EXSTYLE = -20
const DWMWA_CLOAKED = 14
const WALK_LIMIT = 400

let api = null

function load() {
  if (api) return api
  const user32 = koffi.load('user32.dll')
  api = {
    foreground: user32.func('uint64 GetForegroundWindow()'),
    rect: user32.func('int GetWindowRect(uint64 hWnd, _Out_ FS_RECT *rect)'),
    top: user32.func('uint64 GetTopWindow(uint64 hWnd)'),
    next: user32.func('uint64 GetWindow(uint64 hWnd, uint32 command)'),
    visible: user32.func('int IsWindowVisible(uint64 hWnd)'),
    zoomed: user32.func('int IsZoomed(uint64 hWnd)'),
    className: user32.func('int GetClassNameW(uint64 hWnd, _Out_ uint16 *name, int limit)'),
    pid: user32.func('uint32 GetWindowThreadProcessId(uint64 hWnd, _Out_ uint32 *pid)'),
    exStyle: user32.func('int64 GetWindowLongPtrW(uint64 hWnd, int index)'),
    cloaked: null,
  }
  try {
    const dwmapi = koffi.load('dwmapi.dll')
    api.cloaked = dwmapi.func(
      'int DwmGetWindowAttribute(uint64 hWnd, uint32 attribute, _Out_ FS_INT *value, uint32 size)',
    )
  } catch {
    // Without it a cloaked window is treated like a visible one; the class list still keeps
    // Windows' own surfaces out of the check.
  }
  return api
}

function displayRect() {
  // Electron works in DIPs; the shell's window rectangles are pixels. This is the display NetStar Shell
  // was told to live on, so a game on the television is the one the bar steps aside for.
  const display = screenChoice.display()
  const scale = display.scaleFactor || 1
  const left = Math.round(display.bounds.x * scale)
  const top = Math.round(display.bounds.y * scale)
  return {
    left,
    top,
    right: left + Math.round(display.bounds.width * scale),
    bottom: top + Math.round(display.bounds.height * scale),
  }
}

// A window of NetStar Shell's own is never the fullscreen app the shell gives way to: the launcher fills
// the display by design, and Windows can keep it as the foreground window for a while after it
// hides. Read as a game, it parks the pointer and the Start button until some other window takes
// focus, which is exactly how the pad "freezes" after the launcher slides away.
let pidOut = null
function own(hWnd) {
  try {
    // The walk asks this for every window it passes, so the slot is made once and reused.
    if (!pidOut) pidOut = koffi.alloc('uint32', 1)
    load().pid(hWnd, pidOut)
    return Number(koffi.decode(pidOut, 'uint32')) === process.pid
  } catch {
    return false
  }
}

// A window the user can bring to the front at all. The wallpaper behind everything — NetStar Shell's and
// any other desktop app's — fills the display and never takes focus, so a fallback that goes looking
// for "the window with the screen" must not mistake it for the fullscreen app the pad stands down
// for: the desktop covers the screen all the time.
const WS_EX_NOACTIVATE = 0x08000000n
function activatable(windows, hWnd) {
  try {
    const style = BigInt.asUintN(64, BigInt(windows.exStyle(hWnd, GWL_EXSTYLE)))
    return (style & WS_EX_NOACTIVATE) === 0n
  } catch {
    return true
  }
}

function covers(windows, hWnd, display) {
  const bounds = { left: 0, top: 0, right: 0, bottom: 0 }
  if (!windows.rect(hWnd, bounds)) return false
  // A maximised window fills the display now that the work area is the whole screen, but it is a
  // window the user is working in, not one asking for the screen.
  if (Number(windows.zoomed(hWnd))) return false
  const slack = 2 // a fullscreen window can be a pixel or two off the display's edges
  return (
    bounds.left <= display.left + slack &&
    bounds.top <= display.top + slack &&
    bounds.right >= display.right - slack &&
    bounds.bottom >= display.bottom - slack
  )
}

function className(windows, hWnd) {
  try {
    const name = new Uint16Array(256)
    const length = windows.className(hWnd, name, name.length)
    if (!(length > 0)) return ''
    return String.fromCharCode(...name.slice(0, length))
  } catch {
    return ''
  }
}

function isCloaked(windows, hWnd) {
  if (!windows.cloaked) return false
  try {
    const value = { value: 0 }
    return windows.cloaked(hWnd, DWMWA_CLOAKED, value, 4) === 0 && value.value !== 0
  } catch {
    return false
  }
}

// The window that fills the display while Windows reports no foreground window at all. Exclusive
// fullscreen frontends — EmulationStation is one — draw over the whole screen and can leave
// Windows without a foreground window, so the window filling the display is what the user sees.
// Only that: the desktop and Windows' own surfaces are skipped, and a merely maximised window
// stops short of the display's bottom edge.
function screenFillingWindow() {
  try {
    const windows = load()
    const display = displayRect()
    let hWnd = windows.top(0)
    for (let seen = 0; hWnd && seen < WALK_LIMIT; seen += 1) {
      if (
        windows.visible(hWnd) &&
        !own(hWnd) &&
        activatable(windows, hWnd) &&
        !SHELL_CLASSES.has(className(windows, hWnd)) &&
        !isCloaked(windows, hWnd) &&
        covers(windows, hWnd, display)
      ) {
        return hWnd
      }
      hWnd = windows.next(hWnd, GW_HWNDNEXT)
    }
    return 0
  } catch {
    return 0
  }
}

function isFullscreenOnShellDisplay() {
  try {
    const windows = load()
    const foreground = windows.foreground()
    // Fullscreen is a question about what is in front: with no foreground window there is only a
    // window filling the screen to go on, and no window at all means the desktop has the screen.
    // A hidden window is not in front of anything — Windows can still name one for a moment after
    // it goes — and neither is one of NetStar Shell's own.
    if (!foreground || !windows.visible(foreground) || own(foreground)) return Boolean(screenFillingWindow())
    // The desktop covers the display but is not an app asking for room. This is just as true for
    // NetStar Shell's own Progman as for Explorer's.
    if (SHELL_CLASSES.has(className(windows, foreground))) return false
    // A window that never takes focus is an overlay, not an app the user is in: the desktop
    // wallpaper, and Windows' own Game Bar widgets, both fill the screen and both leave the bar
    // where it is. Read as a game, either one parks the bar for as long as it sits in front.
    if (!activatable(windows, foreground)) return false
    return covers(windows, foreground, displayRect())
  } catch {
    return false
  }
}

// Whether this window fills the display without being maximised: a borderless fullscreen game, a
// video player, an emulator. Such a window already has the screen, and resizing or restacking it
// takes it out of that mode, so the shell leaves it exactly as it is.
function fillsDisplay(hWnd) {
  const handle = Number(hWnd) || 0
  if (!handle) return false
  try {
    return covers(load(), handle, displayRect())
  } catch {
    return false
  }
}

// The window in front, for the bar: a fullscreen window in front makes it step aside.
function foregroundWindow() {
  try {
    return String(load().foreground())
  } catch {
    return '0'
  }
}

module.exports = {
  isFullscreenOnPrimary: isFullscreenOnShellDisplay,
  isFullscreenOnShellDisplay,
  screenFillingWindow,
  foregroundWindow,
  fillsDisplay,
}
