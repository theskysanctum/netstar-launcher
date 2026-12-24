'use strict'

const koffi = require('koffi')

// Windows Core Audio through COM, called directly with koffi. This is the same API NetStar Shell
// wraps; no PowerShell, .NET, or Windows Settings page is involved.
const AUDIO_GUID = koffi.struct('NETSTAR_AUDIO_GUID', {
  Data1: 'uint32',
  Data2: 'uint16',
  Data3: 'uint16',
  Data4: koffi.array('uint8', 8),
})
const PROPERTYKEY = koffi.struct('NETSTAR_AUDIO_PROPERTYKEY', { fmtid: AUDIO_GUID, pid: 'uint32' })
const PROPVARIANT = koffi.struct('NETSTAR_AUDIO_PROPVARIANT', {
  vt: 'uint16',
  w1: 'uint16',
  w2: 'uint16',
  w3: 'uint16',
  data: 'uint64',
  data2: 'uint64',
})

const CLSID_MMDeviceEnumerator = {
  Data1: 0xbcde0395,
  Data2: 0xe52f,
  Data3: 0x467c,
  Data4: [0x8e, 0x3d, 0xc4, 0x57, 0x92, 0x91, 0x69, 0x2e],
}
const IID_IMMDeviceEnumerator = {
  Data1: 0xa95664d2,
  Data2: 0x9614,
  Data3: 0x4f35,
  Data4: [0xa7, 0x46, 0xde, 0x8d, 0xb6, 0x36, 0x17, 0xe6],
}
const IID_IAudioEndpointVolume = {
  Data1: 0x5cdf2c82,
  Data2: 0x841e,
  Data3: 0x4546,
  Data4: [0x97, 0x22, 0x0c, 0xf7, 0x40, 0x78, 0x22, 0x9a],
}
const CLSID_CPolicyConfigClient = {
  Data1: 0x870af99c,
  Data2: 0x171d,
  Data3: 0x4f9e,
  Data4: [0xaf, 0x0d, 0xe6, 0x3d, 0xf4, 0x0c, 0x2b, 0xc9],
}
const IID_IPolicyConfig = {
  Data1: 0xf8679f50,
  Data2: 0x850a,
  Data3: 0x41cf,
  Data4: [0x9c, 0x72, 0x43, 0x0f, 0x29, 0x02, 0x90, 0xc8],
}
const PKEY_FRIENDLY_NAME = {
  fmtid: { Data1: 0xa45c254e, Data2: 0xdf1c, Data3: 0x4efd, Data4: [0x80, 0x20, 0x67, 0xd1, 0x46, 0xa8, 0x50, 0xe0] },
  pid: 14,
}

const ole32 = koffi.load('ole32.dll')
const CoInitializeEx = ole32.func('int32 CoInitializeEx(void *reserved, uint32 flags)')
const CoCreateInstance = ole32.func(
  'int32 CoCreateInstance(NETSTAR_AUDIO_GUID *clsid, void *outer, uint32 context, NETSTAR_AUDIO_GUID *iid, _Out_ void **out)',
)
const CoTaskMemFree = ole32.func('void CoTaskMemFree(void *ptr)')
const PropVariantClear = ole32.func('int32 PropVariantClear(NETSTAR_AUDIO_PROPVARIANT *value)')

const M = {
  release: koffi.proto('uint32 Release(void *self)'),
  enumEndpoints: koffi.proto('int32 EnumAudioEndpoints(void *self, int32 flow, uint32 state, _Out_ void **collection)'),
  getDefault: koffi.proto('int32 GetDefaultAudioEndpoint(void *self, int32 flow, int32 role, _Out_ void **device)'),
  getCount: koffi.proto('int32 GetCount(void *self, _Out_ uint32 *count)'),
  item: koffi.proto('int32 Item(void *self, uint32 index, _Out_ void **device)'),
  openStore: koffi.proto('int32 OpenPropertyStore(void *self, uint32 access, _Out_ void **store)'),
  getValue: koffi.proto('int32 GetValue(void *self, NETSTAR_AUDIO_PROPERTYKEY *key, NETSTAR_AUDIO_PROPVARIANT *value)'),
  getId: koffi.proto('int32 GetId(void *self, _Out_ void **id)'),
  activate: koffi.proto(
    'int32 Activate(void *self, NETSTAR_AUDIO_GUID *iid, uint32 context, void *params, _Out_ void **out)',
  ),
  getVolume: koffi.proto('int32 GetMasterVolumeLevelScalar(void *self, _Out_ float *level)'),
  setVolume: koffi.proto('int32 SetMasterVolumeLevelScalar(void *self, float level, void *context)'),
  getMute: koffi.proto('int32 GetMute(void *self, _Out_ int32 *mute)'),
  setMute: koffi.proto('int32 SetMute(void *self, int32 mute, void *context)'),
  setDefault: koffi.proto('int32 SetDefaultEndpoint(void *self, str16 id, int32 role)'),
}

let initialized = false
let initError = ''

function ensureCom() {
  if (initialized) return true
  // A negative result other than RPC_E_CHANGED_MODE means COM is not usable. RPC_E_CHANGED_MODE
  // only means another part of Electron already chose the other apartment model, which is fine.
  const result = CoInitializeEx(null, 0)
  initialized = result >= 0 || result === -2147417850
  if (!initialized) initError = `Core Audio could not initialize (0x${(result >>> 0).toString(16)}).`
  return initialized
}

function guid(value) {
  const ptr = koffi.alloc(AUDIO_GUID, 1)
  koffi.encode(ptr, AUDIO_GUID, { ...value, Data4: Uint8Array.from(value.Data4) })
  return ptr
}

function method(object, index, proto, ...args) {
  const vtable = koffi.decode(object, 'void *')
  const methods = koffi.decode(vtable, 'void *', 20)
  return koffi.call(methods[index], proto, object, ...args)
}

function release(object) {
  if (!object) return
  try {
    method(object, 2, M.release)
  } catch {
    // the COM object is already gone
  }
}

function enumerator() {
  const out = koffi.alloc('void *', 1)
  const hr = CoCreateInstance(guid(CLSID_MMDeviceEnumerator), null, 0x17, guid(IID_IMMDeviceEnumerator), out)
  if (hr < 0) throw new Error(`MMDeviceEnumerator 0x${(hr >>> 0).toString(16)}`)
  return koffi.decode(out, 'void *')
}

function deviceId(device) {
  const out = koffi.alloc('void *', 1)
  const hr = method(device, 5, M.getId, out)
  if (hr < 0) return ''
  const ptr = koffi.decode(out, 'void *')
  const id = koffi.decode.string16(ptr)
  CoTaskMemFree(ptr)
  return id
}

function friendlyName(device) {
  const out = koffi.alloc('void *', 1)
  if (method(device, 4, M.openStore, 0, out) < 0) return 'Unknown device'
  const store = koffi.decode(out, 'void *')
  const key = koffi.alloc(PROPERTYKEY, 1)
  koffi.encode(key, PROPERTYKEY, PKEY_FRIENDLY_NAME)
  const value = koffi.alloc(PROPVARIANT, 1)
  let name = 'Unknown device'
  try {
    if (method(store, 5, M.getValue, key, value) >= 0) {
      const prop = koffi.decode(value, PROPVARIANT)
      if (prop.vt === 31) name = koffi.decode.string16(koffi.decode(value, 8, 'void *'))
      PropVariantClear(value)
    }
  } finally {
    release(store)
  }
  return name
}

function defaultDevice(en, flow = 0) {
  const out = koffi.alloc('void *', 1)
  const hr = method(en, 4, M.getDefault, flow, 0, out)
  if (hr < 0) return null
  return koffi.decode(out, 'void *')
}

function enumerate(flow) {
  const en = enumerator()
  let defaultId = ''
  const defaultEndpoint = defaultDevice(en, flow)
  if (defaultEndpoint) {
    defaultId = deviceId(defaultEndpoint)
    release(defaultEndpoint)
  }
  const collectionOut = koffi.alloc('void *', 1)
  const listHr = method(en, 3, M.enumEndpoints, flow, 1, collectionOut)
  if (listHr < 0) {
    release(en)
    throw new Error(`EnumAudioEndpoints 0x${(listHr >>> 0).toString(16)}`)
  }
  const collection = koffi.decode(collectionOut, 'void *')
  const countPtr = koffi.alloc('uint32', 1)
  method(collection, 3, M.getCount, countPtr)
  const count = koffi.decode(countPtr, 'uint32')
  const devices = []
  for (let index = 0; index < count; index += 1) {
    const out = koffi.alloc('void *', 1)
    if (method(collection, 4, M.item, index, out) < 0) continue
    const device = koffi.decode(out, 'void *')
    const id = deviceId(device)
    devices.push({ id, name: friendlyName(device), default: id === defaultId })
    release(device)
  }
  release(collection)
  release(en)
  return devices
}

function endpointVolume(flow) {
  const en = enumerator()
  const device = defaultDevice(en, flow)
  if (!device) {
    release(en)
    throw new Error('No default audio endpoint.')
  }
  const out = koffi.alloc('void *', 1)
  const hr = method(device, 3, M.activate, guid(IID_IAudioEndpointVolume), 0x17, null, out)
  release(device)
  release(en)
  if (hr < 0) throw new Error(`IAudioEndpointVolume 0x${(hr >>> 0).toString(16)}`)
  return koffi.decode(out, 'void *')
}

function readLevel(flow) {
  const volume = endpointVolume(flow)
  const levelPtr = koffi.alloc('float', 1)
  const mutePtr = koffi.alloc('int32', 1)
  const levelHr = method(volume, 9, M.getVolume, levelPtr)
  const muteHr = method(volume, 15, M.getMute, mutePtr)
  const level = levelHr >= 0 ? koffi.decode(levelPtr, 'float') : 0
  const mute = muteHr >= 0 ? Boolean(koffi.decode(mutePtr, 'int32')) : false
  release(volume)
  return { level, mute }
}

// The data the bar's native volume control needs on its own; status() also enumerates every
// device, which is unnecessary for a two-second poll.
function level(flow = 0) {
  if (!ensureCom()) return { ok: false, error: initError, level: 0, mute: false }
  try {
    return { ok: true, ...readLevel(flow) }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error), level: 0, mute: false }
  }
}

function setDefault(flow, id) {
  if (!ensureCom()) return { ok: false, error: initError }
  const name = String(id || '')
  if (!name) return { ok: false, error: 'Choose a device first.' }
  try {
    const out = koffi.alloc('void *', 1)
    const hr = CoCreateInstance(guid(CLSID_CPolicyConfigClient), null, 0x17, guid(IID_IPolicyConfig), out)
    if (hr < 0) return { ok: false, error: 'Windows audio policy is unavailable.' }
    const policy = koffi.decode(out, 'void *')
    const results = [0, 1, 2].map((role) => method(policy, 13, M.setDefault, name, role))
    release(policy)
    return results.every((result) => result >= 0)
      ? { ok: true, status: status() }
      : { ok: false, error: 'Windows could not make that device the default.' }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

function setVolume(flow, value) {
  if (!ensureCom()) return { ok: false, error: initError }
  try {
    const volume = endpointVolume(flow)
    const hr = method(volume, 7, M.setVolume, Math.max(0, Math.min(1, Number(value) || 0)), null)
    release(volume)
    return hr >= 0 ? { ok: true } : { ok: false, error: 'Windows could not set the volume.' }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

function setMute(flow, value) {
  if (!ensureCom()) return { ok: false, error: initError }
  try {
    const volume = endpointVolume(flow)
    const hr = method(volume, 14, M.setMute, value ? 1 : 0, null)
    release(volume)
    return hr >= 0 ? { ok: true } : { ok: false, error: 'Windows could not change mute.' }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

function status() {
  if (!ensureCom()) return { ok: false, error: initError, output: { devices: [], level: 0, mute: false }, input: { devices: [], level: 0, mute: false } }
  try {
    const output = { devices: enumerate(0), ...readLevel(0) }
    const input = { devices: enumerate(1), ...readLevel(1) }
    return { ok: true, output, input }
  } catch (error) {
    return {
      ok: false,
      error: String((error && error.message) || error),
      output: { devices: [], level: 0, mute: false },
      input: { devices: [], level: 0, mute: false },
    }
  }
}

module.exports = { status, level, setDefault, setVolume, setMute }
