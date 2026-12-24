'use strict'

// Who is on the other end of a loopback connection.
//
// The adult block's proxy is set as the whole PC's proxy setting, so anything on this machine can
// point at it — another Windows account, or a program that is not a browser at all. Windows does not
// say who owns a socket, so the owning process is looked up in the TCP table and judged: the same
// user as this process, and one of the programs the proxy is for. Everything is read through the
// Windows API rather than a command line, because it is asked once per connection.

const koffi = require('koffi')

const AF_INET = 2
const TCP_TABLE_OWNER_PID_ALL = 5
const ROW_SIZE = 24
const LOOPBACK = 0x0100007f
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
const TOKEN_QUERY = 0x0008
const TOKEN_USER_CLASS = 1
const IMAGE_NAME_LIMIT = 1024
const TOKEN_BUFFER = 256

// The programs a proxy is for: the browsers, and the Electron apps of this family, whose pages load
// through the same setting. Anything else is refused rather than served.
const DEFAULT_PROCESSES = new Set([
  'brave',
  'chrome',
  'chromium',
  'msedge',
  'firefox',
  'opera',
  'vivaldi',
  'thorium',
  'waterfox',
  'librewolf',
  'electron',
  'msedgewebview2',
])

let api = null
let ownSid = null
const known = new Map()
const CACHE_MS = 10 * 1000
const CACHE_KEEP_MS = 60 * 1000

function load() {
  if (api) return api
  const iphlpapi = koffi.load('iphlpapi.dll')
  const kernel32 = koffi.load('kernel32.dll')
  const advapi32 = koffi.load('advapi32.dll')
  api = {
    tcpTable: iphlpapi.func(
      'uint32 GetExtendedTcpTable(_Out_ void *table, _Inout_ uint32 *size, int order, uint32 family, uint32 tableClass, uint32 reserved)',
    ),
    openProcess: kernel32.func('uint64 OpenProcess(uint32 access, int inherit, uint32 pid)'),
    closeHandle: kernel32.func('int CloseHandle(uint64 handle)'),
    imageName: kernel32.func(
      'int QueryFullProcessImageNameW(uint64 process, uint32 flags, _Out_ uint16 *name, _Inout_ uint32 *size)',
    ),
    openToken: advapi32.func('int OpenProcessToken(uint64 process, uint32 access, _Out_ uint64 *token)'),
    tokenUser: advapi32.func(
      'int GetTokenInformation(uint64 token, uint32 infoClass, _Out_ uint8 *buffer, uint32 length, _Out_ uint32 *needed)',
    ),
    equalSid: advapi32.func('int EqualSid(uint64 a, uint64 b)'),
  }
  return api
}

/** The user a process's token belongs to: the SID, and the buffer it points into, kept alive. */
function sidOf(pid) {
  const windows = load()
  let opened = 0n
  let token = 0n
  try {
    opened = windows.openProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid)
    if (!opened) return null
    const handle = new BigUint64Array(1)
    if (!windows.openToken(opened, TOKEN_QUERY, handle)) return null
    token = handle[0]
    const buffer = Buffer.alloc(TOKEN_BUFFER)
    const needed = new Uint32Array(1)
    if (!windows.tokenUser(token, TOKEN_USER_CLASS, buffer, buffer.length, needed)) return null
    // The token user holds a pointer to the SID, not the SID itself, so the buffer has to outlive it
    // and two of them are compared with EqualSid rather than by address.
    return { sid: buffer.readBigUInt64LE(0), buffer }
  } catch {
    return null
  } finally {
    try {
      if (token) windows.closeHandle(token)
      if (opened) windows.closeHandle(opened)
    } catch {
      // a handle that could not be closed is Windows' to reclaim
    }
  }
}

/**
 * The pid that owns the loopback socket whose local port is this one. The table holds the address in
 * network order, so the port is read big-endian from the row.
 */
function ownerOf(port) {
  const wanted = Number(port) || 0
  if (!wanted) return 0
  try {
    const windows = load()
    const size = new Uint32Array(1)
    windows.tcpTable(null, size, 0, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0)
    const bytes = Number(size[0])
    if (!bytes) return 0
    const table = Buffer.alloc(bytes)
    if (windows.tcpTable(table, size, 0, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0) !== 0) return 0
    const rows = Math.min(Number(table.readUInt32LE(0)), Math.floor((bytes - 4) / ROW_SIZE))
    for (let index = 0; index < rows; index += 1) {
      const at = 4 + index * ROW_SIZE
      if (table.readUInt32LE(at + 4) !== LOOPBACK) continue
      if (table.readUInt16BE(at + 8) !== wanted) continue
      return table.readUInt32LE(at + 20)
    }
    return 0
  } catch {
    return 0
  }
}

function describeNow(pid) {
  const found = { pid, name: '', sameUser: false }
  const windows = load()
  let opened = 0n
  try {
    opened = windows.openProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid)
    // A process of another user cannot be opened at all, which is an answer in itself.
    if (!opened) return found
    const name = new Uint16Array(IMAGE_NAME_LIMIT)
    const size = new Uint32Array([IMAGE_NAME_LIMIT])
    if (windows.imageName(opened, 0, name, size)) {
      const used = Math.min(Number(size[0]) || 0, name.length)
      let text = ''
      for (let index = 0; index < used; index += 1) {
        if (!name[index]) break
        text += String.fromCharCode(name[index])
      }
      const file = text.split('\\').pop() || ''
      found.name = file.toLowerCase().replace(/\.exe$/, '')
    }
  } catch {
    // the name stays empty
  } finally {
    try {
      if (opened) windows.closeHandle(opened)
    } catch {
      // Windows reclaims it
    }
  }
  try {
    if (!ownSid) ownSid = sidOf(globalThis.process.pid)
    const theirs = sidOf(pid)
    found.sameUser = Boolean(
      ownSid && ownSid.sid && theirs && theirs.sid && windows.equalSid(ownSid.sid, theirs.sid),
    )
  } catch {
    found.sameUser = false
  }
  return found
}

/** The pid's name and user, kept for a while so a page's many connections ask Windows once. */
function describe(pid) {
  const key = Number(pid) || 0
  if (!key) return { pid: 0, name: '', sameUser: false }
  const now = Date.now()
  const saved = known.get(key)
  if (saved && now - saved.at < CACHE_MS) {
    saved.used = now
    return saved.value
  }
  let value = { pid: key, name: '', sameUser: false }
  try {
    value = describeNow(key)
  } catch {
    // fail open on a name that cannot be read: the connection is still judged by the block
  }
  known.set(key, { at: now, used: now, value })
  for (const [id, entry] of known) {
    if (now - entry.used > CACHE_KEEP_MS) known.delete(id)
  }
  return value
}

/**
 * Whether the program on this socket may use the proxy: the same user, and one of the listed
 * programs. A client that cannot be identified at all — the table has no row yet — is let through,
 * because refusing it would break the browser this proxy exists for.
 */
function allows(socket, { processes = DEFAULT_PROCESSES } = {}) {
  try {
    const port = Number(socket && socket.remotePort) || 0
    if (!port) return { ok: true, pid: 0, name: '', reason: 'unknown client' }
    const pid = ownerOf(port)
    if (!pid) return { ok: true, pid: 0, name: '', reason: 'unknown client' }
    const who = describe(pid)
    if (!who.sameUser) return { ok: false, pid, name: who.name, reason: 'another user' }
    const name = who.name || 'an unknown program'
    if (!processes.has(who.name)) return { ok: false, pid, name: who.name, reason: `not a browser: ${name}` }
    return { ok: true, pid, name: who.name, reason: who.name }
  } catch {
    return { ok: true, pid: 0, name: '', reason: 'unknown client' }
  }
}

module.exports = { DEFAULT_PROCESSES, ownerOf, describe, allows }
