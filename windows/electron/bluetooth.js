'use strict'

const { execFile, spawn } = require('node:child_process')
const path = require('node:path')
const koffi = require('koffi')

// Classic Bluetooth device APIs from bthprops.cpl plus the native Radio Manager COM class. This
// is the same surface NetStar Shell uses; no PowerShell, .NET runtime or Settings page is involved.
const CLSID_BLUETOOTH_MEDIA_MANAGER = {
  Data1: 0xafd198ac,
  Data2: 0x5f30,
  Data3: 0x4e89,
  Data4: [0xa7, 0x89, 0x5d, 0xdf, 0x60, 0xa6, 0x93, 0x66],
}
const IID_IMEDIA_RADIO_MANAGER = {
  Data1: 0x6cfdcab5,
  Data2: 0xfc47,
  Data3: 0x42a5,
  Data4: [0x92, 0x41, 0x07, 0x4b, 0x58, 0x83, 0x0e, 0x73],
}
const IID_IRADIO_INSTANCE_COLLECTION = {
  Data1: 0xe5791fae,
  Data2: 0x5665,
  Data3: 0x4e0c,
  Data4: [0x95, 0xbe, 0x5f, 0xde, 0x31, 0x64, 0x41, 0x85],
}
const IID_IRADIO_INSTANCE = {
  Data1: 0x70aa1c9e,
  Data2: 0xf2b4,
  Data3: 0x4c61,
  Data4: [0x86, 0xd3, 0x6b, 0x9f, 0xb7, 0x5f, 0xd1, 0xa2],
}

const GUID = koffi.struct('NETSTAR_BT_GUID', {
  Data1: 'uint32',
  Data2: 'uint16',
  Data3: 'uint16',
  Data4: koffi.array('uint8', 8),
})
const SYSTEMTIME = koffi.struct('NETSTAR_BT_SYSTEMTIME', {
  wYear: 'uint16',
  wMonth: 'uint16',
  wDayOfWeek: 'uint16',
  wDay: 'uint16',
  wHour: 'uint16',
  wMinute: 'uint16',
  wSecond: 'uint16',
  wMilliseconds: 'uint16',
})
const BLUETOOTH_DEVICE_INFO = koffi.struct('NETSTAR_BLUETOOTH_DEVICE_INFO', {
  dwSize: 'uint32',
  Address: 'uint64',
  ulClassofDevice: 'uint32',
  fConnected: 'int32',
  fRemembered: 'int32',
  fAuthenticated: 'int32',
  stLastSeen: SYSTEMTIME,
  stLastUsed: SYSTEMTIME,
  szName: koffi.array('uint16', 248),
})
const BLUETOOTH_DEVICE_SEARCH_PARAMS = koffi.struct('NETSTAR_BLUETOOTH_DEVICE_SEARCH_PARAMS', {
  dwSize: 'uint32',
  fReturnAuthenticated: 'int32',
  fReturnRemembered: 'int32',
  fReturnUnknown: 'int32',
  fReturnConnected: 'int32',
  fIssueInquiry: 'int32',
  cTimeoutMultiplier: 'uint8',
  hRadio: 'void *',
})

const bth = koffi.load('bthprops.cpl')
const BluetoothFindFirstDevice = bth.func(
  'void *BluetoothFindFirstDevice(NETSTAR_BLUETOOTH_DEVICE_SEARCH_PARAMS *params, NETSTAR_BLUETOOTH_DEVICE_INFO *info)',
)
const BluetoothFindNextDevice = bth.func(
  'int32 BluetoothFindNextDevice(void *handle, NETSTAR_BLUETOOTH_DEVICE_INFO *info)',
)
const BluetoothFindDeviceClose = bth.func('int32 BluetoothFindDeviceClose(void *handle)')
const BluetoothRemoveDevice = bth.func('uint32 BluetoothRemoveDevice(uint64 *address)')
const PAIR_WORKER = path.join(__dirname, 'bluetooth-pair-worker.js')

const ole32 = koffi.load('ole32.dll')
const CoInitializeEx = ole32.func('int32 CoInitializeEx(void *reserved, uint32 flags)')
const CoCreateInstance = ole32.func(
  'int32 CoCreateInstance(NETSTAR_BT_GUID *clsid, void *outer, uint32 context, NETSTAR_BT_GUID *iid, _Out_ void **out)',
)

// The radio states IRadioInstance reports, which are DEVICE_RADIO_STATE values: 0 is on, 1 is off
// by a programmatic switch, and 2, 3 and 6 mean the hardware itself is off (the radio switch or
// airplane mode), which software cannot undo. 4 is on but uncontrollable, so it still counts as on.
const RADIO_ON = 0
const RADIO_SW_OFF = 1
const RADIO_HW_ON_UNCONTROLLABLE = 4
const RADIO_HW_OFF = new Set([2, 3, 6])

const P = {
  release: koffi.proto('uint32 NetStarBtRelease(void *self)'),
  getInstances: koffi.proto('int32 NetStarBtGetRadioInstances(void *self, void *out)'),
  getCount: koffi.proto('int32 NetStarBtGetCount(void *self, void *out)'),
  getAt: koffi.proto('int32 NetStarBtGetAt(void *self, uint32 index, void *out)'),
  getState: koffi.proto('int32 NetStarBtGetRadioState(void *self, void *out)'),
  setState: koffi.proto('int32 NetStarBtSetRadioState(void *self, int32 state, uint32 timeout)'),
}

let initialized = false
let initError = ''
let cached = null
let cachedAt = 0

function ensureCom() {
  if (initialized) return true
  const result = CoInitializeEx(null, 0)
  initialized = result >= 0 || result === -2147417850
  if (!initialized) initError = `Bluetooth radio could not initialize (0x${(result >>> 0).toString(16)}).`
  return initialized
}

function guid(value) {
  const ptr = koffi.alloc(GUID, 1)
  koffi.encode(ptr, GUID, { ...value, Data4: Uint8Array.from(value.Data4) })
  return ptr
}

function vtable(object) {
  const ptr = koffi.decode(object, 'void *')
  return koffi.decode(ptr, 'void *', 20)
}

function method(object, index, proto, ...args) {
  return koffi.call(vtable(object)[index], proto, object, ...args)
}

function release(object) {
  if (!object) return
  try {
    method(object, 2, P.release)
  } catch {
    // already released
  }
}

function wide(value) {
  const parts = Array.from(value || [])
  const end = parts.findIndex((char) => char === 0)
  return parts
    .slice(0, end < 0 ? parts.length : end)
    .map((char) => String.fromCharCode(Number(char)))
    .join('')
}

function radioState() {
  if (!ensureCom()) return { available: false, on: false, state: 0, error: initError }
  const managerOut = koffi.alloc('void *', 1)
  const hr = CoCreateInstance(
    guid(CLSID_BLUETOOTH_MEDIA_MANAGER),
    null,
    0x17,
    guid(IID_IMEDIA_RADIO_MANAGER),
    managerOut,
  )
  if (hr < 0) {
    const code = (hr >>> 0).toString(16)
    return {
      available: false,
      on: false,
      state: 0,
      error: `Bluetooth radio manager is unavailable (0x${code}).`,
    }
  }
  const manager = koffi.decode(managerOut, 'void *')
  const collectionOut = koffi.alloc('void *', 1)
  if (method(manager, 3, P.getInstances, collectionOut) < 0) {
    release(manager)
    return { available: false, on: false, state: 0, error: 'Bluetooth radio could not be queried.' }
  }
  const collection = koffi.decode(collectionOut, 'void *')
  const countPtr = koffi.alloc('uint32', 1)
  method(collection, 3, P.getCount, countPtr)
  const count = koffi.decode(countPtr, 'uint32')
  let state = 0
  for (let index = 0; index < count; index += 1) {
    const instanceOut = koffi.alloc('void *', 1)
    if (method(collection, 4, P.getAt, index, instanceOut) < 0) continue
    const instance = koffi.decode(instanceOut, 'void *')
    const statePtr = koffi.alloc('int32', 1)
    if (method(instance, 6, P.getState, statePtr) >= 0) state = koffi.decode(statePtr, 'int32')
    release(instance)
    break
  }
  release(collection)
  release(manager)
  return {
    available: count > 0,
    on: state === RADIO_ON || state === RADIO_HW_ON_UNCONTROLLABLE,
    state,
    disabled: RADIO_HW_OFF.has(state),
    error: count > 0 ? '' : 'No Bluetooth radio found.',
  }
}

// Async because the caller is handed the state after the switch, not the promise of one: over IPC
// a promise cannot be cloned, so the panel would get no status at all and leave the switch stale.
async function setRadio(on) {
  if (!ensureCom()) return { ok: false, error: initError }
  const target = on ? RADIO_ON : RADIO_SW_OFF
  const managerOut = koffi.alloc('void *', 1)
  const hr = CoCreateInstance(
    guid(CLSID_BLUETOOTH_MEDIA_MANAGER),
    null,
    0x17,
    guid(IID_IMEDIA_RADIO_MANAGER),
    managerOut,
  )
  if (hr < 0) return { ok: false, error: 'Bluetooth radio manager is unavailable.' }
  const manager = koffi.decode(managerOut, 'void *')
  const collectionOut = koffi.alloc('void *', 1)
  if (method(manager, 3, P.getInstances, collectionOut) < 0) {
    release(manager)
    return { ok: false, error: 'Bluetooth radio could not be queried.' }
  }
  const collection = koffi.decode(collectionOut, 'void *')
  const countPtr = koffi.alloc('uint32', 1)
  method(collection, 3, P.getCount, countPtr)
  const count = koffi.decode(countPtr, 'uint32')
  let result = -1
  for (let index = 0; index < count; index += 1) {
    const instanceOut = koffi.alloc('void *', 1)
    if (method(collection, 4, P.getAt, index, instanceOut) < 0) continue
    const instance = koffi.decode(instanceOut, 'void *')
    result = method(instance, 7, P.setState, target, 5)
    release(instance)
    if (result >= 0) break
  }
  release(collection)
  release(manager)
  if (result < 0) {
    const now = radioState()
    const error = now.disabled
      ? 'Bluetooth is switched off by a hardware switch or airplane mode, so Windows will not turn it on.'
      : `Windows rejected the Bluetooth radio change (0x${(result >>> 0).toString(16)}).`
    return { ok: false, error, status: await status(true) }
  }
  cached = null
  return { ok: true, status: await status(true) }
}

function run(file, args, timeout = 5000) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { windowsHide: true, timeout, maxBuffer: 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: error ? String(error.message || error) : '',
        })
      },
    )
  })
}

function deviceId(address) {
  return Number(address).toString(16).toUpperCase().padStart(12, '0')
}

function findDevices(discovery) {
  const params = koffi.alloc(BLUETOOTH_DEVICE_SEARCH_PARAMS, 1)
  koffi.encode(params, BLUETOOTH_DEVICE_SEARCH_PARAMS, {
    dwSize: koffi.sizeof(BLUETOOTH_DEVICE_SEARCH_PARAMS),
    fReturnAuthenticated: discovery ? 0 : 1,
    fReturnRemembered: discovery ? 0 : 1,
    fReturnUnknown: discovery ? 1 : 0,
    fReturnConnected: discovery ? 0 : 1,
    fIssueInquiry: discovery ? 1 : 0,
    cTimeoutMultiplier: discovery ? 2 : 0,
    hRadio: null,
  })
  const info = koffi.alloc(BLUETOOTH_DEVICE_INFO, 1)
  koffi.encode(info, BLUETOOTH_DEVICE_INFO, { dwSize: koffi.sizeof(BLUETOOTH_DEVICE_INFO) })
  const handle = BluetoothFindFirstDevice(params, info)
  if (!handle) return []
  const devices = []
  try {
    do {
      const device = koffi.decode(info, BLUETOOTH_DEVICE_INFO)
      const name = wide(device.szName).trim()
      if (name) {
        devices.push({
          id: deviceId(device.Address),
          name,
          connected: Boolean(device.fConnected),
          remembered: Boolean(device.fRemembered),
          authenticated: Boolean(device.fAuthenticated),
        })
      }
      koffi.encode(info, BLUETOOTH_DEVICE_INFO, { dwSize: koffi.sizeof(BLUETOOTH_DEVICE_INFO) })
    } while (BluetoothFindNextDevice(handle, info))
  } finally {
    BluetoothFindDeviceClose(handle)
  }
  return devices
}

async function service() {
  const result = await run('sc.exe', ['query', 'bthserv'])
  if (!result.ok) return { available: false, running: false, state: 'unavailable' }
  const match = /STATE\s*:\s*\d+\s+([A-Z_]+)/i.exec(result.stdout)
  const state = match ? match[1].toLowerCase() : 'unknown'
  return { available: true, running: state === 'running', state }
}

async function status(force = false) {
  const now = Date.now()
  if (!force && cached && now - cachedAt < 2500) return cached
  const [radio, serviceState] = await Promise.all([Promise.resolve(radioState()), service()])
  // The classic radio handle can only be opened once the radio is on — BluetoothFindFirstRadio
  // answers ERROR_NO_MORE_ITEMS while it is off — so it cannot decide whether this PC has
  // Bluetooth, or the switch could never be turned on. A radio instance from the COM manager can.
  const devices = radio.on ? findDevices(false) : []
  cached = { ...radio, service: serviceState, devices }
  cachedAt = now
  return cached
}

async function discover() {
  const current = await status(true)
  if (!current.on) return { ok: false, devices: [], error: 'Turn Bluetooth on first.', status: current }
  const devices = findDevices(true)
  return { ok: true, devices, status: await status(true) }
}

async function pair(id) {
  const text = String(id || '').trim().replace(/[^0-9a-f]/gi, '')
  if (!/^[0-9a-f]{12}$/i.test(text)) return { ok: false, error: 'That Bluetooth device is invalid.' }
  const current = await status(true)
  if (!current.on) return { ok: false, error: 'Turn Bluetooth on first.' }
  // BluetoothAuthenticateDevice blocks until Windows' own wizard closes. Run it in a child so
  // the launcher, bar and controller loop stay responsive while the prompt is up.
  const result = await new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (payload) => {
      if (settled) return
      settled = true
      resolve(payload)
    }
    const child = spawn(process.execPath, [PAIR_WORKER, text], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) => finish({ ok: false, error: String((error && error.message) || error) }))
    child.on('close', () => {
      const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop()
      if (!line) return finish({ ok: false, error: stderr.trim() || 'The Bluetooth pairing process ended.' })
      try {
        finish(JSON.parse(line))
      } catch {
        finish({ ok: false, error: stderr.trim() || 'The Bluetooth pairing process returned no result.' })
      }
    })
  })
  cached = null
  return result.ok
    ? { ok: true, status: await status(true) }
    : { ...result, status: await status(true) }
}

async function unpair(id) {
  const text = String(id || '').trim().replace(/[^0-9a-f]/gi, '')
  if (!/^[0-9a-f]{12}$/i.test(text)) return { ok: false, error: 'That Bluetooth device is invalid.' }
  const address = koffi.alloc('uint64', 1)
  koffi.encode(address, 'uint64', BigInt(`0x${text}`))
  const result = BluetoothRemoveDevice(address)
  cached = null
  return result === 0
    ? { ok: true, status: await status(true) }
    : { ok: false, error: `Windows could not remove that device (${result}).`, status: await status(true) }
}

module.exports = { status, setRadio, discover, pair, unpair, radioState, findDevices }
