'use strict'

// The adult block that Brave follows.
//
// NetStar Launcher does not draw the web: a site opens in Brave, and Brave reads its proxy from the user's
// own Windows settings. So the block is a small proxy on loopback, set as this user's proxy while
// NetStar Launcher runs. Every request passes straight through it, except the hosts behind the Adult shelf,
// which are answered with a refusal while the shelf is shut. The PIN opens the shelf, and the same
// proxy then lets them through — Brave reads the proxy setting while it runs, so nothing has to be
// restarted. That is the reason this is a proxy and not a Browser policy: a policy is read once, at
// start-up, and the keys that hold it are read-only for a normal user.
//
// Only names are judged, which is all a proxy can see of a secure connection: the address asked for,
// never the page. A proxy also loses to a program that ignores the system proxy or talks to an
// address directly. It closes the open door, not every window.

const http = require('node:http')
const https = require('node:https')
const net = require('node:net')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')

// Who is on the other end. The setting is the whole PC's, so the proxy is asked to serve the browsers
// of this user and nothing else: another Windows account, or a program that is not a browser, is
// refused before it can ask for anything.
const peerCheck = require('./peer-check')

// The port inside loopback that this proxy answers on. It is fixed, because the Windows setting that
// points at it is written as a plain address.
const PORT = 8931
const SETTINGS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
const BACKUP = 'adult-proxy.json'
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/

function sitesOf(module) {
  if (Array.isArray(module)) return module
  if (module && Array.isArray(module.sites)) return module.sites
  return []
}

function hostOf(row) {
  try {
    return new URL(row && row.url).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
  } catch {
    return ''
  }
}

/**
 * The hosts behind the Adult shelf: every adult site and adult game NetStar Launcher lists. A host that a
 * general list uses too is left out — blocking all of Newgrounds over one adult game on it would be
 * a different promise from the one the shelf makes.
 */
function hosts() {
  const general = new Set(sitesOf(require('./fmhy-sites')).map(hostOf).filter(Boolean))
  const found = new Set()
  for (const row of sitesOf(require('./xrated-sites')).concat(sitesOf(require('./adultgames-sites')))) {
    const host = hostOf(row)
    if (!host || general.has(host) || LOOPBACK.test(host)) continue
    found.add(host)
  }
  return [...found].sort()
}

/**
 * The whole block list: the shelf's own hosts, plus the community list, which catches adult sites
 * the catalog does not know about. That second list is the just-in-case layer.
 */
function blockedHosts() {
  const found = new Set(hosts())
  for (const name of require('./adult-community').names()) found.add(name)
  return [...found].sort()
}

/** Whether a host, or any name above it, is on the list: `www.x.com` is judged by `x.com`. */
function isBlocked(host, list) {
  const clean = String(host || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
  if (!clean) return false
  const parts = clean.split('.')
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (list.has(parts.slice(i).join('.'))) return true
  }
  return false
}

function refusal() {
  return `<!doctype html><meta charset="utf-8"><title>Closed</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0d12;color:#e7ecf3;font:16px system-ui">
<div style="max-width:34rem;padding:2rem;text-align:center">
<h1 style="font-size:1.3rem;margin:0 0 .6rem">This site is behind the Adult shelf</h1>
<p style="color:#9aa7b8;margin:0 0 1rem">The shelf is shut. Open it with the PIN in Settings → Family Management, then load the page again.</p>
</div></body>`
}

/**
 * The proxy itself, as a server. `open` says whether the shelf is open this moment, and it is asked
 * on every request, so a PIN entry takes effect on the next page without anything else happening.
 */
function createProxy({ open = () => false, blocked = blockedHosts(), port = 0, admit = peerCheck.allows } = {}) {
  const list = new Set(blocked)
  const judge = (host) => !open() && isBlocked(host, list)
  // A browser keeps a tunnel it opened to a site, so a tunnel made while the shelf was open would
  // still carry the next page after it shut. Every connection to a listed host is kept here, and they
  // are all dropped when the shelf closes, so the page after that is judged again.
  const guarded = new Set()
  const guard = (socket) => {
    guarded.add(socket)
    socket.on('close', () => guarded.delete(socket))
  }

  const server = http.createServer((request, response) => {
    let target = null
    try {
      target = new URL(request.url)
    } catch {
      target = null
    }
    if (!target || (target.protocol !== 'http:' && target.protocol !== 'https:')) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('NetStar Launcher proxy: that is not a web address.')
      return
    }
    if (judge(target.hostname)) {
      const body = refusal()
      response.writeHead(403, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
      })
      response.end(body)
      return
    }
    if (isBlocked(target.hostname, list)) guard(request.socket)
    const secure = target.protocol === 'https:'
    const headers = { ...request.headers, host: target.host }
    delete headers['proxy-connection']
    const upstream = (secure ? https : http).request(
      {
        host: target.hostname,
        port: target.port || (secure ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        method: request.method,
        headers,
      },
      (reply) => {
        response.writeHead(reply.statusCode || 502, reply.headers)
        reply.pipe(response)
      },
    )
    upstream.setTimeout(30000, () => upstream.destroy(new Error('the site took too long')))
    upstream.on('error', () => {
      if (!response.headersSent) {
        response.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
        response.end('NetStar Launcher proxy: the site did not answer.')
        return
      }
      response.destroy()
    })
    request.pipe(upstream)
  })

  // A secure request is a tunnel: only the address is in the clear, which is exactly what is judged.
  server.on('connect', (request, socket, head) => {
    const [name, portText] = String(request.url || '').split(':')
    const targetPort = Number(portText) || 443
    if (judge(name)) {
      // A refused tunnel cannot carry a page, so Brave shows its own error for the address.
      socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
      return
    }
    if (isBlocked(name, list)) guard(socket)
    const upstream = net.connect(targetPort, name, () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head && head.length) upstream.write(head)
      upstream.pipe(socket)
      socket.pipe(upstream)
    })
    upstream.setTimeout(30000, () => upstream.destroy())
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
  })

  // Only the programs the proxy is for are let in, and only this Windows user's: the setting is the
  // whole PC's, so an open door on loopback would be an open proxy for anyone else sitting at it.
  server.on('connection', (socket) => {
    let verdict = null
    try {
      verdict = admit(socket)
    } catch {
      verdict = { ok: true, reason: 'unknown client' }
    }
    if (!verdict || verdict.ok !== true) socket.destroy()
  })

  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
  })

  const watch = setInterval(() => {
    if (open() || guarded.size === 0) return
    for (const socket of guarded) socket.destroy()
    guarded.clear()
  }, 1000)
  watch.unref?.()
  server.on('close', () => clearInterval(watch))

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject)
      resolve(server)
    })
  })
}

// --- The Windows setting ---------------------------------------------------------------------------

function reg(args) {
  return new Promise((resolve) => {
    let out = ''
    let child = null
    try {
      child = spawn('reg.exe', args, { windowsHide: true })
    } catch {
      resolve({ ok: false, out: '' })
      return
    }
    child.stdout.on('data', (chunk) => {
      out += chunk
    })
    child.on('error', () => resolve({ ok: false, out }))
    child.on('exit', (code) => resolve({ ok: code === 0, out }))
  })
}

/** The four values that decide where Windows sends a web request, as they are now. */
async function readSettings() {
  const result = await reg(['query', SETTINGS])
  const values = {}
  for (const line of result.out.split(/\r?\n/)) {
    const found = line.match(/^\s+(\S+)\s+(REG_[A-Z_]+)\s*(.*)$/)
    if (!found) continue
    values[found[1]] = { type: found[2], value: found[3].trim() }
  }
  return {
    ProxyEnable: values.ProxyEnable ? Number(values.ProxyEnable.value) : 0,
    ProxyServer: values.ProxyServer ? values.ProxyServer.value : '',
    ProxyOverride: values.ProxyOverride ? values.ProxyOverride.value : null,
    AutoConfigURL: values.AutoConfigURL ? values.AutoConfigURL.value : null,
  }
}

function writeString(name, value) {
  return reg(['add', SETTINGS, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'])
}

function writeDword(name, value) {
  return reg(['add', SETTINGS, '/v', name, '/t', 'REG_DWORD', '/d', String(value), '/f'])
}

function deleteValue(name) {
  return reg(['delete', SETTINGS, '/v', name, '/f'])
}

/**
 * Windows tells the programs that are already running that the proxy moved. Without this, a browser
 * opened before the setting changed can keep using the old answer.
 */
function announce() {
  try {
    const koffi = require('koffi')
    const wininet = koffi.load('wininet.dll')
    const setOption = wininet.func('int32 InternetSetOptionW(void *hInternet, uint32 option, void *buffer, uint32 length)')
    // INTERNET_OPTION_SETTINGS_CHANGED (39) and INTERNET_OPTION_REFRESH (37).
    setOption(null, 39, null, 0)
    setOption(null, 37, null, 0)
  } catch {
    // The registry still holds the setting; a browser started later reads it.
  }
}

function backupPath() {
  const { app } = require('electron')
  return path.join(app.getPath('userData'), BACKUP)
}

function readBackup() {
  try {
    return JSON.parse(fs.readFileSync(backupPath(), 'utf8'))
  } catch {
    return null
  }
}

function writeBackup(previous) {
  try {
    const file = backupPath()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    // The pid is in the file so a keeper left over from an earlier run can tell that the file is not
    // its own, and keep its hands off it.
    fs.writeFileSync(file, `${JSON.stringify({ pid: process.pid, previous }, null, 2)}\n`, 'utf8')
  } catch {
    // The setting is still put back when this process quits; the file is only for a crash.
  }
}

function clearBackup() {
  try {
    fs.unlinkSync(backupPath())
  } catch {
    // nothing was left behind
  }
}

async function putBack(previous) {
  if (!previous) return
  if (previous.ProxyEnable) await writeDword('ProxyEnable', previous.ProxyEnable)
  else await writeDword('ProxyEnable', 0)
  if (previous.ProxyServer) await writeString('ProxyServer', previous.ProxyServer)
  else await deleteValue('ProxyServer')
  if (previous.ProxyOverride === null) await deleteValue('ProxyOverride')
  else await writeString('ProxyOverride', previous.ProxyOverride)
  if (previous.AutoConfigURL === null) await deleteValue('AutoConfigURL')
  else await writeString('AutoConfigURL', previous.AutoConfigURL)
  announce()
}

// --- The lifetime -----------------------------------------------------------------------------------

let server = null
let engaged = false
let guard = null

/**
 * Starts the keeper that puts the setting back if this process is killed outright. It is the
 * launcher's own binary running a plain script, detached, with the pid to watch and the file that
 * holds the values to put back.
 */
function keepGuard() {
  if (guard) return
  try {
    guard = spawn(
      process.execPath,
      [
        path.join(__dirname, 'adult-proxy-guard.js'),
        '--parent',
        String(process.pid),
        '--dir',
        path.dirname(backupPath()),
      ],
      {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      },
    )
    guard.on('error', () => {
      guard = null
    })
    guard.on('exit', () => {
      guard = null
    })
    guard.unref()
  } catch {
    // No keeper: the next start of NetStar Launcher still puts the setting right.
    guard = null
  }
}

/**
 * Points this user's proxy at the block. A setting left behind by a copy that died is put back first,
 * so a crash does not leave the PC without a working proxy for good.
 */
async function start({ open = () => false, port = PORT, blocked = null } = {}) {
  if (server) return { ok: true, port: server.address().port }
  const left = readBackup()
  if (left && left.previous) {
    const now = await readSettings()
    if (now.ProxyServer === `127.0.0.1:${port}`) await putBack(left.previous)
    clearBackup()
  }
  try {
    server = await createProxy(blocked ? { open, port, blocked } : { open, port })
  } catch (error) {
    server = null
    return { ok: false, error: String((error && error.message) || error) }
  }
  // A setting that already names this proxy, with no backup to pair with it, was left by a copy that
  // died. Nobody is listening there yet, so it is cleared first: this proxy's own address must never
  // be the thing that gets put back on the way out.
  const before = await readSettings()
  if (String(before.ProxyServer || '').includes(`127.0.0.1:${port}`)) {
    await writeDword('ProxyEnable', 0)
    await deleteValue('ProxyServer')
  }
  const previous = await readSettings()
  writeBackup(previous)
  await writeDword('ProxyEnable', 1)
  await writeString('ProxyServer', `127.0.0.1:${port}`)
  // A script that picks the proxy by itself wins over this one, so it is set aside while the block
  // runs and put back afterwards.
  if (previous.AutoConfigURL !== null) await deleteValue('AutoConfigURL')
  announce()
  engaged = true
  keepGuard()
  return { ok: true, port: server.address().port }
}

/** Puts the proxy setting back exactly as it was, and stops the server. */
async function stop() {
  if (server) {
    const closing = server
    server = null
    // A browser keeps its connections open, and close() waits for them: they are ended here, or the
    // wait would never finish while it is running.
    closing.closeAllConnections?.()
    await new Promise((resolve) => {
      closing.close(() => resolve())
      setTimeout(resolve, 1000).unref?.()
    })
  }
  if (!engaged) return { ok: true }
  engaged = false
  const left = readBackup()
  if (left && left.previous) await putBack(left.previous)
  clearBackup()
  // The keeper watches that file: with it gone, it stops by itself.
  guard = null
  return { ok: true }
}

/** The same putting back, for the paths where nothing async can run: a crash, or a closed console. */
function stopNow() {
  if (!engaged) return
  engaged = false
  const left = readBackup()
  if (!left || !left.previous) return
  const previous = left.previous
  const args = []
  if (previous.ProxyEnable) args.push(['add', SETTINGS, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', String(previous.ProxyEnable), '/f'])
  else args.push(['add', SETTINGS, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '0', '/f'])
  if (previous.ProxyServer) args.push(['add', SETTINGS, '/v', 'ProxyServer', '/t', 'REG_SZ', '/d', previous.ProxyServer, '/f'])
  else args.push(['delete', SETTINGS, '/v', 'ProxyServer', '/f'])
  if (previous.ProxyOverride === null) args.push(['delete', SETTINGS, '/v', 'ProxyOverride', '/f'])
  else args.push(['add', SETTINGS, '/v', 'ProxyOverride', '/t', 'REG_SZ', '/d', previous.ProxyOverride, '/f'])
  if (previous.AutoConfigURL === null) args.push(['delete', SETTINGS, '/v', 'AutoConfigURL', '/f'])
  else args.push(['add', SETTINGS, '/v', 'AutoConfigURL', '/t', 'REG_SZ', '/d', previous.AutoConfigURL, '/f'])
  for (const call of args) spawnSync('reg.exe', call, { windowsHide: true, stdio: 'ignore' })
  clearBackup()
  guard = null
}

module.exports = {
  PORT,
  hosts,
  blockedHosts,
  putBack,
  isBlocked,
  createProxy,
  start,
  stop,
  stopNow,
  readSettings,
}
