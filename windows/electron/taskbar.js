'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const koffi = require('koffi')

// Electron is loaded only when the running app needs it, so the unit tests can require this module
// under plain Node where the electron package has no runtime.
let electronModule = null
function getElectron() {
  if (!electronModule) electronModule = require('electron')
  return electronModule
}

let screenChoiceModule = null
function getScreenChoice() {
  if (!screenChoiceModule) screenChoiceModule = require('./screen-choice')
  return screenChoiceModule
}

// While NetStar Launcher runs in its normal mode, Explorer's taskbars are hidden: the primary
// taskbar (Shell_TrayWnd) and every secondary taskbar (Shell_SecondaryTrayWnd) on the other
// displays. The auto-hide trigger is disabled so a taskbar cannot wake up over the bar, and the
// work area of every display whose taskbar is hidden is widened, so the bar and the launcher can
// use the full display. On quit the original flags, windows and per-display work areas are put
// back. The state to restore is saved in taskbar-state.json before anything is hidden, and a
// small watchdog process (this same program started with --taskbar-watchdog) waits for the
// launcher and restores the taskbar if the launcher is killed or crashes.
// The shell's appbar messages do this live, without restarting Explorer: ABM_GETSTATE reads the
// flags, ABM_SETSTATE sets them.
const ABM_GETSTATE = 0x00000004
const ABM_SETSTATE = 0x0000000a
const ABM_GETTASKBARPOS = 0x00000005
const ABS_AUTOHIDE = 0x01
const ABE_BOTTOM = 3
const SW_HIDE = 0
const SW_SHOW = 5
// SetWindowPos flags for showing a secondary taskbar: ShowWindow does not always make another
// process's hidden taskbar visible from a process with no window, so that path is used.
const SWP_NOSIZE = 0x0001
const SWP_NOMOVE = 0x0002
const SWP_NOZORDER = 0x0004
const SWP_NOACTIVATE = 0x0010
const SWP_SHOWWINDOW = 0x0040
// The work area is measured in physical pixels, so it is widened to the whole display of every
// taskbar that is hidden (or to the display less the strip the bar reserves).
const SPI_GETWORKAREA = 0x0030
const SPI_SETWORKAREA = 0x002f
const MONITORINFOF_PRIMARY = 0x00000001
const MONITOR_DEFAULTTONEAREST = 2
const MAX_TASKBARS = 64
const WATCHDOG_ARG = '--taskbar-watchdog'
const WATCHDOG_TIMEOUT_MS = 3000
const REFRESH_MS = 2000
const STATE_FILE = 'taskbar-state.json'
const SYNCHRONIZE = 0x00100000
const INFINITE = 0xffffffff

const NS_RECT = koffi.struct('NS_RECT', {
  left: 'int32',
  top: 'int32',
  right: 'int32',
  bottom: 'int32',
})

const APPBARDATA = koffi.struct('APPBARDATA', {
  cbSize: 'uint32',
  // An HWND is just an address; keeping it as an integer avoids marshalling a pointer.
  hWnd: 'uint64',
  uCallbackMessage: 'uint32',
  uEdge: 'uint32',
  rc: NS_RECT,
  lParam: 'int64',
})

// MONITORINFO: 4 + 16 + 16 + 4 = 40 bytes on 64-bit Windows.
const MONITORINFO = koffi.struct('NS_TASKBAR_MONITORINFO', {
  cbSize: 'uint32',
  rcMonitor: NS_RECT,
  rcWork: NS_RECT,
  dwFlags: 'uint32',
})

const MonitorEnumProc = koffi.proto(
  'int NS_TASKBAR_ENUM_PROC(uint64 hMonitor, uint64 hdc, uint64 lprc, intptr_t lParam)',
)

let api = null
// The active takeover, or null. Only while it is set are the taskbars worth touching.
let session = null
// The strip the bar reserves along the bottom edge of its display, in DIPs. Zero is the floating bar.
let strip = 0

function sleep(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    // the wait is a courtesy; the next visibility check still answers
  }
}

function messageOf(error) {
  return String((error && error.message) || error)
}

function blankRect() {
  return { left: 0, top: 0, right: 0, bottom: 0 }
}

function validRect(rect) {
  return (
    Boolean(rect) &&
    typeof rect.left === 'number' &&
    typeof rect.top === 'number' &&
    typeof rect.right === 'number' &&
    typeof rect.bottom === 'number' &&
    rect.right > rect.left &&
    rect.bottom > rect.top
  )
}

function sameRect(a, b) {
  if (!a || !b) return false
  return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom
}

// Monitors can be reported a pixel apart between the DIPs Electron reports and the physical
// rectangles Windows reports, so the bar's display is matched with a small tolerance.
function rectsClose(a, b, tolerance = 2) {
  if (!a || !b) return false
  return (
    Math.abs(a.left - b.left) <= tolerance &&
    Math.abs(a.top - b.top) <= tolerance &&
    Math.abs(a.right - b.right) <= tolerance &&
    Math.abs(a.bottom - b.bottom) <= tolerance
  )
}

function rectContains(outer, inner) {
  return (
    inner.left >= outer.left &&
    inner.top >= outer.top &&
    inner.right <= outer.right &&
    inner.bottom <= outer.bottom
  )
}

function handleKey(handle) {
  return String(handle)
}

function load() {
  if (api) return api
  const shell32 = koffi.load('shell32.dll')
  const user32 = koffi.load('user32.dll')
  api = {
    bar: user32.func('uint64 FindWindowA(const char *className, const char *windowName)'),
    barEx: user32.func('uint64 FindWindowExA(uint64 parent, uint64 after, const char *className, const char *windowName)'),
    message: shell32.func('int64 SHAppBarMessage(uint32 message, _Inout_ APPBARDATA *data)'),
    visible: user32.func('int IsWindowVisible(uint64 hWnd)'),
    show: user32.func('int ShowWindow(uint64 hWnd, int command)'),
    position: user32.func('int SetWindowPos(uint64 hWnd, uint64 insertAfter, int x, int y, int cx, int cy, uint32 flags)'),
    settings: user32.func('int SystemParametersInfoW(uint32 action, uint32 param, _Inout_ NS_RECT *rect, uint32 winIni)'),
    monitorForWindow: user32.func('uint64 MonitorFromWindow(uint64 hWnd, uint32 flags)'),
    monitorInfo: user32.func('int GetMonitorInfoW(uint64 hMonitor, _Inout_ NS_TASKBAR_MONITORINFO *info)'),
    enumMonitors: user32.func('int EnumDisplayMonitors(uint64 hdc, uint64 clip, NS_TASKBAR_ENUM_PROC *callback, intptr_t data)'),
  }
  return api
}

function blank() {
  return {
    cbSize: koffi.sizeof(APPBARDATA),
    hWnd: 0n,
    uCallbackMessage: 0,
    uEdge: 0,
    rc: blankRect(),
    lParam: 0,
  }
}

function appBarData(hwnd) {
  const data = blank()
  data.hWnd = hwnd
  return data
}

// Explorer's own taskbar windows. NetStar Launcher no longer hosts a taskbar window of its own, so
// the class names find Explorer's windows.
function explorerTray() {
  try {
    return load().bar('Shell_TrayWnd', null)
  } catch {
    return 0
  }
}

// Explorer's taskbar windows on secondary displays, in Z order. They exist when Windows shows the
// taskbar on all displays, or when the main taskbar was moved to another display.
function findSecondaryTaskbarWindows(next) {
  const bars = []
  let after = 0n
  for (let i = 0; i < MAX_TASKBARS; i += 1) {
    const hwnd = next(after)
    if (!hwnd) break
    bars.push(hwnd)
    after = hwnd
  }
  return bars
}

function secondaryTaskbarWindows() {
  try {
    const { barEx } = load()
    return findSecondaryTaskbarWindows((after) => barEx(0n, after, 'Shell_SecondaryTrayWnd', null))
  } catch {
    return []
  }
}

// Every active display with its bounds and work area in physical pixels.
function taskbarMonitors() {
  const list = []
  try {
    const { enumMonitors, monitorInfo } = load()
    enumMonitors(
      0n,
      0n,
      (hmon) => {
        try {
          const info = {
            cbSize: koffi.sizeof(MONITORINFO),
            rcMonitor: blankRect(),
            rcWork: blankRect(),
            dwFlags: 0,
          }
          if (Number(monitorInfo(hmon, info))) {
            list.push({
              handle: hmon,
              info: {
                rcMonitor: { ...info.rcMonitor },
                rcWork: { ...info.rcWork },
                dwFlags: info.dwFlags,
              },
            })
          }
        } catch {
          // a monitor that could not be read is skipped
        }
        return 1
      },
      0,
    )
  } catch {
    // no desktop to ask
  }
  return list
}

function hideWindowNow(hwnd) {
  try {
    const { visible, show } = load()
    if (!Number(visible(hwnd))) return true
    show(hwnd, SW_HIDE)
    for (let i = 0; i < 20; i += 1) {
      if (!Number(visible(hwnd))) return true
      sleep(10)
    }
    return !Number(visible(hwnd))
  } catch {
    return false
  }
}

// The set of Windows calls the taskbar takeover uses. Tests replace it with a fake desktop.
function realSystem() {
  return {
    primaryWindow: explorerTray,
    secondaryWindows: secondaryTaskbarWindows,
    monitors: taskbarMonitors,
    monitorForWindow: (hwnd) => {
      try {
        return load().monitorForWindow(hwnd, MONITOR_DEFAULTTONEAREST)
      } catch {
        return 0
      }
    },
    visible: (hwnd) => {
      try {
        return Boolean(Number(load().visible(hwnd)))
      } catch {
        return false
      }
    },
    hideWindow: hideWindowNow,
    showWindow: (hwnd) => {
      try {
        load().show(hwnd, SW_SHOW)
        return true
      } catch {
        return false
      }
    },
    showSecondaryWindow: (hwnd) => {
      try {
        load().position(
          hwnd,
          0n,
          0,
          0,
          0,
          0,
          SWP_SHOWWINDOW | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER,
        )
        return true
      } catch {
        return false
      }
    },
    getAppBarState: (hwnd) => {
      try {
        return Number(load().message(ABM_GETSTATE, appBarData(hwnd)))
      } catch {
        return 0
      }
    },
    setAppBarState: (hwnd, flags) => {
      try {
        const data = appBarData(hwnd)
        data.lParam = flags
        return Number(load().message(ABM_SETSTATE, data)) !== 0
      } catch {
        return false
      }
    },
    getWorkArea: () => {
      try {
        const rect = blankRect()
        if (!Number(load().settings(SPI_GETWORKAREA, 0, rect, 0))) return null
        return { ...rect }
      } catch {
        return null
      }
    },
    setWorkArea: (rect) => {
      try {
        const area = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
        return Number(load().settings(SPI_SETWORKAREA, 0, area, 0)) !== 0
      } catch {
        return false
      }
    },
  }
}

function monitorByHandle(monitors, handle) {
  const key = handleKey(handle)
  if (!handle) return null
  for (const monitor of monitors) {
    if (handleKey(monitor.handle) === key) return monitor
  }
  return null
}

function primaryMonitor(monitors) {
  for (const monitor of monitors) {
    if ((monitor.info.dwFlags & MONITORINFOF_PRIMARY) !== 0) return monitor
  }
  return null
}

// Returns each secondary display that hosts one of the taskbar windows, once per display.
function nonPrimaryTaskbarMonitorsFor(monitors, taskbars, monitorFor) {
  if (!monitors.length) return []
  const primary = primaryMonitor(monitors)
  const seen = new Set()
  const secondary = []
  for (const hwnd of taskbars) {
    const monitor = monitorByHandle(monitors, monitorFor(hwnd))
    if (!monitor) continue
    const key = handleKey(monitor.handle)
    if ((primary && key === handleKey(primary.handle)) || seen.has(key)) continue
    seen.add(key)
    secondary.push(monitor)
  }
  return secondary
}

// The active display that contains a saved work area.
function monitorWithArea(monitors, area) {
  for (const monitor of monitors) {
    if (validRect(monitor.info.rcMonitor) && rectContains(monitor.info.rcMonitor, area)) return monitor
  }
  return null
}

// The taskbar's own flags, from before the launcher changed them.
function statePath() {
  return path.join(getElectron().app.getPath('userData'), STATE_FILE)
}

// The crash marker is written whole or not at all and keeps no .bak copy: a backup that outlived a
// clean release would be "recovered" on the next start.
function writeState(file, state) {
  const data = `${JSON.stringify(state, null, 2)}\n`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, data, { mode: 0o600 })
  fs.renameSync(temp, file)
  try {
    fs.unlinkSync(`${file}.bak`)
  } catch {
    // that copy was not there
  }
}

// Reads the marker, falling back to the backup an older Electron build may have left. A marker
// from the old format (restoreTo and restoreArea only) is read as well.
function readState(file) {
  for (const candidate of [file, `${file}.bak`]) {
    let saved = null
    try {
      saved = JSON.parse(fs.readFileSync(candidate, 'utf8'))
    } catch {
      continue
    }
    if (!saved || typeof saved !== 'object') continue
    const state = { restoreTo: null, restoreArea: null, restoreAreas: [], runId: '' }
    if (typeof saved.restoreTo === 'number') state.restoreTo = saved.restoreTo
    if (validRect(saved.restoreArea)) state.restoreArea = { ...saved.restoreArea }
    if (Array.isArray(saved.restoreAreas)) {
      for (const area of saved.restoreAreas) {
        if (validRect(area)) state.restoreAreas.push({ ...area })
      }
    }
    if (typeof saved.runId === 'string') state.runId = saved.runId
    if (state.restoreTo === null && state.restoreArea === null && state.restoreAreas.length === 0) {
      continue
    }
    return state
  }
  return null
}

function clearState(file) {
  if (!file) return
  for (const candidate of [file, `${file}.bak`]) {
    try {
      fs.unlinkSync(candidate)
    } catch {
      // that copy was not there
    }
  }
}

function barDisplay() {
  try {
    const display = getScreenChoice().display()
    const scale = display.scaleFactor || 1
    const bounds = display.bounds
    return {
      scale,
      rect: {
        left: Math.round(bounds.x * scale),
        top: Math.round(bounds.y * scale),
        right: Math.round((bounds.x + bounds.width) * scale),
        bottom: Math.round((bounds.y + bounds.height) * scale),
      },
    }
  } catch {
    return { scale: 1, rect: null }
  }
}

// The area a monitor should have while its taskbar is hidden: its whole display, or the display less
// the strip the bar reserves at its foot when the bar lives on that display.
function targetForMonitor(rcMonitor, barRect, stripPx) {
  const target = { ...rcMonitor }
  if (barRect && stripPx > 0 && rectsClose(rcMonitor, barRect)) {
    target.bottom = rcMonitor.bottom - stripPx
    if (target.bottom <= target.top) target.bottom = rcMonitor.bottom
  }
  return target
}

// The work areas the launcher wants right now: the primary display and every secondary display
// whose taskbar is hidden. Without display data the bar's own display is widened as before.
function workTargets(sys, stripPx) {
  const monitors = sys.monitors()
  const bar = barDisplay()
  const primary = primaryMonitor(monitors) || monitors[0] || null
  let primaryTarget = null
  if (primary && validRect(primary.info.rcMonitor)) {
    primaryTarget = targetForMonitor(primary.info.rcMonitor, bar.rect, stripPx)
  } else if (bar.rect) {
    const fallback = { ...bar.rect }
    if (stripPx > 0) fallback.bottom -= stripPx
    if (validRect(fallback)) primaryTarget = fallback
  }
  const secondaryTargets = []
  for (const monitor of nonPrimaryTaskbarMonitorsFor(monitors, sys.secondaryWindows(), sys.monitorForWindow)) {
    if (!validRect(monitor.info.rcMonitor)) continue
    secondaryTargets.push({ monitor, target: targetForMonitor(monitor.info.rcMonitor, bar.rect, stripPx) })
  }
  return { primaryTarget, secondaryTargets }
}

// Widen the work area of every secondary display whose taskbar is hidden. The primary display is
// widened with SPI_SETWORKAREA separately. Returns false when any change was refused.
function widenSecondary(sys, secondaryTargets) {
  let ok = true
  for (const { monitor, target } of secondaryTargets || []) {
    if (!validRect(target)) continue
    const work = monitor.info && monitor.info.rcWork
    if (validRect(work) && sameRect(work, target)) continue
    if (!sys.setWorkArea(target)) ok = false
  }
  return ok
}

// Hides the primary and secondary taskbars, turns the auto-hide trigger off, and widens the work
// areas. Returns false if a taskbar or work area could not be changed.
function hideWith(sys, primary, restoreTo, primaryOriginal, primaryTarget, secondary, secondaryTargets = []) {
  if (typeof restoreTo === 'number' && (restoreTo & ABS_AUTOHIDE) !== 0) {
    sys.setAppBarState(primary, restoreTo & ~ABS_AUTOHIDE)
  }
  if (!sys.hideWindow(primary)) return false
  for (const bar of secondary || []) {
    if (!sys.hideWindow(bar)) return false
  }
  if (primaryOriginal && primaryTarget && !sameRect(primaryOriginal, primaryTarget)) {
    if (!sys.setWorkArea(primaryTarget)) return false
  }
  return widenSecondary(sys, secondaryTargets)
}

// Puts back the saved work areas and taskbar windows. A saved work area is restored only if its
// display still exists and still has a taskbar there. If a display was unplugged or its taskbar was
// removed during the run, the old taskbar strip is not put back on it.
function restoreTaskbarStateWith(sys, state) {
  if (!state) return
  const monitors = sys.monitors()
  const hwnd = sys.primaryWindow()
  const secondary = sys.secondaryWindows()
  const secondaryMonitors = nonPrimaryTaskbarMonitorsFor(monitors, secondary, sys.monitorForWindow)
  const activeSecondary = new Set(secondaryMonitors.map((monitor) => handleKey(monitor.handle)))

  if (hwnd && state.restoreArea && validRect(state.restoreArea)) {
    if (!monitors.length) {
      sys.setWorkArea(state.restoreArea)
    } else {
      const monitor = monitorWithArea(monitors, state.restoreArea)
      if (monitor) {
        const primary = primaryMonitor(monitors)
        if (!primary || handleKey(monitor.handle) === handleKey(primary.handle)) {
          sys.setWorkArea(state.restoreArea)
        }
      }
    }
  }
  for (const area of state.restoreAreas || []) {
    if (!validRect(area)) continue
    const monitor = monitorWithArea(monitors, area)
    if (!monitor || !activeSecondary.has(handleKey(monitor.handle))) continue
    sys.setWorkArea(area)
  }
  if (hwnd) sys.showWindow(hwnd)
  for (const bar of secondary) sys.showSecondaryWindow(bar)
  if (state.restoreTo !== null && state.restoreTo !== undefined && hwnd) {
    sys.setAppBarState(hwnd, state.restoreTo)
  }
}

// Puts back a taskbar left behind by a NetStar Launcher that did not reach will-quit.
function recover() {
  const file = statePath()
  const saved = readState(file)
  if (!saved) {
    clearState(file)
    return false
  }
  restoreTaskbarStateWith(realSystem(), saved)
  clearState(file)
  console.log('Taskbar: restored the state a previous run left behind')
  return true
}

function newRunId() {
  return crypto.randomBytes(12).toString('hex')
}

// Starts the watchdog before anything is hidden. If it cannot start, the taskbar is not touched.
function startWatchdog(file, runId) {
  return new Promise((resolve) => {
    let child = null
    try {
      const args = []
      // In development Electron runs the app folder as its first argument; an installed launcher
      // already carries the app inside its executable.
      if (process.defaultApp) args.push(getElectron().app.getAppPath())
      args.push(WATCHDOG_ARG, String(process.pid), file, runId)
      child = spawn(process.execPath, args, {
        detached: true,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch (error) {
      resolve({ child: null, error })
      return
    }
    let settled = false
    let buffer = ''
    const finish = (ok, error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (!ok) {
        try {
          child.kill()
        } catch {
          // it already went away
        }
        resolve({ child: null, error })
        return
      }
      resolve({ child, error: null })
    }
    const timer = setTimeout(
      () => finish(false, new Error('the watchdog did not answer in time')),
      WATCHDOG_TIMEOUT_MS,
    )
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      let index = -1
      // Electron can write a blank line before the app's own output; only a non-empty line is an
      // answer.
      while ((index = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, index).trim()
        buffer = buffer.slice(index + 1)
        if (!line) continue
        if (line === 'ready') finish(true)
        else finish(false, new Error(`the watchdog answered "${line}"`))
        return
      }
    })
    child.on('error', (error) => finish(false, error))
    child.on('exit', (code, signal) => finish(false, new Error(`the watchdog exited before it was ready (${code ?? signal})`)))
  })
}

function stopWatchdog(child) {
  if (!child) return
  try {
    child.kill()
  } catch {
    // it already went away
  }
  try {
    child.stdout?.destroy()
  } catch {
    // nothing to close
  }
}

// The taskbar watchdog is this same program started with an argument, before any window exists. It
// waits for the launcher process and restores the saved state if the launcher is killed or crashes.
// afterRestore runs only when that saved state was still there, which a normal quit prevents by
// releasing the taskbar first: it is how the caller cleans up after a launcher that could not run
// its own exit handlers.
function runWatchdog(argv, afterRestore) {
  const index = argv.indexOf(WATCHDOG_ARG)
  if (index === -1) return false
  const pid = Number(argv[index + 1])
  const file = argv[index + 2]
  const runId = argv[index + 3]
  if (!Number.isInteger(pid) || pid <= 0 || !file || !runId) {
    process.exit(2)
  }
  process.exit(watchdogWait(pid, file, runId, afterRestore))
}

function watchdogWait(pid, file, runId, afterRestore) {
  try {
    fs.writeSync(1, 'ready\n')
  } catch {
    // the parent is already gone; the marker still has to be settled
  }
  // The taskbar comes back first. A saved state that belongs to this run means the launcher went
  // away without releasing it, so the caller also gets its chance to clean up.
  const settle = () => {
    if (restoreTaskbarIfRun(file, runId) && typeof afterRestore === 'function') afterRestore()
  }
  try {
    const kernel32 = koffi.load('kernel32.dll')
    const openProcess = kernel32.func('uint64 OpenProcess(uint32 access, int inherit, uint32 pid)')
    const waitForSingleObject = kernel32.func('uint32 WaitForSingleObject(uint64 handle, uint32 ms)')
    const closeHandle = kernel32.func('int CloseHandle(uint64 handle)')
    const handle = openProcess(SYNCHRONIZE, 0, pid)
    if (!handle) {
      settle()
      return 1
    }
    const wait = Number(waitForSingleObject(handle, INFINITE))
    closeHandle(handle)
    if (wait !== 0) return 1
    settle()
    return 0
  } catch {
    settle()
    return 1
  }
}

// Restores the saved state only when the marker still belongs to this watchdog's run. A new run
// writes a different runId, so an old watchdog cannot undo the new run's takeover.
function restoreTaskbarIfRunWith(sys, file, runId) {
  if (!runId) return false
  const saved = readState(file)
  if (!saved || !saved.runId || saved.runId !== runId) return false
  restoreTaskbarStateWith(sys, saved)
  clearState(file)
  return true
}

function restoreTaskbarIfRun(file, runId) {
  return restoreTaskbarIfRunWith(realSystem(), file, runId)
}

// Hides Explorer's taskbars and widens the work areas while this process runs. Resolves true when
// the taskbars were hidden, or false when the takeover was refused and nothing was changed.
async function takeOver() {
  if (session) return true
  recover()
  const sys = realSystem()
  const file = statePath()
  try {
    const primaryHwnd = sys.primaryWindow()
    if (!primaryHwnd) {
      console.warn("Taskbar: Explorer's taskbar is not running")
      return false
    }
    const secondaries = sys.secondaryWindows()
    const bar = barDisplay()
    const stripPx = Math.round(strip * (bar.scale || 1))
    const targets = workTargets(sys, stripPx)
    const primaryOriginal = sys.getWorkArea()
    const flags = sys.getAppBarState(primaryHwnd)
    const state = {
      restoreTo: flags,
      restoreArea:
        primaryOriginal && targets.primaryTarget && !sameRect(primaryOriginal, targets.primaryTarget)
          ? { ...primaryOriginal }
          : null,
      restoreAreas: [],
      runId: newRunId(),
    }
    for (const { monitor, target } of targets.secondaryTargets) {
      const work = monitor.info.rcWork
      if (validRect(work) && validRect(monitor.info.rcMonitor) && target && !sameRect(work, target)) {
        state.restoreAreas.push({ ...work })
      }
    }
    try {
      writeState(file, state)
    } catch (error) {
      console.warn(`Taskbar: the state could not be saved (${messageOf(error)})`)
      return false
    }
    const started = await startWatchdog(file, state.runId)
    if (!started.child) {
      clearState(file)
      console.warn(`Taskbar: the watchdog could not start (${messageOf(started.error)}); Explorer's taskbar stays visible`)
      return false
    }
    if (!hideWith(sys, primaryHwnd, flags, primaryOriginal, targets.primaryTarget, secondaries, targets.secondaryTargets)) {
      restoreTaskbarStateWith(sys, state)
      clearState(file)
      stopWatchdog(started.child)
      console.warn("Taskbar: Explorer's taskbar could not be hidden")
      return false
    }
    started.child.unref()
    try {
      started.child.stdout?.destroy()
    } catch {
      // nothing to close
    }
    session = { file, state, primaryHwnd, watchdog: started.child, timer: null }
    session.timer = setInterval(ensureHidden, REFRESH_MS)
    session.timer.unref?.()
    console.log(
      secondaries.length
        ? `Taskbar: hidden on every display while the launcher is open (${secondaries.length + 1} taskbars)`
        : 'Taskbar: hidden while the launcher is open',
    )
    return true
  } catch (error) {
    clearState(file)
    console.warn(`Taskbar: takeover unavailable (${messageOf(error)})`)
    return false
  }
}

// Keeps the taskbars hidden if Explorer restarts or another shell action brings one back while the
// launcher is still running. Also widens the work areas again when the bar's strip changed.
function ensureHidden() {
  if (!session) return
  try {
    const sys = realSystem()
    const hwnd = sys.primaryWindow()
    if (!hwnd) return
    const secondaries = sys.secondaryWindows()
    const flags = sys.getAppBarState(hwnd)
    if ((flags & ABS_AUTOHIDE) !== 0) sys.setAppBarState(hwnd, flags & ~ABS_AUTOHIDE)
    if (sys.visible(hwnd)) sys.hideWindow(hwnd)
    for (const bar of secondaries) {
      if (sys.visible(bar)) sys.hideWindow(bar)
    }
    const bar = barDisplay()
    const targets = workTargets(sys, Math.round(strip * (bar.scale || 1)))
    const current = sys.getWorkArea()
    if (current && targets.primaryTarget && !sameRect(current, targets.primaryTarget)) {
      sys.setWorkArea(targets.primaryTarget)
    }
    widenSecondary(sys, targets.secondaryTargets)
  } catch {
    // A shell that refuses is left alone; the next refresh tries again.
  }
}

// The bar's strip, in DIPs from the bottom edge of the display. A reserved bar passes its own height,
// and the work area ends above it; the floating bar passes zero and gives the display back.
function setStrip(pixels) {
  strip = Math.max(0, Math.round(Number(pixels) || 0))
  if (session) ensureHidden()
}

function release() {
  if (!session) return
  const current = session
  session = null
  clearInterval(current.timer)
  try {
    restoreTaskbarStateWith(realSystem(), current.state)
  } catch {
    // The taskbar is not worth failing a quit over.
  }
  clearState(current.file)
}

module.exports = {
  takeOver,
  release,
  recover,
  ensureHidden,
  setStrip,
  runWatchdog,
  _internal: {
    readState,
    writeState,
    clearState,
    findSecondaryTaskbarWindows,
    nonPrimaryTaskbarMonitorsFor,
    monitorWithArea,
    primaryMonitor,
    validRect,
    sameRect,
    hideWith,
    widenSecondary,
    restoreTaskbarStateWith,
    restoreTaskbarIfRunWith,
    targetForMonitor,
  },
}
