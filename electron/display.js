'use strict'

const koffi = require('koffi')

// Windows display modes through user32, the same Win32 surface NetStar Shell uses. No .NET and no
// Settings page: the panels call these directly.
const DEVMODE = koffi.struct('NETSTAR_DEVMODE', {
  dmDeviceName: koffi.array('uint16', 32),
  dmSpecVersion: 'uint16',
  dmDriverVersion: 'uint16',
  dmSize: 'uint16',
  dmDriverExtra: 'uint16',
  dmFields: 'uint32',
  dmPositionX: 'int32',
  dmPositionY: 'int32',
  dmDisplayOrientation: 'uint32',
  dmDisplayFixedOutput: 'uint32',
  dmColor: 'int16',
  dmDuplex: 'int16',
  dmYResolution: 'int16',
  dmTTOption: 'int16',
  dmCollate: 'int16',
  dmFormName: koffi.array('uint16', 32),
  dmLogPixels: 'uint16',
  dmBitsPerPel: 'uint32',
  dmPelsWidth: 'uint32',
  dmPelsHeight: 'uint32',
  dmDisplayFlags: 'uint32',
  dmDisplayFrequency: 'uint32',
  dmICMMethod: 'uint32',
  dmICMIntent: 'uint32',
  dmMediaType: 'uint32',
  dmDitherType: 'uint32',
  dmReserved1: 'uint32',
  dmReserved2: 'uint32',
  dmPanningWidth: 'uint32',
  dmPanningHeight: 'uint32',
})

const DISPLAY_DEVICE = koffi.struct('NETSTAR_DISPLAY_DEVICE', {
  cb: 'uint32',
  DeviceName: koffi.array('uint16', 32),
  DeviceString: koffi.array('uint16', 128),
  StateFlags: 'uint32',
  DeviceID: koffi.array('uint16', 128),
  DeviceKey: koffi.array('uint16', 128),
})

const user32 = koffi.load('user32.dll')
const EnumDisplayDevices = user32.func(
  'int32 EnumDisplayDevicesW(str16 device, uint32 number, _Out_ NETSTAR_DISPLAY_DEVICE *info, uint32 flags)',
)
const EnumDisplaySettings = user32.func(
  'int32 EnumDisplaySettingsW(str16 device, int32 mode, _Out_ NETSTAR_DEVMODE *modeInfo)',
)
const ChangeDisplaySettingsEx = user32.func(
  'int32 ChangeDisplaySettingsExW(str16 device, NETSTAR_DEVMODE *modeInfo, uint64 hwnd, uint32 flags, void *param)',
)

const ENUM_CURRENT_SETTINGS = -1
const CDS_UPDATEREGISTRY = 0x00000001
const CDS_NORESET = 0x00000004
const DM_POSITION = 0x00000020
const DM_PELSWIDTH = 0x00080000
const DM_PELSHEIGHT = 0x00100000
const DM_DISPLAYFREQUENCY = 0x00400000
const DISPLAY_DEVICE_ATTACHED_TO_DESKTOP = 0x00000001
const DISPLAY_DEVICE_PRIMARY_DEVICE = 0x00000004

// Brightness is read and written through the native WMI provider on internal panels. WMI is a
// COM API here, not .NET: WmiMonitorBrightness reports the panel's current level and
// WmiMonitorBrightnessMethods/WmiSetBrightness changes it. External monitors fall back to the
// Dxva2 physical-monitor API, which uses DDC/CI.
const WMI_GUID = koffi.struct('NETSTAR_DISPLAY_WMI_GUID', {
  Data1: 'uint32',
  Data2: 'uint16',
  Data3: 'uint16',
  Data4: koffi.array('uint8', 8),
})
const WMI_VARIANT = koffi.struct('NETSTAR_DISPLAY_WMI_VARIANT', {
  vt: 'uint16',
  w1: 'uint16',
  w2: 'uint16',
  w3: 'uint16',
  data: 'uint64',
  data2: 'uint64',
})
const CLSID_WBEM_LOCATOR = {
  Data1: 0x4590f811,
  Data2: 0x1d3a,
  Data3: 0x11d0,
  Data4: [0x89, 0x1f, 0x00, 0xaa, 0x00, 0x4b, 0x2e, 0x24],
}
const IID_IWBEM_LOCATOR = {
  Data1: 0xdc12a687,
  Data2: 0x737f,
  Data3: 0x11cf,
  Data4: [0x88, 0x4d, 0x00, 0xaa, 0x00, 0x4b, 0x2e, 0x24],
}
const ole32 = koffi.load('ole32.dll')
const oleaut32 = koffi.load('oleaut32.dll')
const CoInitializeEx = ole32.func('int32 CoInitializeEx(void *reserved, uint32 flags)')
const CoInitializeSecurity = ole32.func(
  'int32 CoInitializeSecurity(void *descriptor, int32 count, void *authn, void *authz, uint32 authnLevel, uint32 impLevel, void *authInfo, uint32 capabilities, void *reserved)',
)
const CoSetProxyBlanket = ole32.func(
  'int32 CoSetProxyBlanket(void *proxy, uint32 authn, uint32 authz, void *principal, uint32 authnLevel, uint32 impLevel, void *authInfo, uint32 capabilities)',
)
const CoCreateInstance = ole32.func(
  'int32 CoCreateInstance(NETSTAR_DISPLAY_WMI_GUID *clsid, void *outer, uint32 context, NETSTAR_DISPLAY_WMI_GUID *iid, _Out_ void **out)',
)
const SysAllocString = oleaut32.func('void *SysAllocString(str16 value)')
const SysFreeString = oleaut32.func('void SysFreeString(void *value)')
const VariantClear = oleaut32.func('int32 VariantClear(NETSTAR_DISPLAY_WMI_VARIANT *value)')

const WMI = {
  release: koffi.proto('uint32 NetStarDisplayWmiRelease(void *self)'),
  connect: koffi.proto(
    'int32 NetStarDisplayWmiConnect(void *self, void *resource, void *user, void *password, void *locale, int32 flags, void *authority, void *ctx, _Out_ void **services)',
  ),
  execQuery: koffi.proto(
    'int32 NetStarDisplayWmiExecQuery(void *self, void *language, void *query, int32 flags, void *ctx, _Out_ void **enumerator)',
  ),
  next: koffi.proto(
    'int32 NetStarDisplayWmiNext(void *self, int32 timeout, uint32 count, _Out_ void **objects, _Out_ uint32 *returned)',
  ),
  get: koffi.proto(
    'int32 NetStarDisplayWmiGet(void *self, str16 name, int32 flags, NETSTAR_DISPLAY_WMI_VARIANT *value, void *type, void *flavor)',
  ),
  put: koffi.proto(
    'int32 NetStarDisplayWmiPut(void *self, str16 name, int32 flags, NETSTAR_DISPLAY_WMI_VARIANT *value, int32 type)',
  ),
  getObject: koffi.proto(
    'int32 NetStarDisplayWmiGetObject(void *self, void *path, int32 flags, void *ctx, _Out_ void **object, void *callResult)',
  ),
  getMethod: koffi.proto(
    'int32 NetStarDisplayWmiGetMethod(void *self, str16 name, int32 flags, _Out_ void **inSignature, _Out_ void **outSignature)',
  ),
  spawn: koffi.proto('int32 NetStarDisplayWmiSpawn(void *self, int32 flags, _Out_ void **instance)'),
  execMethod: koffi.proto(
    'int32 NetStarDisplayWmiExecMethod(void *self, void *path, void *method, int32 flags, void *ctx, void *inParams, _Out_ void **outParams, void *callResult)',
  ),
}

let wmiReady = false
let wmiServices = null

function wmiGuid(value) {
  const pointer = koffi.alloc(WMI_GUID, 1)
  koffi.encode(pointer, WMI_GUID, { ...value, Data4: Uint8Array.from(value.Data4) })
  return pointer
}

function wmiVtable(object) {
  const pointer = koffi.decode(object, 'void *')
  return koffi.decode(pointer, 'void *', 30)
}

function wmiMethod(object, index, proto, ...args) {
  return koffi.call(wmiVtable(object)[index], proto, object, ...args)
}

function wmiRelease(object) {
  if (!object) return
  try {
    wmiMethod(object, 2, WMI.release)
  } catch {
    // already released
  }
}

function wmiBstr(value) {
  return SysAllocString(value)
}

function ensureWmi() {
  if (wmiReady) return Boolean(wmiServices)
  wmiReady = true
  const initialized = CoInitializeEx(null, 0)
  // A different apartment model selected elsewhere in Electron is fine; only a real COM failure
  // means the WMI path cannot be used.
  if (initialized < 0 && initialized !== -2147417850) return false
  // CoInitializeSecurity can only be set once per process. A late call means another module won
  // that race; the proxy blanket below is the part WMI actually needs.
  CoInitializeSecurity(null, -1, null, null, 0, 3, null, 0, null)
  try {
    const locatorOut = koffi.alloc('void *', 1)
    const hr = CoCreateInstance(wmiGuid(CLSID_WBEM_LOCATOR), null, 0x17, wmiGuid(IID_IWBEM_LOCATOR), locatorOut)
    if (hr < 0) return false
    const locator = koffi.decode(locatorOut, 'void *')
    const resource = wmiBstr('ROOT\\WMI')
    const servicesOut = koffi.alloc('void *', 1)
    const connectHr = wmiMethod(locator, 3, WMI.connect, resource, null, null, null, 0, null, null, servicesOut)
    SysFreeString(resource)
    wmiRelease(locator)
    if (connectHr < 0) return false
    wmiServices = koffi.decode(servicesOut, 'void *')
    CoSetProxyBlanket(wmiServices, 10, 0, null, 3, 3, null, 0)
    return true
  } catch {
    wmiServices = null
    return false
  }
}

function wmiQuery(query) {
  if (!ensureWmi()) return []
  const language = wmiBstr('WQL')
  const text = wmiBstr(query)
  const enumOut = koffi.alloc('void *', 1)
  const hr = wmiMethod(wmiServices, 20, WMI.execQuery, language, text, 0x30, null, enumOut)
  SysFreeString(language)
  SysFreeString(text)
  if (hr < 0) return []
  const enumerator = koffi.decode(enumOut, 'void *')
  const result = []
  try {
    for (;;) {
      const objectOut = koffi.alloc('void *', 1)
      const returned = koffi.alloc('uint32', 1)
      const nextHr = wmiMethod(enumerator, 4, WMI.next, -1, 1, objectOut, returned)
      if (nextHr < 0 || !koffi.decode(returned, 'uint32')) break
      result.push(koffi.decode(objectOut, 'void *'))
    }
  } finally {
    wmiRelease(enumerator)
  }
  return result
}

function wmiProperty(object, name) {
  const value = koffi.alloc(WMI_VARIANT, 1)
  try {
    if (wmiMethod(object, 4, WMI.get, name, 0, value, null, null) < 0) return null
    const variant = koffi.decode(value, WMI_VARIANT)
    if (variant.vt === 8) return koffi.decode.string16(koffi.decode(value, 8, 'void *'))
    if (variant.vt === 1 || variant.vt === 0) return null
    return koffi.decode(value, 8, 'uint32')
  } finally {
    VariantClear(value)
  }
}

function wmiBrightness() {
  const objects = wmiQuery('SELECT * FROM WmiMonitorBrightness')
  if (!objects.length) return null
  const value = wmiProperty(objects[0], 'CurrentBrightness')
  for (const object of objects) wmiRelease(object)
  if (value === null || value === undefined) return null
  return { supported: true, percent: Math.max(0, Math.min(100, Number(value))), source: 'wmi' }
}

function wmiSetBrightness(percent) {
  const objects = wmiQuery('SELECT * FROM WmiMonitorBrightnessMethods')
  if (!objects.length) return false
  const instance = objects[0]
  const path = wmiProperty(instance, '__PATH')
  if (!path) {
    for (const object of objects) wmiRelease(object)
    return false
  }
  let klass = null
  let inSignature = null
  let outSignature = null
  let params = null
  let outParams = null
  try {
    const classOut = koffi.alloc('void *', 1)
    const classPath = wmiBstr('WmiMonitorBrightnessMethods')
    const classHr = wmiMethod(wmiServices, 6, WMI.getObject, classPath, 0, null, classOut, null)
    SysFreeString(classPath)
    if (classHr < 0) return false
    klass = koffi.decode(classOut, 'void *')
    const inOut = koffi.alloc('void *', 1)
    const outOut = koffi.alloc('void *', 1)
    if (wmiMethod(klass, 19, WMI.getMethod, 'WmiSetBrightness', 0, inOut, outOut) < 0) return false
    inSignature = koffi.decode(inOut, 'void *')
    outSignature = koffi.decode(outOut, 'void *')
    const paramsOut = koffi.alloc('void *', 1)
    if (wmiMethod(inSignature, 15, WMI.spawn, 0, paramsOut) < 0) return false
    params = koffi.decode(paramsOut, 'void *')
    const timeout = koffi.alloc(WMI_VARIANT, 1)
    koffi.encode(timeout, WMI_VARIANT, { vt: 3, data: 5 })
    if (wmiMethod(params, 5, WMI.put, 'Timeout', 0, timeout, 19) < 0) return false
    const level = koffi.alloc(WMI_VARIANT, 1)
    koffi.encode(level, WMI_VARIANT, { vt: 17, data: percent })
    if (wmiMethod(params, 5, WMI.put, 'Brightness', 0, level, 17) < 0) return false
    const pathText = wmiBstr(path)
    const methodText = wmiBstr('WmiSetBrightness')
    const resultOut = koffi.alloc('void *', 1)
    const hr = wmiMethod(wmiServices, 24, WMI.execMethod, pathText, methodText, 0, null, params, resultOut, null)
    SysFreeString(pathText)
    SysFreeString(methodText)
    if (hr < 0) return false
    outParams = koffi.decode(resultOut, 'void *')
    return true
  } catch {
    return false
  } finally {
    if (outParams) wmiRelease(outParams)
    if (params) wmiRelease(params)
    if (inSignature) wmiRelease(inSignature)
    if (outSignature) wmiRelease(outSignature)
    if (klass) wmiRelease(klass)
    for (const object of objects) wmiRelease(object)
  }
}

const PHYSICAL_MONITOR = koffi.struct('NETSTAR_DISPLAY_PHYSICAL_MONITOR', {
  hPhysicalMonitor: 'uint64',
  szPhysicalMonitorDescription: koffi.array('uint16', 128),
})
const dxva2 = koffi.load('dxva2.dll')
const MonitorFromWindow = user32.func('uint64 MonitorFromWindow(uint64 hwnd, uint32 flags)')
const GetNumberOfPhysicalMonitorsFromHMONITOR = dxva2.func(
  'int32 GetNumberOfPhysicalMonitorsFromHMONITOR(uint64 monitor, _Out_ uint32 *count)',
)
const GetPhysicalMonitorsFromHMONITOR = dxva2.func(
  'int32 GetPhysicalMonitorsFromHMONITOR(uint64 monitor, uint32 count, _Out_ NETSTAR_DISPLAY_PHYSICAL_MONITOR *monitors)',
)
const GetMonitorBrightness = dxva2.func(
  'int32 GetMonitorBrightness(uint64 monitor, _Out_ uint32 *minimum, _Out_ uint32 *current, _Out_ uint32 *maximum)',
)
const SetMonitorBrightness = dxva2.func('int32 SetMonitorBrightness(uint64 monitor, uint32 value)')
const DestroyPhysicalMonitors = dxva2.func(
  'int32 DestroyPhysicalMonitors(uint32 count, NETSTAR_DISPLAY_PHYSICAL_MONITOR *monitors)',
)

function dxva2Physical() {
  const monitor = MonitorFromWindow(0n, 1)
  if (!monitor) return null
  const countPtr = koffi.alloc('uint32', 1)
  if (!GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, countPtr)) return null
  const count = koffi.decode(countPtr, 'uint32')
  if (!count) return null
  const monitors = koffi.alloc(PHYSICAL_MONITOR, count)
  if (!GetPhysicalMonitorsFromHMONITOR(monitor, count, monitors)) return null
  const handle = koffi.decode(monitors, PHYSICAL_MONITOR).hPhysicalMonitor
  const minimum = koffi.alloc('uint32', 1)
  const current = koffi.alloc('uint32', 1)
  const maximum = koffi.alloc('uint32', 1)
  if (!handle || !GetMonitorBrightness(handle, minimum, current, maximum)) {
    if (handle) DestroyPhysicalMonitors(count, monitors)
    return null
  }
  return {
    count,
    monitors,
    handle,
    minimum: Number(koffi.decode(minimum, 'uint32')),
    current: Number(koffi.decode(current, 'uint32')),
    maximum: Number(koffi.decode(maximum, 'uint32')),
  }
}

function dxva2Brightness() {
  const state = dxva2Physical()
  if (!state) return null
  try {
    if (state.maximum <= state.minimum) return null
    return {
      supported: true,
      percent: Math.round(((state.current - state.minimum) / (state.maximum - state.minimum)) * 100),
      source: 'dxva2',
      minimum: state.minimum,
      maximum: state.maximum,
    }
  } finally {
    DestroyPhysicalMonitors(state.count, state.monitors)
  }
}

function dxva2SetBrightness(percent) {
  const state = dxva2Physical()
  if (!state) return false
  try {
    if (state.maximum <= state.minimum) return false
    const value = Math.round(state.minimum + ((state.maximum - state.minimum) * percent) / 100)
    return Boolean(SetMonitorBrightness(state.handle, value))
  } finally {
    DestroyPhysicalMonitors(state.count, state.monitors)
  }
}

function brightness() {
  try {
    const internal = wmiBrightness()
    if (internal) return internal
    const external = dxva2Brightness()
    if (external) return external
    return { supported: false, percent: null, source: '', error: 'This display does not expose a brightness control.' }
  } catch (error) {
    return { supported: false, percent: null, source: '', error: String((error && error.message) || error) }
  }
}

function setBrightness(value) {
  const percent = Math.max(0, Math.min(100, Math.round(Number(value))))
  if (!Number.isFinite(percent)) return { ok: false, error: 'Choose a brightness level first.' }
  try {
    if (wmiBrightness()) {
      if (!wmiSetBrightness(percent)) return { ok: false, error: 'Windows could not change this panel’s brightness.' }
    } else if (!dxva2SetBrightness(percent)) {
      return { ok: false, error: 'This display does not expose a brightness control.' }
    }
    return { ok: true, brightness: brightness() }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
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

function currentMode(deviceName) {
  const mode = koffi.alloc(DEVMODE, 1)
  koffi.encode(mode, DEVMODE, { dmSize: koffi.sizeof(DEVMODE) })
  if (!EnumDisplaySettings(deviceName, ENUM_CURRENT_SETTINGS, mode)) return null
  return koffi.decode(mode, DEVMODE)
}

function monitorName(adapterName, fallback) {
  const monitor = koffi.alloc(DISPLAY_DEVICE, 1)
  koffi.encode(monitor, DISPLAY_DEVICE, { cb: koffi.sizeof(DISPLAY_DEVICE) })
  if (!EnumDisplayDevices(adapterName, 0, monitor, 0)) return fallback
  const info = koffi.decode(monitor, DISPLAY_DEVICE)
  return wide(info.DeviceString) || fallback
}

function monitors() {
  const result = []
  for (let index = 0; index < 16; index += 1) {
    const device = koffi.alloc(DISPLAY_DEVICE, 1)
    koffi.encode(device, DISPLAY_DEVICE, { cb: koffi.sizeof(DISPLAY_DEVICE) })
    if (!EnumDisplayDevices(null, index, device, 0)) break
    const info = koffi.decode(device, DISPLAY_DEVICE)
    if (!(info.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP)) continue
    const name = wide(info.DeviceName)
    const mode = currentMode(name)
    if (!mode) continue
    result.push({
      deviceName: name,
      name: monitorName(name, wide(info.DeviceString) || name),
      primary: Boolean(info.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE),
      width: mode.dmPelsWidth,
      height: mode.dmPelsHeight,
      refresh: mode.dmDisplayFrequency,
      bits: mode.dmBitsPerPel,
      x: mode.dmPositionX,
      y: mode.dmPositionY,
    })
  }
  return result
}

function modes(deviceName) {
  const seen = new Set()
  const result = []
  for (let index = 0; index < 1000; index += 1) {
    const mode = koffi.alloc(DEVMODE, 1)
    koffi.encode(mode, DEVMODE, { dmSize: koffi.sizeof(DEVMODE) })
    if (!EnumDisplaySettings(deviceName, index, mode)) break
    const info = koffi.decode(mode, DEVMODE)
    if (!info.dmPelsWidth || !info.dmPelsHeight) continue
    const refresh = info.dmDisplayFrequency || 0
    const key = `${info.dmPelsWidth}x${info.dmPelsHeight}@${refresh}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ width: info.dmPelsWidth, height: info.dmPelsHeight, refresh, bits: info.dmBitsPerPel })
  }
  return result.sort((a, b) => b.width * b.height - a.width * a.height || b.refresh - a.refresh)
}

function setResolution(deviceName, width, height, refresh) {
  const targetWidth = Number(width)
  const targetHeight = Number(height)
  const targetRefresh = Number(refresh) || 0
  if (!deviceName || !targetWidth || !targetHeight) return { ok: false, error: 'Choose a resolution first.' }
  const supported = modes(deviceName).some(
    (mode) => mode.width === targetWidth && mode.height === targetHeight && (!targetRefresh || mode.refresh === targetRefresh),
  )
  if (!supported) return { ok: false, error: 'That resolution is not supported by this display.' }

  const mode = koffi.alloc(DEVMODE, 1)
  koffi.encode(mode, DEVMODE, { dmSize: koffi.sizeof(DEVMODE) })
  if (!EnumDisplaySettings(deviceName, ENUM_CURRENT_SETTINGS, mode)) {
    return { ok: false, error: 'Windows could not read the current display mode.' }
  }
  const info = koffi.decode(mode, DEVMODE)
  const next = {
    ...info,
    dmPelsWidth: targetWidth,
    dmPelsHeight: targetHeight,
    dmDisplayFrequency: targetRefresh || info.dmDisplayFrequency,
    dmFields: DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY,
  }
  koffi.encode(mode, DEVMODE, next)
  const result = ChangeDisplaySettingsEx(deviceName, mode, 0n, CDS_UPDATEREGISTRY, null)
  return result === 0
    ? { ok: true, monitors: monitors() }
    : { ok: false, error: `Windows rejected that mode (${result}).` }
}

// Makes a monitor primary by moving the desktop origin to it, then committing every position in
// one pass. This mirrors NetStar Shell's SetPrimary.
function setPrimary(deviceName) {
  const list = monitors()
  const target = list.find((monitor) => monitor.deviceName === deviceName)
  if (!target) return { ok: false, error: 'That display is no longer connected.' }
  const offsetX = -target.x
  const offsetY = -target.y
  for (const monitor of list) {
    const mode = koffi.alloc(DEVMODE, 1)
    koffi.encode(mode, DEVMODE, { dmSize: koffi.sizeof(DEVMODE) })
    if (!EnumDisplaySettings(monitor.deviceName, ENUM_CURRENT_SETTINGS, mode)) continue
    const info = koffi.decode(mode, DEVMODE)
    koffi.encode(mode, DEVMODE, {
      ...info,
      dmPositionX: info.dmPositionX + offsetX,
      dmPositionY: info.dmPositionY + offsetY,
      dmFields: DM_POSITION,
    })
    ChangeDisplaySettingsEx(monitor.deviceName, mode, 0n, CDS_UPDATEREGISTRY | CDS_NORESET, null)
  }
  const result = ChangeDisplaySettingsEx(null, null, 0n, 0, null)
  return result === 0
    ? { ok: true, monitors: monitors() }
    : { ok: false, error: `Windows rejected the new primary display (${result}).` }
}

module.exports = { monitors, modes, setResolution, setPrimary, brightness, setBrightness }
