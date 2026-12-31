'use strict'

const { execFile } = require('node:child_process')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const koffi = require('koffi')

const NETSH = 'netsh.exe'
const CACHE_MS = 2500

const WLAN_GUID = koffi.struct('NETSTAR_WLAN_GUID', {
  Data1: 'uint32',
  Data2: 'uint16',
  Data3: 'uint16',
  Data4: koffi.array('uint8', 8),
})
const DOT11_SSID = koffi.struct('NETSTAR_DOT11_SSID', {
  uSSIDLength: 'uint32',
  ucSSID: koffi.array('uint8', 32),
})
const WLAN_INTERFACE_INFO = koffi.struct('NETSTAR_WLAN_INTERFACE_INFO', {
  InterfaceGuid: WLAN_GUID,
  strInterfaceDescription: koffi.array('uint16', 256),
  isState: 'int32',
})
const WLAN_AVAILABLE_NETWORK = koffi.struct('NETSTAR_WLAN_AVAILABLE_NETWORK', {
  strProfileName: koffi.array('uint16', 256),
  dot11Ssid: DOT11_SSID,
  dot11BssType: 'int32',
  uNumberOfBssids: 'uint32',
  bNetworkConnectable: 'int32',
  wlanNotConnectableReason: 'uint32',
  uNumberOfPhyTypes: 'uint32',
  dot11PhyTypes: koffi.array('uint32', 8),
  bMorePhyTypes: 'int32',
  wlanSignalQuality: 'uint32',
  bSecurityEnabled: 'int32',
  dot11DefaultAuthAlgorithm: 'int32',
  dot11DefaultCipherAlgorithm: 'int32',
  dwFlags: 'uint32',
  dwReserved: 'uint32',
})
const WLAN_PHY_RADIO_STATE = koffi.struct('NETSTAR_WLAN_PHY_RADIO_STATE', {
  dwPhyIndex: 'uint32',
  dot11SoftwareRadioState: 'int32',
  dot11HardwareRadioState: 'int32',
})
const WLAN_RADIO_STATE = koffi.struct('NETSTAR_WLAN_RADIO_STATE', {
  dwNumberOfPhys: 'uint32',
  PhyRadioState: koffi.array(WLAN_PHY_RADIO_STATE, 64),
})

const wlan = koffi.load('wlanapi.dll')
const WlanOpenHandle = wlan.func(
  'uint32 WlanOpenHandle(uint32 version, void *reserved, _Out_ uint32 *negotiated, _Out_ void **handle)',
)
const WlanCloseHandle = wlan.func('uint32 WlanCloseHandle(void *handle, void *reserved)')
const WlanFreeMemory = wlan.func('void WlanFreeMemory(void *memory)')
const WlanEnumInterfaces = wlan.func('uint32 WlanEnumInterfaces(void *handle, void *reserved, _Out_ void **list)')
const WlanScan = wlan.func('uint32 WlanScan(void *handle, NETSTAR_WLAN_GUID *guid, void *ssid, void *ie, void *reserved)')
const WlanGetAvailableNetworkList = wlan.func(
  'uint32 WlanGetAvailableNetworkList(void *handle, NETSTAR_WLAN_GUID *guid, uint32 flags, void *reserved, _Out_ void **list)',
)
const WlanQueryInterface = wlan.func(
  'uint32 WlanQueryInterface(void *handle, NETSTAR_WLAN_GUID *guid, int32 opcode, void *reserved, _Out_ uint32 *size, _Out_ void **data, _Out_ int32 *type)',
)
const WlanSetInterface = wlan.func(
  'uint32 WlanSetInterface(void *handle, NETSTAR_WLAN_GUID *guid, int32 opcode, uint32 size, void *data, void *reserved)',
)

let client = null
let interfaceGuid = null
let cached = null
let cachedAt = 0

function run(file, args, timeout = 8000) {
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

function wide(value) {
  const parts = Array.from(value || [])
  const end = parts.findIndex((char) => char === 0)
  return parts
    .slice(0, end < 0 ? parts.length : end)
    .map((char) => String.fromCharCode(Number(char)))
    .join('')
}

function guid(value) {
  const ptr = koffi.alloc(WLAN_GUID, 1)
  koffi.encode(ptr, WLAN_GUID, { ...value, Data4: Uint8Array.from(value.Data4) })
  return ptr
}

function ensure() {
  if (client) return Boolean(interfaceGuid)
  const negotiated = koffi.alloc('uint32', 1)
  const out = koffi.alloc('void *', 1)
  if (WlanOpenHandle(2, null, negotiated, out) !== 0) return false
  client = koffi.decode(out, 'void *')
  const listOut = koffi.alloc('void *', 1)
  if (WlanEnumInterfaces(client, null, listOut) !== 0) return false
  const list = koffi.decode(listOut, 'void *')
  try {
    const count = koffi.decode(list, 'uint32')
    if (!count) return false
    const info = koffi.decode(list, 8, WLAN_INTERFACE_INFO)
    interfaceGuid = {
      Data1: info.InterfaceGuid.Data1,
      Data2: info.InterfaceGuid.Data2,
      Data3: info.InterfaceGuid.Data3,
      Data4: Uint8Array.from(info.InterfaceGuid.Data4),
    }
    return true
  } finally {
    WlanFreeMemory(list)
  }
}

function fields(text) {
  const result = {}
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = /^\s*([^:]+?)\s*:\s*(.*?)\s*$/.exec(line)
    if (match) result[match[1].toLowerCase()] = match[2]
  }
  return result
}

function parseInterface(text) {
  const values = fields(text)
  const available = !/no wireless interface|wireless interface.*not/i.test(String(text || ''))
  const state = String(values.state || 'unknown').toLowerCase()
  const signal = Number.parseInt(String(values.signal || '').replace('%', ''), 10)
  return {
    available,
    state,
    connected: state === 'connected',
    interfaceName: values.name || '',
    ssid: values.ssid || '',
    signal: Number.isFinite(signal) ? signal : null,
    band: values.band || '',
    description: values.description || '',
  }
}

function parseProfiles(text) {
  const result = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = /^\s*(?:All User Profile|Current User Profile|Profile)\s*:\s*(.*?)\s*$/i.exec(line)
    if (match && match[1] && !/^<none>$/i.test(match[1])) result.push(match[1])
  }
  return [...new Set(result)]
}

async function radioState() {
  if (!ensure()) return { supported: false, on: false, hardwareOn: false }
  const sizePtr = koffi.alloc('uint32', 1)
  const dataPtr = koffi.alloc('void *', 1)
  const typePtr = koffi.alloc('int32', 1)
  const hr = WlanQueryInterface(client, guid(interfaceGuid), 4, null, sizePtr, dataPtr, typePtr)
  if (hr !== 0) return { supported: false, on: false, hardwareOn: false, error: `WLAN radio query ${hr}` }
  const data = koffi.decode(dataPtr, 'void *')
  try {
    const radio = koffi.decode(data, WLAN_RADIO_STATE)
    const phys = radio.PhyRadioState.slice(0, radio.dwNumberOfPhys)
    return {
      supported: true,
      on: phys.length > 0 && phys.every((phy) => phy.dot11SoftwareRadioState === 1 && phy.dot11HardwareRadioState === 1),
      hardwareOn: phys.every((phy) => phy.dot11HardwareRadioState === 1),
      softwareOn: phys.every((phy) => phy.dot11SoftwareRadioState === 1),
    }
  } finally {
    WlanFreeMemory(data)
  }
}

async function setRadio(on) {
  if (!ensure()) return { ok: false, error: 'No wireless interface.' }
  const current = await radioState()
  if (!current.supported) return { ok: false, error: current.error || 'The wireless radio is not available.' }
  if (on && !current.hardwareOn) return { ok: false, error: 'The hardware Wi-Fi switch is off.' }
  const sizePtr = koffi.alloc('uint32', 1)
  const dataPtr = koffi.alloc('void *', 1)
  const typePtr = koffi.alloc('int32', 1)
  if (WlanQueryInterface(client, guid(interfaceGuid), 4, null, sizePtr, dataPtr, typePtr) !== 0) {
    return { ok: false, error: 'Windows could not read the wireless radio.' }
  }
  const data = koffi.decode(dataPtr, 'void *')
  let radio
  try {
    radio = koffi.decode(data, WLAN_RADIO_STATE)
  } finally {
    WlanFreeMemory(data)
  }
  const buffer = koffi.alloc(WLAN_PHY_RADIO_STATE, 1)
  const results = []
  for (let index = 0; index < radio.dwNumberOfPhys; index += 1) {
    const phy = radio.PhyRadioState[index]
    koffi.encode(buffer, WLAN_PHY_RADIO_STATE, {
      dwPhyIndex: phy.dwPhyIndex,
      dot11SoftwareRadioState: on ? 1 : 0,
      dot11HardwareRadioState: phy.dot11HardwareRadioState,
    })
    results.push(WlanSetInterface(client, guid(interfaceGuid), 4, koffi.sizeof(WLAN_PHY_RADIO_STATE), buffer, null))
  }
  if (results.some((result) => result !== 0)) {
    return { ok: false, error: `Windows rejected the radio change (${results.find((result) => result !== 0)}).` }
  }
  await new Promise((resolve) => setTimeout(resolve, 500))
  cached = null
  return { ok: true, radio: await radioState(), status: await status(true) }
}

async function interfaceStatus() {
  const result = await run(NETSH, ['wlan', 'show', 'interfaces'])
  if (!result.ok) {
    return {
      available: false,
      state: 'unavailable',
      connected: false,
      interfaceName: '',
      ssid: '',
      signal: null,
      band: '',
      description: '',
      error: result.stderr || result.error,
    }
  }
  return parseInterface(result.stdout)
}

async function savedProfiles() {
  const result = await run(NETSH, ['wlan', 'show', 'profiles'])
  return result.ok ? parseProfiles(result.stdout) : []
}

async function status(force = false) {
  const now = Date.now()
  if (!force && cached && now - cachedAt < CACHE_MS) return cached
  const [wifi, radio] = await Promise.all([interfaceStatus(), radioState()])
  cached = { ...wifi, radioOn: radio.on, radioSupported: radio.supported, hardwareOn: radio.hardwareOn }
  cachedAt = now
  return cached
}

async function getAvailableNetworks() {
  if (!ensure()) return { ok: false, networks: [], error: 'No wireless interface.' }
  const listOut = koffi.alloc('void *', 1)
  const hr = WlanGetAvailableNetworkList(client, guid(interfaceGuid), 0, null, listOut)
  if (hr !== 0) return { ok: false, networks: [], error: `WLAN scan ${hr}` }
  const list = koffi.decode(listOut, 'void *')
  try {
    const count = koffi.decode(list, 'uint32')
    const found = []
    for (let index = 0; index < count; index += 1) {
      const item = koffi.decode(list, 8 + index * koffi.sizeof(WLAN_AVAILABLE_NETWORK), WLAN_AVAILABLE_NETWORK)
      const length = Math.min(item.dot11Ssid.uSSIDLength, 32)
      const ssid = Buffer.from(item.dot11Ssid.ucSSID.slice(0, length)).toString('utf8')
      if (!ssid) continue
      found.push({
        ssid,
        profile: wide(item.strProfileName),
        signal: item.wlanSignalQuality,
        secured: Boolean(item.bSecurityEnabled),
        connected: Boolean(item.dwFlags & 1),
        saved: Boolean(item.dwFlags & 2) || Boolean(wide(item.strProfileName)),
      })
    }
    const bySsid = new Map()
    for (const network of found) {
      const known = bySsid.get(network.ssid)
      if (!known) {
        bySsid.set(network.ssid, network)
      } else {
        known.saved = known.saved || network.saved
        known.profile = known.profile || network.profile
        known.secured = known.secured || network.secured
        if (network.connected || (!known.connected && network.signal > known.signal)) {
          known.connected = known.connected || network.connected
          if (!known.connected || network.connected) known.signal = network.signal
          if (network.connected) known.profile = network.profile || known.profile
        }
      }
    }
    return { ok: true, networks: [...bySsid.values()].sort((a, b) => b.signal - a.signal) }
  } finally {
    WlanFreeMemory(list)
  }
}

async function scan() {
  if (!ensure()) return { ok: false, networks: [], saved: [], wifi: await status(true), error: 'No wireless interface.' }
  const radio = await radioState()
  if (!radio.on) return { ok: false, networks: [], saved: await savedProfiles(), wifi: await status(true), error: 'Turn Wi-Fi on first.' }
  const scanResult = WlanScan(client, guid(interfaceGuid), null, null, null)
  if (scanResult !== 0) {
    return { ok: false, networks: [], saved: await savedProfiles(), wifi: await status(true), error: `WLAN scan ${scanResult}` }
  }
  await new Promise((resolve) => setTimeout(resolve, 1500))
  const [networks, saved, wifi] = await Promise.all([getAvailableNetworks(), savedProfiles(), status(true)])
  const savedSet = new Set(saved)
  return {
    ok: networks.ok,
    saved,
    wifi,
    networks: (networks.networks || []).map((network) => ({
      ...network,
      connected: network.connected || (wifi.connected && network.ssid === wifi.ssid),
      saved: network.saved || savedSet.has(network.ssid) || savedSet.has(network.profile),
    })),
    error: networks.error || '',
  }
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function profileXml(ssid, secured, password) {
  const name = xmlEscape(ssid)
  const security = secured
    ? `<authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption><sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${xmlEscape(
        password,
      )}</keyMaterial></sharedKey>`
    : '<authEncryption><authentication>open</authentication><encryption>none</encryption><useOneX>false</useOneX></authEncryption>'
  return `<?xml version="1.0"?><WLANProfile xmlns="https://www.microsoft.com/networking/WLAN/profile/v1"><name>${name}</name><SSIDConfig><SSID><name>${name}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>auto</connectionMode><MSM><security>${security}</security></MSM></WLANProfile>`
}

async function connect(input) {
  const network = typeof input === 'string' ? { ssid: input } : input || {}
  const ssid = String(network.ssid || '').trim()
  const profile = String(network.profile || ssid).trim()
  if (!ssid) return { ok: false, error: 'Choose a network first.' }
  const saved = await savedProfiles()
  const alreadySaved = saved.includes(profile) || saved.includes(ssid)
  if (!alreadySaved) {
    if (network.secured && !String(network.password || '')) {
      return { ok: false, needsPassword: true, error: 'This network needs a password.' }
    }
    const file = path.join(os.tmpdir(), `netstar-wifi-${randomUUID()}.xml`)
    try {
      await fsp.writeFile(file, profileXml(ssid, Boolean(network.secured), network.password), 'utf8')
      const add = await run(NETSH, ['wlan', 'add', 'profile', `filename=${file}`, 'user=all'], 10000)
      if (!add.ok) return { ok: false, error: add.stderr || add.error || 'Windows rejected the network profile.' }
    } finally {
      await fsp.rm(file, { force: true }).catch(() => {})
    }
  }
  const connect = await run(NETSH, ['wlan', 'connect', `name=${alreadySaved ? profile : ssid}`], 10000)
  if (!connect.ok) return { ok: false, error: connect.stderr || connect.error || 'Windows could not connect.' }
  await new Promise((resolve) => setTimeout(resolve, 1800))
  cached = null
  return { ok: true, status: await status(true), saved: await savedProfiles() }
}

async function disconnect() {
  const result = await run(NETSH, ['wlan', 'disconnect'])
  if (!result.ok) return { ok: false, error: result.stderr || result.error || 'Windows could not disconnect.' }
  await new Promise((resolve) => setTimeout(resolve, 800))
  cached = null
  return { ok: true, status: await status(true) }
}

async function forget(profile) {
  const name = String(profile || '').trim()
  if (!name) return { ok: false, error: 'Choose a saved network first.' }
  const result = await run(NETSH, ['wlan', 'delete', 'profile', `name=${name}`])
  if (!result.ok) return { ok: false, error: result.stderr || result.error || 'Windows could not forget that network.' }
  cached = null
  return { ok: true, saved: await savedProfiles(), status: await status(true) }
}

module.exports = {
  status,
  scan,
  connect,
  disconnect,
  forget,
  setRadio,
  savedProfiles,
  parseInterface,
  parseProfiles,
}
