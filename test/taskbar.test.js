'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const taskbar = require('../electron/taskbar')
const {
  readState,
  writeState,
  clearState,
  findSecondaryTaskbarWindows,
  nonPrimaryTaskbarMonitorsFor,
  restoreTaskbarStateWith,
  hideWith,
  restoreTaskbarIfRunWith,
  validRect,
} = taskbar._internal

const rect = (left, top, right, bottom) => ({ left, top, right, bottom })

function monitor(handle, monitorRect, workRect, primary = false) {
  return {
    handle,
    info: { rcMonitor: { ...monitorRect }, rcWork: { ...workRect }, dwFlags: primary ? 1 : 0 },
  }
}

function fakeSystem(options = {}) {
  const { primary = 0, secondary = [], monitors = [], windows = {}, flags = 0, workArea = null } = options
  const calls = { setWorkArea: [], setAppBarState: [], hide: [], show: [], showSecondary: [] }
  const visible = new Map()
  for (const hwnd of [primary, ...secondary]) if (hwnd) visible.set(String(hwnd), true)
  return {
    calls,
    primaryWindow: () => primary,
    secondaryWindows: () => [...secondary],
    monitors: () =>
      monitors.map((entry) => ({
        handle: entry.handle,
        info: {
          rcMonitor: { ...entry.info.rcMonitor },
          rcWork: { ...entry.info.rcWork },
          dwFlags: entry.info.dwFlags,
        },
      })),
    monitorForWindow: (hwnd) => windows[String(hwnd)] || 0,
    visible: (hwnd) => Boolean(visible.get(String(hwnd))),
    hideWindow: (hwnd) => {
      calls.hide.push(hwnd)
      if (!visible.has(String(hwnd))) return false
      visible.set(String(hwnd), false)
      return true
    },
    showWindow: (hwnd) => {
      calls.show.push(hwnd)
      visible.set(String(hwnd), true)
      return true
    },
    showSecondaryWindow: (hwnd) => {
      calls.showSecondary.push(hwnd)
      visible.set(String(hwnd), true)
      return true
    },
    getAppBarState: () => flags,
    setAppBarState: (hwnd, next) => {
      calls.setAppBarState.push([hwnd, next])
      return true
    },
    getWorkArea: () => (workArea ? { ...workArea } : null),
    setWorkArea: (area) => {
      calls.setWorkArea.push({ ...area })
      return true
    },
  }
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netstar-taskbar-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('secondary taskbar windows are walked in order and stop at the limit', () => {
  const handles = [11, 12, 13]
  let calls = 0
  const bars = findSecondaryTaskbarWindows((after) => {
    assert.equal(String(after), calls === 0 ? '0' : String(handles[calls - 1]))
    calls += 1
    return calls <= handles.length ? handles[calls - 1] : 0
  })
  assert.deepEqual(bars, handles)

  let next = 0
  const limited = findSecondaryTaskbarWindows(() => {
    next += 1
    return next
  })
  assert.equal(limited.length, 64)
})

test('taskbar state round trip keeps secondary areas and the run id', (t) => {
  const file = path.join(tempDir(t), 'taskbar-state.json')
  fs.writeFileSync(`${file}.bak`, 'old backup')
  const state = {
    restoreTo: 3,
    restoreArea: rect(0, 0, 1920, 1032),
    restoreAreas: [rect(1920, 0, 3840, 1040), rect(0, 1080, 1920, 2112)],
    runId: 'run-1',
  }
  writeState(file, state)
  assert.equal(fs.existsSync(`${file}.bak`), false)
  assert.deepEqual(readState(file), state)
})

test('taskbar state reads the old Electron format and skips invalid areas', (t) => {
  const file = path.join(tempDir(t), 'taskbar-state.json')
  fs.writeFileSync(file, JSON.stringify({ restoreTo: 2, restoreArea: rect(0, 0, 100, 90) }))
  const old = readState(file)
  assert.equal(old.restoreTo, 2)
  assert.deepEqual(old.restoreArea, rect(0, 0, 100, 90))
  assert.deepEqual(old.restoreAreas, [])
  assert.equal(old.runId, '')

  fs.writeFileSync(
    file,
    JSON.stringify({ restoreAreas: [rect(0, 0, 10, 10), rect(5, 5, 5, 10), rect(10, 10, 5, 20)] }),
  )
  const filtered = readState(file)
  assert.equal(filtered.restoreTo, null)
  assert.equal(filtered.restoreArea, null)
  assert.deepEqual(filtered.restoreAreas, [rect(0, 0, 10, 10)])

  fs.writeFileSync(file, JSON.stringify({ restoreTo: 1, restoreAreas: [rect(1, 1, 1, 5)] }))
  const onlyFlags = readState(file)
  assert.equal(onlyFlags.restoreTo, 1)
  assert.deepEqual(onlyFlags.restoreAreas, [])
  fs.writeFileSync(file, JSON.stringify({ restoreAreas: [rect(1, 1, 1, 5)] }))
  assert.equal(readState(file), null)
  fs.writeFileSync(file, '{}')
  assert.equal(readState(file), null)
  assert.equal(validRect(rect(0, 0, 0, 10)), false)
})

test('a damaged main state file falls back to the backup, and clearing removes both', (t) => {
  const file = path.join(tempDir(t), 'taskbar-state.json')
  const saved = { restoreTo: 2, restoreArea: rect(0, 0, 800, 600) }
  fs.writeFileSync(`${file}.bak`, JSON.stringify(saved))
  fs.writeFileSync(file, '{ not json')
  assert.deepEqual(readState(file).restoreArea, saved.restoreArea)
  clearState(file)
  assert.equal(fs.existsSync(file), false)
  assert.equal(fs.existsSync(`${file}.bak`), false)
})

test('each secondary display with a taskbar is found once', () => {
  const m1 = monitor(1, rect(0, 0, 1920, 1080), rect(0, 0, 1920, 1032), true)
  const m2 = monitor(2, rect(1920, 0, 3840, 1080), rect(1920, 0, 3840, 1040))
  const m3 = monitor(3, rect(0, 1080, 1920, 2160), rect(0, 1080, 1920, 2112))
  const windows = { 10: 1, 20: 2, 21: 2, 30: 3 }
  const found = nonPrimaryTaskbarMonitorsFor([m1, m2, m3], [10, 20, 21, 30, 99], (hwnd) => windows[hwnd] || 0)
  assert.deepEqual(
    found.map((entry) => entry.handle),
    [2, 3],
  )
})

test('hiding takes over the primary and secondary taskbars and widens every work area', () => {
  const m1 = monitor(1, rect(0, 0, 1920, 1080), rect(0, 0, 1920, 1032), true)
  const m2 = monitor(2, rect(1920, 0, 3840, 1080), rect(1920, 0, 3840, 1040))
  const m3 = monitor(3, rect(0, 1080, 1920, 2160), rect(0, 1080, 1920, 2112))
  const sys = fakeSystem({
    primary: 10,
    secondary: [20, 30],
    monitors: [m1, m2, m3],
    windows: { 10: 1, 20: 2, 30: 3 },
    flags: 3,
    workArea: m1.info.rcWork,
  })
  const secondaryTargets = [
    { monitor: m2, target: { ...m2.info.rcMonitor } },
    { monitor: m3, target: { ...m3.info.rcMonitor } },
  ]
  const ok = hideWith(
    sys,
    10,
    3,
    m1.info.rcWork,
    m1.info.rcMonitor,
    [20, 30],
    secondaryTargets,
  )
  assert.equal(ok, true)
  assert.deepEqual(sys.calls.setAppBarState, [[10, 2]])
  assert.deepEqual(sys.calls.hide, [10, 20, 30])
  assert.deepEqual(sys.calls.setWorkArea, [m1.info.rcMonitor, m2.info.rcMonitor, m3.info.rcMonitor])
  for (const hwnd of [10, 20, 30]) assert.equal(sys.visible(hwnd), false)
})

test('restore puts back every display work area and shows the taskbars again', () => {
  const m1 = monitor(1, rect(0, 0, 1920, 1080), rect(0, 0, 1920, 1080), true)
  const m2 = monitor(2, rect(1920, 0, 3840, 1080), rect(1920, 0, 3840, 1080))
  const m3 = monitor(3, rect(0, 1080, 1920, 2160), rect(0, 1080, 1920, 2160))
  const sys = fakeSystem({
    primary: 10,
    secondary: [20, 30],
    monitors: [m1, m2, m3],
    windows: { 10: 1, 20: 2, 30: 3 },
  })
  const state = {
    restoreTo: 1,
    restoreArea: rect(0, 0, 1920, 1032),
    restoreAreas: [rect(1920, 0, 3840, 1040), rect(0, 1080, 1920, 2112)],
  }
  restoreTaskbarStateWith(sys, state)
  assert.deepEqual(sys.calls.setWorkArea, [state.restoreArea, ...state.restoreAreas])
  assert.deepEqual(sys.calls.show, [10])
  assert.deepEqual(sys.calls.showSecondary, [20, 30])
  assert.deepEqual(sys.calls.setAppBarState, [[10, 1]])
  for (const hwnd of [10, 20, 30]) assert.equal(sys.visible(hwnd), true)
})

test('restore skips a saved work area when its display or taskbar is gone', () => {
  const m1 = monitor(1, rect(0, 0, 1920, 1080), rect(0, 0, 1920, 1080), true)
  const m2 = monitor(2, rect(1920, 0, 3840, 1080), rect(1920, 0, 3840, 1080))
  const m3 = monitor(3, rect(0, 1080, 1920, 2160), rect(0, 1080, 1920, 2160))
  const primaryWork = rect(0, 0, 1920, 1032)
  const secondaryWork = rect(1920, 0, 3840, 1040)
  const goneWork = rect(0, 1080, 1920, 2112)
  const state = {
    restoreTo: 1,
    restoreArea: primaryWork,
    restoreAreas: [secondaryWork, goneWork],
  }

  // The second display was unplugged during the run.
  const unplugged = fakeSystem({
    primary: 10,
    secondary: [20, 30],
    monitors: [m1, m2],
    windows: { 10: 1, 20: 2, 30: 3 },
  })
  restoreTaskbarStateWith(unplugged, state)
  assert.deepEqual(unplugged.calls.setWorkArea, [primaryWork, secondaryWork])

  // The secondary taskbar was removed during the run.
  const noTaskbar = fakeSystem({
    primary: 10,
    secondary: [],
    monitors: [m1, m2, m3],
    windows: { 10: 1 },
  })
  restoreTaskbarStateWith(noTaskbar, state)
  assert.deepEqual(noTaskbar.calls.setWorkArea, [primaryWork])
  assert.deepEqual(noTaskbar.calls.showSecondary, [])

  // Explorer's primary taskbar is gone; the secondary one still comes back.
  const noPrimary = fakeSystem({
    primary: 0,
    secondary: [20],
    monitors: [m1, m2],
    windows: { 20: 2 },
  })
  restoreTaskbarStateWith(noPrimary, { restoreTo: 1, restoreArea: primaryWork, restoreAreas: [secondaryWork] })
  assert.deepEqual(noPrimary.calls.setWorkArea, [secondaryWork])
  assert.deepEqual(noPrimary.calls.show, [])
  assert.deepEqual(noPrimary.calls.showSecondary, [20])
  assert.deepEqual(noPrimary.calls.setAppBarState, [])
})

test('a watchdog restores only the run it belongs to', (t) => {
  const file = path.join(tempDir(t), 'taskbar-state.json')
  const m1 = monitor(1, rect(0, 0, 1920, 1080), rect(0, 0, 1920, 1080), true)
  const state = { restoreTo: 2, restoreArea: rect(0, 0, 1920, 1032), restoreAreas: [], runId: 'run-a' }
  writeState(file, state)

  const other = fakeSystem({ primary: 10, monitors: [m1], windows: { 10: 1 } })
  assert.equal(restoreTaskbarIfRunWith(other, file, 'run-b'), false)
  assert.deepEqual(other.calls.setWorkArea, [])
  assert.equal(fs.existsSync(file), true)

  const own = fakeSystem({ primary: 10, monitors: [m1], windows: { 10: 1 } })
  assert.equal(restoreTaskbarIfRunWith(own, file, 'run-a'), true)
  assert.deepEqual(own.calls.setWorkArea, [state.restoreArea])
  assert.equal(fs.existsSync(file), false)

  // A marker from an old build has no run id and is left to the next start's recovery.
  writeState(file, { restoreTo: 2, restoreArea: rect(0, 0, 1920, 1032) })
  const old = fakeSystem({ primary: 10, monitors: [m1], windows: { 10: 1 } })
  assert.equal(restoreTaskbarIfRunWith(old, file, 'anything'), false)
  assert.equal(fs.existsSync(file), true)
})
