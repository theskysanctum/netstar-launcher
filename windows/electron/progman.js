'use strict'

const koffi = require('koffi')

// While Explorer is not running — it crashed, or was closed — Wallpaper Engine has no desktop windows
// to attach its renderer to. Windows 11 24H2+ uses this hierarchy:
//
//   Progman                         top level, WS_EX_NOREDIRECTIONBITMAP
//     SHELLDLL_DefView              layered icon layer
//     WorkerW                      wallpaper host, below the icon layer
//
// Explorer creates those three windows itself. This module creates the same tree in NetStar Shell's
// process so Wallpaper Engine can find it and parent its wallpaper window to WorkerW. No Explorer
// process and no .NET runtime are involved.
const WM_NCCREATE = 0x0081
const WM_CREATE = 0x0001
const WM_DISPLAYCHANGE = 0x007e
const WM_SPAWN_WORKER = 0x052c
const HWND_BOTTOM = 1n
const SWP_NOACTIVATE = 0x0010
const SWP_SHOWWINDOW = 0x0040
const WS_POPUP = 0x80000000
const WS_CHILD = 0x40000000
const WS_VISIBLE = 0x10000000
const WS_CLIPCHILDREN = 0x02000000
const WS_CLIPSIBLINGS = 0x04000000
const WS_EX_TOOLWINDOW = 0x00000080
const WS_EX_LAYERED = 0x00080000
const WS_EX_TRANSPARENT = 0x00000020
const WS_EX_NOACTIVATE = 0x08000000
const WS_EX_NOREDIRECTIONBITMAP = 0x00200000
const SM_XVIRTUALSCREEN = 76
const SM_YVIRTUALSCREEN = 77
const SM_CXVIRTUALSCREEN = 78
const SM_CYVIRTUALSCREEN = 79

const WNDPROC = koffi.proto('int64 __stdcall NetStarDesktopWndProc(uint64 hwnd, uint32 msg, uint64 wParam, uint64 lParam)')
const WNDCLASS = koffi.struct('NETSTAR_DESKTOP_WNDCLASS', {
  style: 'uint32',
  lpfnWndProc: koffi.pointer(WNDPROC),
  cbClsExtra: 'int32',
  cbWndExtra: 'int32',
  hInstance: 'uint64',
  hIcon: 'uint64',
  hCursor: 'uint64',
  hbrBackground: 'uint64',
  lpszMenuName: 'str16',
  lpszClassName: 'str16',
})

let api = null
let callback = null
let progman = 0n
let defview = 0n
let worker = 0n
let started = false

function load() {
  if (api) return api
  const user32 = koffi.load('user32.dll')
  const kernel32 = koffi.load('kernel32.dll')
  api = {
    RegisterClassW: user32.func('uint16 RegisterClassW(NETSTAR_DESKTOP_WNDCLASS *wndClass)'),
    UnregisterClassW: user32.func('int32 UnregisterClassW(str16 className, uint64 instance)'),
    // The atom keeps this process's Progman class separate from Explorer's class of the same name.
    CreateWindowAtomW: user32.func('CreateWindowExW', 'uint64', [
      'uint32',
      'uint64',
      'str16',
      'uint32',
      'int32',
      'int32',
      'int32',
      'int32',
      'uint64',
      'uint64',
      'uint64',
      'void *',
    ]),
    DestroyWindow: user32.func('int32 DestroyWindow(uint64 hwnd)'),
    DefWindowProcW: user32.func('int64 DefWindowProcW(uint64 hwnd, uint32 msg, uint64 wParam, uint64 lParam)'),
    SetWindowPos: user32.func('int32 SetWindowPos(uint64 hwnd, uint64 after, int32 x, int32 y, int32 cx, int32 cy, uint32 flags)'),
    SetWindowTextW: user32.func('int32 SetWindowTextW(uint64 hwnd, str16 text)'),
    FindWindowW: user32.func('uint64 FindWindowW(str16 className, str16 windowName)'),
    GetSystemMetrics: user32.func('int GetSystemMetrics(int index)'),
    GetModuleHandleW: kernel32.func('uint64 GetModuleHandleW(str16 name)'),
  }
  return api
}

function fit() {
  if (!progman) return
  const n = load()
  const x = n.GetSystemMetrics(SM_XVIRTUALSCREEN)
  const y = n.GetSystemMetrics(SM_YVIRTUALSCREEN)
  const width = Math.max(1, n.GetSystemMetrics(SM_CXVIRTUALSCREEN))
  const height = Math.max(1, n.GetSystemMetrics(SM_CYVIRTUALSCREEN))
  n.SetWindowPos(progman, HWND_BOTTOM, x, y, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW)
  if (worker) n.SetWindowPos(worker, 0n, 0, 0, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW)
  if (defview) n.SetWindowPos(defview, 0n, 0, 0, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW)
}

function wndProc(hwnd, msg, wParam, lParam) {
  try {
    const n = load()
    if (msg === WM_NCCREATE || msg === WM_CREATE) return 1n
    if (msg === WM_SPAWN_WORKER) return 0n
    if (msg === WM_DISPLAYCHANGE) {
      fit()
      return 0n
    }
    return n.DefWindowProcW(hwnd, msg, wParam, lParam)
  } catch {
    return 0n
  }
}

function createClass(name, instance) {
  const n = load()
  const wc = koffi.alloc(WNDCLASS, 1)
  koffi.encode(wc, WNDCLASS, {
    style: 0,
    lpfnWndProc: callback,
    hInstance: instance,
    lpszClassName: name,
  })
  return n.RegisterClassW(wc)
}

// A cheap probe for the start path: only the watcher needs it, and it avoids a process query
// while Explorer's real desktop is already present.
function shellPresent() {
  try {
    return Number(load().FindWindowW('Progman', null)) !== 0
  } catch {
    return false
  }
}

function start() {
  if (started) return { ok: true, already: true }
  const n = load()
  // Explorer is still the shell. Its Progman is the real desktop and Wallpaper Engine already has
  // a host; a second Progman would only make FindWindow ambiguous.
  if (Number(n.FindWindowW('Progman', null))) return { ok: false, reason: 'Explorer desktop is running' }
  try {
    callback = koffi.register(wndProc, koffi.pointer(WNDPROC))
    const instance = n.GetModuleHandleW(null)
    const progmanAtom = createClass('Progman', instance)
    const defviewAtom = createClass('SHELLDLL_DefView', instance)
    const workerAtom = createClass('WorkerW', instance)
    if (!progmanAtom || !defviewAtom || !workerAtom) throw new Error('Windows would not register the desktop window classes.')

    progman = n.CreateWindowAtomW(
      WS_EX_TOOLWINDOW | WS_EX_NOREDIRECTIONBITMAP,
      progmanAtom,
      'Program Manager',
      WS_POPUP | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
      0,
      0,
      1,
      1,
      0n,
      0n,
      instance,
      null,
    )
    if (!progman) throw new Error('Windows would not create the Progman host.')
    n.SetWindowTextW(progman, 'Program Manager')
    // The wallpaper host is created first and DefView second, so DefView ends up above WorkerW.
    worker = n.CreateWindowAtomW(
      WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT,
      workerAtom,
      '',
      WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS,
      0,
      0,
      1,
      1,
      progman,
      0n,
      instance,
      null,
    )
    defview = n.CreateWindowAtomW(
      WS_EX_LAYERED,
      defviewAtom,
      '',
      WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN | 0x00010000,
      0,
      0,
      1,
      1,
      progman,
      0n,
      instance,
      null,
    )
    if (!worker || !defview) throw new Error('Windows would not create the desktop layer windows.')
    started = true
    fit()
    return { ok: true }
  } catch (error) {
    stop()
    return { ok: false, error: String((error && error.message) || error) }
  }
}

function stop() {
  const n = api
  if (n) {
    try {
      if (defview) n.DestroyWindow(defview)
      if (worker) n.DestroyWindow(worker)
      if (progman) n.DestroyWindow(progman)
      const instance = n.GetModuleHandleW(null)
      n.UnregisterClassW('SHELLDLL_DefView', instance)
      n.UnregisterClassW('WorkerW', instance)
      n.UnregisterClassW('Progman', instance)
    } catch {
      // The process is exiting anyway.
    }
  }
  defview = 0n
  worker = 0n
  progman = 0n
  started = false
  if (callback) {
    try {
      koffi.unregister(callback)
    } catch {
      // already unregistered
    }
    callback = null
  }
}

module.exports = { start, stop, running: () => started, shellPresent }
