'use strict'

// NetStar Remote: the shell serves a small phone app on this network and talks to it over a WebSocket.
// The phone opens http://<this computer>:8787, or finds the computer by its UDP probe, and joins the
// computer by itself with no code to type. Older app builds that still ask for the code in Settings →
// Devices keep working. Nothing outside this network is involved.

const crypto = require('node:crypto')
const dgram = require('node:dgram')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const QRCode = require('qrcode')

const sendinput = require('./sendinput')
const { readJsonSync, writeJsonSync } = require('./store-file')

// What NetStar Remote needs from whatever runs it: a folder for its files and a clipboard. NetStar Launcher hands
// it Electron's; the standalone entry (netstar-remote.js at the top of the repository) hands it its own,
// so the same server runs with or without the shell.
const host = {
  dataDir: '',
  clipboard: {
    read: () => '',
    write: () => {},
  },
  // The launcher's colours and typeface, so the phone wears the same theme as the computer it talks
  // to. A theme is not a secret: it is served before pairing, so the page never flashes its own
  // colours first and then changes.
  theme: null,
  // The picture of what is playing, for the media remote: { key, type, bytes }, or null. It is a
  // picture of the user's own screen, so it goes out only once the phone has paired — it is served
  // at /now-art, which the page asks for after pairing.
  artwork: null,
}

function setTheme(read) {
  host.theme = typeof read === 'function' ? read : null
}

function setArtwork(read) {
  host.artwork = typeof read === 'function' ? read : null
}

function configure(options) {
  const settings = options || {}
  if (settings.dataDir) host.dataDir = String(settings.dataDir)
  if (settings.clipboard) {
    if (typeof settings.clipboard.read === 'function') host.clipboard.read = settings.clipboard.read
    if (typeof settings.clipboard.write === 'function') host.clipboard.write = settings.clipboard.write
  }
}

// Inside the shell nothing is configured, so Electron supplies the folder and the clipboard the first
// time the server starts. Outside it, configure() has already said where both live.
function useElectronHost() {
  if (host.dataDir) return
  const { app, clipboard } = require('electron')
  host.dataDir = app.getPath('userData')
  host.clipboard.read = () => String(clipboard.readText() ?? '')
  host.clipboard.write = (text) => clipboard.writeText(text)
}

const PORT = 8787
// The phone app finds this computer without an address typed into it: it sends one small UDP probe
// to the network and every NetStar Launcher on it answers with its name and port. Nothing secret is in the
// answer, so another device on the network learns only that a computer here runs NetStar Launcher.
const DISCOVERY_PORT = 8786
const DISCOVERY_PROBE = 'NETSTAR-REMOTE/1'
const WEB_ROOT = path.join(__dirname, '..', 'src', 'netstar-remote')
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const MAX_TEXT = 64 * 1024
// How long a reply to a notification may be.
const REPLY_MAX = 1000

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  // The phone app itself, so it can be downloaded from the same address it talks to.
  '.apk': 'application/vnd.android.package-archive',
}

// The keys a phone may name, and the virtual-key code Windows gives each one. Letters and digits
// are worked out from the name itself.
const VK = {
  backspace: 0x08,
  tab: 0x09,
  enter: 0x0d,
  shift: 0x10,
  ctrl: 0x11,
  alt: 0x12,
  escape: 0x1b,
  space: 0x20,
  pageup: 0x21,
  pagedown: 0x22,
  end: 0x23,
  home: 0x24,
  arrowleft: 0x25,
  left: 0x25,
  arrowup: 0x26,
  up: 0x26,
  arrowright: 0x27,
  right: 0x27,
  arrowdown: 0x28,
  down: 0x28,
  delete: 0x2e,
  win: 0x5b,
  menu: 0x5d,
  // The keyboard's own media keys, so whatever is playing answers them: a phone on the media
  // remote starts, stops and skips without the shell knowing which player is in front.
  nexttrack: 0xb0,
  prevtrack: 0xb1,
  stop: 0xb2,
  playpause: 0xb3,
}

const MOUSE_BUTTONS = {
  left: { down: sendinput.FLAGS.leftDown, up: sendinput.FLAGS.leftUp },
  right: { down: sendinput.FLAGS.rightDown, up: sendinput.FLAGS.rightUp },
}

const events = new EventEmitter()
const peers = new Set()
// The connection each paired phone has open right now, by device id.
const live = new Map()

let server = null
let code = ''
let devices = []

// Wrong pairing codes, by the address that tried them. Six digits is not many, and a socket can send
// guesses far faster than a finger can type them, so a phone that keeps guessing is made to wait.
const PAIR_TRIES = 5
const PAIR_WAIT_MS = 10 * 60 * 1000
const wrongCodes = new Map()

function storePath() {
  return path.join(host.dataDir, 'netstar-remote.json')
}

function load() {
  try {
    const raw = readJsonSync(storePath(), null)
    if (raw && Array.isArray(raw.devices)) {
      devices = raw.devices.filter((device) => device && device.id && device.token)
    } else {
      devices = []
    }
  } catch {
    devices = []
  }
}

function save() {
  try {
    writeJsonSync(storePath(), { devices })
  } catch (error) {
    events.emit('warn', `could not save the paired phones: ${error.message}`)
  }
}

function newCode() {
  // Six digits, never a leading zero, and a fresh one every time a phone pairs.
  code = String(crypto.randomInt(100000, 1000000))
  refreshQr()
  return code
}

/** How long this phone has to wait before another guess, or 0 when it may try now. */
function pairWait(peer) {
  const attempt = wrongCodes.get(peer.address)
  if (!attempt) return 0
  const now = Date.now()
  if (attempt.until > now) return attempt.until - now
  // A failed run that has aged out is forgotten, so an old fumble is not held against the phone.
  if (now - attempt.at > PAIR_WAIT_MS) wrongCodes.delete(peer.address)
  return 0
}

function noteWrongCode(peer) {
  const now = Date.now()
  const attempt = wrongCodes.get(peer.address) || { count: 0, at: now, until: 0 }
  attempt.count += 1
  attempt.at = now
  if (attempt.count >= PAIR_TRIES) {
    attempt.count = 0
    attempt.until = now + PAIR_WAIT_MS
    events.emit('warn', `NetStar Remote: ${PAIR_TRIES} wrong pairing codes from ${peer.address}, which now waits ten minutes`)
  }
  wrongCodes.set(peer.address, attempt)
}

// Adapters a phone cannot reach: virtual machines, VPNs and other host-only networks.
const VIRTUAL = /virtualbox|vmware|hyper-?v|vethernet|tailscale|zerotier|loopback|bluetooth|wsl|docker|npcap/i

// The address the network actually routes through, so a virtual adapter or a VPN cannot win. A
// UDP socket is connected without sending a packet; its local address is the one in use.
let routed = ''

function probeAddress() {
  return new Promise((resolve) => {
    const probe = dgram.createSocket('udp4')
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      try {
        probe.close()
      } catch {
        // already closed
      }
      resolve(value)
    }
    probe.on('error', () => finish(''))
    probe.connect(53, '8.8.8.8', () => {
      try {
        finish(probe.address().address)
      } catch {
        finish('')
      }
    })
    setTimeout(() => finish(''), 800)
  })
}

// How often the address is looked up again: a new lease or a different network changes the address
// the phone has to reach, and both codes would otherwise keep pointing at the old one.
const ADDRESS_CHECK_MS = 15000
let addressTimer = null
// The address the page and the codes were last drawn with.
let shownAddress = ''

// Whether the port came up on this computer alone. Asking for 0.0.0.0 is not the same as getting it:
// a hook or a rule on this computer can keep a server on 127.0.0.1, and then no phone can reach it,
// so an address and a code would only send someone into silence.
let localOnly = false

// Every private IPv4 address, for when there is no route to probe.
function address() {
  if (routed) return routed
  return listedAddress()
}

function listedAddress() {
  const all = []
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family !== 'IPv4' || item.internal) continue
      if (/^169\.254\./.test(item.address)) continue
      all.push({ name, address: item.address })
    }
  }
  const candidates = all.filter((item) => !VIRTUAL.test(item.name))
  if (!candidates.length) candidates.push(...all)
  const pick =
    candidates.find((item) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(item.address)) ||
    candidates[0]
  return pick ? pick.address : '127.0.0.1'
}

function page() {
  return `http://${address()}:${PORT}/`
}

// Look the address up again, and redraw what carries it when it moved. Both codes and the address
// field are built from it, so the pane is told as well.
async function refreshAddress() {
  routed = await probeAddress()
  // A server on loopback has no address to announce, whatever the network around it looks like.
  if (localOnly) return
  const current = address()
  if (current === shownAddress) return
  shownAddress = current
  refreshQr()
  events.emit('devices', list())
  console.log(`NetStar Remote: now http://${current}:${PORT}`)
}

// Two QRs save typing on the phone: the first downloads the app, the second opens it already paired.
// A browser that opens the paired link reads the code from its own URL instead.
// The scheme the installed phone app answers to: it is that app's own name, so it changes when the
// app is next built there rather than here.
function link() {
  return `netstar-remote://pair?address=${encodeURIComponent(page())}&code=${code}`
}

// The app comes from its own release rather than from a checkout of the shell, where no APK has been
// built: the newest build is always at this one address.
const APP_URL = 'https://github.com/theskysanctum/netstar-remote/releases/latest/download/netstar-remote.apk'
const APP_RELEASE = 'https://api.github.com/repos/theskysanctum/netstar-remote/releases/latest'

// How often the release is asked whether it has moved on. A download never waits for that answer: it
// gets the build already on disk, and a newer one replaces that build behind it for the next phone.
const APP_CHECK_MS = 10 * 60 * 1000

// The phone downloads it from this computer rather than from GitHub: a phone on the same Wi-Fi often
// has no route to the internet at all, and the code the shell shows has to work on the network it
// was shown on.
function appCachePath() {
  return path.join(host.dataDir, 'netstar-remote.apk')
}

// Which release the copy on disk came from has to be remembered beside it, or a stale build would
// look exactly like a fresh one. A copy with no note of its release is fetched again.
function appMetaPath() {
  return `${appCachePath()}.json`
}

function readAppMeta() {
  try {
    const meta = readJsonSync(appMetaPath(), null)
    return meta && typeof meta === 'object' ? meta : {}
  } catch {
    return {}
  }
}

function writeAppMeta(meta) {
  try {
    writeJsonSync(appMetaPath(), meta)
  } catch (error) {
    console.log(`NetStar Remote: could not record the app's release: ${error.message}`)
  }
}

/** The app already on disk, if a whole one is there. */
function cachedApp() {
  try {
    return fs.statSync(appCachePath()).size > 1024 ? appCachePath() : null
  } catch {
    return null
  }
}

/**
 * The newest release's tag and the digest it publishes for the app. Throws with a reason it can be
 * shown to someone, because a failed check has to be told apart from one that simply has not run.
 */
async function latestRelease() {
  let response
  try {
    response = await fetch(APP_RELEASE, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'NetStar Launcher' },
      signal: AbortSignal.timeout(10_000),
    })
  } catch (error) {
    throw new Error(`GitHub could not be reached (${error.message})`)
  }
  if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`)
  const release = await response.json()
  const assets = Array.isArray(release.assets) ? release.assets : []
  // The release still publishes the app under its first name: that file name belongs to the phone
  // app's own repository, and it changes when the app is next built there.
  const asset = assets.find((one) => one && one.name === 'netstar-remote.apk')
  return { tag: String(release.tag_name || ''), digest: String(asset?.digest || '') }
}

async function downloadApp(release) {
  const known = release ?? (await latestRelease())
  if (!known.digest) throw new Error('the release publishes no digest for the app, so the download cannot be trusted')
  const response = await fetch(APP_URL, { redirect: 'follow' })
  if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  // A cut-off download is still an HTTP 200 with a short body, so only the digest the release itself
  // publishes can tell it from the whole app: nothing replaces the copy on disk until they agree.
  const digest = `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`
  if (digest !== known.digest) throw new Error(`the downloaded app hashes to ${digest}, not ${known.digest}`)
  const cached = appCachePath()
  fs.mkdirSync(path.dirname(cached), { recursive: true })
  // Another phone may be reading the old file right now: the new one lands beside it under a name of
  // its own and moves into place in one step, so nobody ever reads half an APK.
  const incoming = `${cached}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.incoming`
  fs.writeFileSync(incoming, bytes)
  try {
    fs.renameSync(incoming, cached)
  } catch (error) {
    fs.rmSync(incoming, { force: true })
    throw error
  }
  writeAppMeta({ tag: known.tag, checkedAt: Date.now() })
  console.log(`NetStar Remote: app ${known.tag ? `${known.tag} ` : ''}verified and written to ${cached}`)
  return cached
}

let fetchingApp = null

/**
 * Downloads the app once for everyone waiting: the first-run refresh and a phone's request can want
 * a download in the same moment, and sharing one promise means one download, one temporary file and
 * no chance of finishing another writer's half-written APK.
 */
function downloadOnce(release) {
  if (fetchingApp === null) {
    fetchingApp = downloadApp(release).finally(() => {
      fetchingApp = null
    })
  }
  return fetchingApp
}

let checkingApp = null

/**
 * Asks the release for its newest tag and, when that is not the build on disk, replaces it. Never
 * awaited by a download: the phone asking is already receiving the build that is here. Forced when
 * someone asked for a check themselves, which is what skips the wait between checks.
 */
function refreshApp(force = false) {
  if (checkingApp !== null) return checkingApp
  const here = cachedApp()
  const meta = readAppMeta()
  // A failed check is a check: the window runs from whichever attempt came last, so an outage is not
  // asked about again on every download.
  const lastTry = Math.max(meta.checkedAt || 0, meta.failedAt || 0)
  if (!force && here !== null && Date.now() - lastTry < APP_CHECK_MS) return Promise.resolve(here)

  checkingApp = (async () => {
    try {
      const release = await latestRelease()
      if (cachedApp() === null || release.tag !== meta.tag) return await downloadOnce(release)
      writeAppMeta({ tag: meta.tag, checkedAt: Date.now() })
      return cachedApp()
    } catch (error) {
      // Kept beside the build it could not replace, so the pane can say the check itself failed.
      writeAppMeta({ ...readAppMeta(), failedAt: Date.now(), failedWhy: error.message })
      console.log(`NetStar Remote: could not check for a newer app: ${error.message}`)
      return cachedApp()
    } finally {
      checkingApp = null
      // The pane says which build is being served and when it last asked, so it is told.
      events.emit('devices', list())
    }
  })()

  return checkingApp
}

/** Looks for a newer build now, without waiting out the check window. */
function checkApp() {
  return refreshApp(true)
}

// Looking for a newer build never holds anyone up: a phone waiting for its download already has the
// build that is here, and a check that fails says so in the pane instead of throwing at them.
function lookForNewerApp() {
  refreshApp().catch((error) => console.log(`NetStar Remote: could not refresh the app: ${error.message}`))
}

/** The address the "Get the app" code opens: this computer, not GitHub. */
function appDownload() {
  return `http://${address()}:${PORT}/netstar-remote.apk`
}

// A phone that opens this address in its browser gets a page instead of a bare 503 body: with nothing
// on disk there is nothing to install, and the fix is one button in the shell.
function appUnavailablePage(reason) {
  // A network error can carry anything, so it is escaped rather than trusted in markup.
  const why = String(reason || 'no reason was given').replace(/[&<>]/g, (character) => `&#${character.charCodeAt(0)};`)
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#08090b" />
    <title>NetStar Remote is not ready</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        padding: 28px;
        background: #08090b;
        color: #f2f3f5;
        font: 16px/1.55 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      }
      main {
        max-width: 30rem;
      }
      h1 {
        margin: 0 0 14px;
        font-size: 1.3rem;
      }
      p {
        margin: 0 0 12px;
        color: #9aa2ad;
      }
      strong {
        color: #f2f3f5;
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>NetStar Remote is not ready yet</h1>
      <p>This computer has not got a copy of the app to give you: ${why}.</p>
      <p>
        On the computer, open NetStar Launcher's <strong>Settings → Devices</strong> and press
        <strong>Check now</strong>, then load this address again.
      </p>
    </main>
  </body>
</html>`
}

async function serveApp(response) {
  try {
    // What is on disk goes out immediately; looking for a newer build happens alongside it and
    // reaches the next phone instead of holding up this one.
    const file = cachedApp() ?? (await downloadOnce())
    lookForNewerApp()
    const bytes = fs.readFileSync(file)
    response.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': bytes.length,
      'Content-Disposition': 'attachment; filename="netstar-remote.apk"',
      // Always the newest build this computer has, never a cached one from last month.
      'Cache-Control': 'no-cache',
    })
    response.end(bytes)
  } catch (error) {
    response.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end(appUnavailablePage(error.message))
  }
}

const codes = {
  pair: { link: '', image: '', busy: false },
  app: { link: '', image: '', busy: false },
}

// Drawing is asynchronous and only changes when the address or the code does; the pane is told when
// a new image is ready, because it may be showing the previous one or nothing yet.
function draw(name, wanted) {
  const entry = codes[name]
  if (!wanted || wanted === entry.link || entry.busy) return
  entry.busy = true
  QRCode.toString(wanted, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
    .then((svg) => {
      entry.image = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
      entry.link = wanted
      events.emit('devices', list())
    })
    .catch((error) => events.emit('warn', `could not draw a code: ${error.message}`))
    .finally(() => {
      entry.busy = false
    })
}

function refreshQr() {
  // A code is only drawn when there is something a phone could actually reach.
  if (localOnly) return
  draw('pair', link())
  draw('app', appDownload())
}

/**
 * What the phone said about itself when it connected: the installed app or a browser page, and
 * whether Android lets it read notifications. Kept per connection, so a phone that reconnects as
 * something else is described as it is now rather than as it once was.
 */
function noteConnection(peer, device, message) {
  device.lastSeen = new Date().toISOString()
  peer.native = typeof message.native === 'boolean' ? message.native : null
  peer.notifications = peer.native === false
    ? null
    : (typeof message.notifications === 'boolean' ? message.notifications : null)
}

function list() {
  return devices.map((device) => {
    const peer = live.get(device.id)
    return {
      id: device.id,
      name: device.name,
      paired: true,
      reachable: peer !== undefined,
      address: peer ? peer.address : '',
      // The history, so "nothing received" can be told apart from "it has not been here".
      lastSeen: device.lastSeen ?? null,
      lastNotify: device.lastNotify ?? null,
      // Only while connected: what this connection reported about itself.
      native: peer ? peer.native ?? null : null,
      notifications: peer ? peer.notifications ?? null : null,
    }
  })
}

function state() {
  const appMeta = readAppMeta()
  // A server only this computer can reach has nothing to hand a phone, so the pane is told that
  // plainly and given no address, code or codes to draw.
  return {
    localOnly,
    address: localOnly ? '' : address(),
    port: PORT,
    code: localOnly ? '' : code,
    link: localOnly ? '' : link(),
    // What the "Get the app" code opens, so the pane can show it in words as well.
    download: localOnly ? '' : appDownload(),
    // Which build this computer serves, when it last asked the release for a newer one, and the
    // last attempt that could not get an answer.
    appBuild: appMeta.tag || '',
    appCheckedAt: appMeta.checkedAt || 0,
    appCheckFailedAt: appMeta.failedAt || 0,
    appCheckWhy: appMeta.failedWhy || '',
    qr: localOnly ? '' : codes.pair.image,
    appQr: localOnly ? '' : codes.app.image,
    devices: list(),
  }
}

function clamp(value, min, max) {
  const number = Math.round(Number(value) || 0)
  return number < min ? min : number > max ? max : number
}

function vkOf(name) {
  const key = String(name || '').toLowerCase()
  if (key in VK) return VK[key]
  if (/^[a-z0-9]$/.test(key)) return key.toUpperCase().charCodeAt(0)
  return 0
}

// One warning is enough: if input cannot be injected (an unusual session, koffi not loading), every
// gesture would otherwise repeat the same message.
let inputFailed = false

function inject(action) {
  try {
    action()
  } catch (error) {
    if (inputFailed) return
    inputFailed = true
    events.emit('warn', `could not send input to Windows: ${error.message}`)
  }
}

// A phone that goes away mid-drag would otherwise leave its button pressed on this computer for good:
// the release it would have sent goes into a socket that is already gone. Called wherever a phone
// stops being allowed to drive the mouse, which is not only when its socket closes.
function releaseButtons(peer) {
  for (const name of peer.held) {
    // Two phones can hold the same button; the last one to let go is the one that releases it.
    if ([...peers].some((other) => other.held.has(name))) continue
    inject(() => sendinput.mouse(MOUSE_BUTTONS[name].up))
  }
  peer.held.clear()
}

// --- WebSocket, as much of it as this needs: text frames in, text frames out -------------------

function frameText(text) {
  const payload = Buffer.from(text, 'utf8')
  const length = payload.length
  let header
  if (length < 126) {
    header = Buffer.from([0x81, length])
  } else if (length < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x81
    header[1] = 126
    header.writeUInt16BE(length, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x81
    header[1] = 127
    header.writeBigUInt64BE(BigInt(length), 2)
  }
  return Buffer.concat([header, payload])
}

function controlFrame(opcode, payload) {
  const length = payload.length
  const header = length < 126 ? Buffer.from([0x80 | opcode, length]) : Buffer.from([0x80 | opcode, 126, length >> 8, length & 0xff])
  return Buffer.concat([header, payload])
}

class Peer {
  constructor(socket) {
    this.socket = socket
    this.buffer = Buffer.alloc(0)
    this.fragments = null
    // How many bytes the fragments held so far add up to: a message can be split into any number
    // of frames, so the cap is on the whole of it, not on one frame.
    this.fragmentBytes = 0
    this.device = null
    // The mouse buttons this phone is holding down right now, so they can be let go for it.
    this.held = new Set()
    this.address = String(socket.remoteAddress || '').replace(/^::ffff:/, '')
    socket.setNoDelay(true)
    socket.on('data', (chunk) => this.read(chunk))
    socket.on('error', () => this.drop())
    socket.on('close', () => this.drop())
  }

  read(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.buffer.length >= 2) {
      const buffer = this.buffer
      const fin = (buffer[0] & 0x80) !== 0
      const opcode = buffer[0] & 0x0f
      const masked = (buffer[1] & 0x80) !== 0
      let length = buffer[1] & 0x7f
      let offset = 2
      if (length === 126) {
        if (buffer.length < 4) return
        length = buffer.readUInt16BE(2)
        offset = 4
      } else if (length === 127) {
        if (buffer.length < 10) return
        length = Number(buffer.readBigUInt64BE(2))
        offset = 10
      }
      if (length > MAX_TEXT) {
        this.drop()
        return
      }
      const mask = masked ? buffer.subarray(offset, offset + 4) : null
      if (masked) offset += 4
      if (buffer.length < offset + length) return
      const payload = Buffer.from(buffer.subarray(offset, offset + length))
      if (mask) {
        for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4]
      }
      this.buffer = buffer.subarray(offset + length)
      if (opcode === 0x8) {
        this.drop()
        return
      }
      if (opcode === 0x9) {
        this.write(controlFrame(0x0a, payload))
        continue
      }
      if (opcode === 0x0a) continue
      if (opcode === 0x1) {
        // A new message replaces anything half-read: its frames can no longer complete.
        this.fragments = null
        this.fragmentBytes = 0
        if (fin) this.message(payload.toString('utf8'))
        else {
          this.fragments = [payload]
          this.fragmentBytes = payload.length
        }
      } else if (opcode === 0x0 && this.fragments) {
        this.fragments.push(payload)
        this.fragmentBytes += payload.length
        // Every frame is capped above, but nothing stopped a phone from sending the rest of a
        // message forever: the frames are held until the last one, so their total is what must be
        // capped or the memory they take has no limit.
        if (this.fragmentBytes > MAX_TEXT) {
          this.drop()
          return
        }
        if (fin) {
          const text = Buffer.concat(this.fragments).toString('utf8')
          this.fragments = null
          this.fragmentBytes = 0
          this.message(text)
        }
      }
    }
  }

  write(buffer) {
    if (this.socket.destroyed || !this.socket.writable) return
    this.socket.write(buffer)
  }

  send(message) {
    this.write(frameText(JSON.stringify(message)))
  }

  message(text) {
    let message
    try {
      message = JSON.parse(text)
    } catch {
      return
    }
    if (!message || typeof message.t !== 'string') return
    try {
      handle(this, message)
    } catch (error) {
      // One message that goes wrong must not take the shell with it: Electron turns an uncaught
      // error here into a modal dialog, and while that is open NetStar Remote answers nothing at all.
      events.emit('warn', `a message from a phone failed: ${error.message}`)
    }
  }

  drop() {
    // A half-read message goes with the peer: nothing else will ever complete it.
    this.fragments = null
    this.fragmentBytes = 0
    if (!this.socket.destroyed) this.socket.destroy()
    if (!peers.delete(this)) return
    releaseButtons(this)
    if (this.device && live.get(this.device.id) === this) {
      live.delete(this.device.id)
      events.emit('devices', list())
    }
  }
}

// --- What a phone may ask for -----------------------------------------------------------------

// The host may hand back undefined for an empty or unformatted clipboard rather than an empty string
// (Electron does), and every caller here wants a string it can measure.
function clipboardText() {
  return String(host.clipboard.read() ?? '')
}

// The launcher's own answers, handed in by the shell: a name, and the function behind it. Empty
// until the shell says what it offers, so a server started on its own (npm run connect) answers
// "not offered" rather than pretending.
let api = {}

function setApi(map) {
  api = map && typeof map === 'object' ? map : {}
}

function handle(peer, message) {
  if (message.t === 'pair') {
    const wait = pairWait(peer)
    if (wait > 0) {
      const minutes = Math.ceil(wait / 60000)
      peer.send({ t: 'denied', reason: `Too many wrong codes from this device. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` })
      return
    }
    if (String(message.code || '').trim() !== code) {
      noteWrongCode(peer)
      peer.send({ t: 'denied', reason: 'That code is not the one on the computer.' })
      return
    }
    wrongCodes.delete(peer.address)
    const device = {
      id: crypto.randomUUID(),
      name: String(message.name || 'Phone').slice(0, 40) || 'Phone',
      token: crypto.randomBytes(24).toString('hex'),
      // Kept on the pairing so Settings → Devices can say when this phone was last here and when it
      // last forwarded a notification, not only whether it is connected at this instant.
      lastSeen: null,
      lastNotify: null,
    }
    devices.push(device)
    peer.device = device
    live.set(device.id, peer)
    noteConnection(peer, device, message)
    save()
    // The code is spent: a screenshot of it cannot pair a second phone.
    newCode()
    peer.send({ t: 'paired', token: device.token, id: device.id, host: os.hostname(), code })
    events.emit('devices', list())
    return
  }

  if (message.t === 'auto') {
    // A phone on this network joins by itself: the app has no code to type, so the computer adds it
    // as a device and hands back the token the page and its notification relay keep. Only a phone
    // on the local network can reach this socket at all.
    const device = {
      id: crypto.randomUUID(),
      name: String(message.name || 'Phone').slice(0, 40) || 'Phone',
      token: crypto.randomBytes(24).toString('hex'),
      lastSeen: null,
      lastNotify: null,
    }
    devices.push(device)
    peer.device = device
    live.set(device.id, peer)
    noteConnection(peer, device, message)
    save()
    peer.send({ t: 'paired', token: device.token, id: device.id, host: os.hostname() })
    events.emit('devices', list())
    return
  }

  if (message.t === 'hello') {
    const token = String(message.token || '')
    const device = devices.find((item) => item.token === token)
    if (!device) {
      peer.send({ t: 'expired' })
      return
    }
    peer.device = device
    live.set(device.id, peer)
    noteConnection(peer, device, message)
    save()
    peer.send({ t: 'welcome', id: device.id, host: os.hostname() })
    events.emit('devices', list())
    return
  }

  if (!peer.device) {
    peer.send({ t: 'denied', reason: 'Pair with the computer first.' })
    return
  }

  // Everything the launcher itself can do, by name: the shell hands in a small map when it starts
  // (library.shelves, library.tiles, library.launch, pad.set), and a phone asks for one of them
  // rather than the server growing a message for every shelf and every control. Only a paired phone
  // gets here, so the map is the computer's own, not the network's.
  if (message.t === 'call') {
    const id = String(message.id || '')
    const method = String(message.method || '')
    const fn = Object.prototype.hasOwnProperty.call(api, method) ? api[method] : null
    if (typeof fn !== 'function') {
      peer.send({ t: 'result', id, ok: false, error: 'That request is not offered.' })
      return
    }
    const args = Array.isArray(message.args) ? message.args : []
    Promise.resolve()
      .then(() => fn(...args))
      .then((value) => peer.send({ t: 'result', id, ok: true, value: value === undefined ? null : value }))
      .catch((error) =>
        peer.send({ t: 'result', id, ok: false, error: String((error && error.message) || error || 'It failed.') }),
      )
    return
  }

  // The phone as a trackpad and a keyboard. Everything here goes through SendInput, so it reaches
  // whatever has the focus, the launcher included.
  if (message.t === 'move') {
    const dx = clamp(message.dx, -400, 400)
    const dy = clamp(message.dy, -400, 400)
    if (dx || dy) inject(() => sendinput.move(dx, dy))
    return
  }

  if (message.t === 'mouse') {
    const name = String(message.button || 'left')
    const button = MOUSE_BUTTONS[name]
    if (!button) return
    inject(() => sendinput.mouse(message.down ? button.down : button.up))
    if (message.down) peer.held.add(name)
    else peer.held.delete(name)
    return
  }

  if (message.t === 'click') {
    const button = MOUSE_BUTTONS[String(message.button || 'left')]
    if (!button) return
    inject(() => {
      sendinput.mouse(button.down)
      sendinput.mouse(button.up)
    })
    return
  }

  if (message.t === 'wheel') {
    const amount = clamp(message.amount, -1800, 1800)
    if (amount) inject(() => sendinput.wheel(amount))
    return
  }

  if (message.t === 'type') {
    const text = String(message.text || '').slice(0, 4000)
    if (text) inject(() => sendinput.typeText(text))
    return
  }

  if (message.t === 'key') {
    const key = vkOf(message.key)
    if (key) inject(() => sendinput.pressOnce(key))
    return
  }

  if (message.t === 'combo') {
    const key = vkOf(message.key)
    const modifiers = (Array.isArray(message.modifiers) ? message.modifiers : []).map(vkOf).filter(Boolean)
    if (key) inject(() => sendinput.press(key, modifiers))
    return
  }

  if (message.t === 'ping') {
    events.emit('ping', { name: peer.device.name })
    return
  }

  if (message.t === 'clip') {
    const text = String(message.text || '').slice(0, MAX_TEXT)
    if (!text) return
    host.clipboard.write(text)
    events.emit('clipboard', { device: { name: peer.device.name }, text })
    return
  }

  if (message.t === 'clip-get') {
    peer.send({ t: 'clip', text: clipboardText().slice(0, MAX_TEXT) })
    return
  }

  if (message.t === 'notify') {
    peer.device.lastNotify = new Date().toISOString()
    save()
    events.emit('notify', {
      title: String(message.title || peer.device.name).slice(0, 64),
      text: String(message.text || '').slice(0, 200),
      // The panel offers a reply to whatever sent this, so the phone travels with the notification.
      device: { id: peer.device.id, name: peer.device.name },
    })
    return
  }

  if (message.t === 'forget') {
    const id = peer.device.id
    devices = devices.filter((item) => item.id !== id)
    save()
    // It stays connected to pair again, but it is not driving anything until it does.
    releaseButtons(peer)
    peer.device = null
    live.delete(id)
    peer.send({ t: 'expired' })
    events.emit('devices', list())
  }
}

// --- HTTP: the app itself ---------------------------------------------------------------------

/**
 * A notification posted by the phone's own background listener, rather than over its socket.
 *
 * Android only keeps a page's WebSocket alive while the page is on screen, so the installed app posts
 * each notification here instead: one small request, authenticated with the pairing token, that works
 * whether or not the app is open. The phone's service is bound by Android whenever a notification is
 * posted, so nothing has to be kept running for this to arrive.
 */
function receiveNotification(request, response) {
  const refuse = (status, reason) => {
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end(reason)
  }

  if (request.method !== 'POST') {
    refuse(405, 'POST only')
    return
  }

  let body = ''
  request.setEncoding('utf8')
  request.on('data', (chunk) => {
    body += chunk
    // A notification is a title and a line of text; anything larger is not one.
    if (body.length > 8000) request.destroy()
  })
  request.on('error', () => {
    try {
      response.destroy()
    } catch {
      // already gone
    }
  })
  request.on('end', () => {
    let message = null
    try {
      message = JSON.parse(body)
    } catch {
      message = null
    }
    if (message === null || typeof message !== 'object') {
      refuse(400, 'Expected JSON')
      return
    }

    const device = devices.find((item) => item.token === String(message.token || ''))
    if (device === undefined) {
      refuse(401, 'That token is not a paired phone')
      return
    }

    const title = String(message.title || device.name).slice(0, 64)
    const text = String(message.text || '').slice(0, 200)
    if (title.length === 0 && text.length === 0) {
      refuse(400, 'Nothing to relay')
      return
    }

    device.lastSeen = new Date().toISOString()
    device.lastNotify = device.lastSeen
    save()
    events.emit('notify', { title, text, device: { id: device.id, name: device.name } })
    events.emit('devices', list())
    response.writeHead(204)
    response.end()
  })
}

function serve(request, response) {
  let url
  try {
    url = new URL(request.url || '/', 'http://localhost')
  } catch {
    response.writeHead(400)
    response.end('Bad request')
    return
  }

  // The installed app's background listener posts here; everything else is the page.
  // The phone's colours, before it has paired: the launcher's accent, palette and typeface, as the
  // computer has them now. A failure here is an empty theme, and the page keeps its own colours.
  if (url.pathname === '/theme.json') {
    let theme = {}
    try {
      theme = (typeof host.theme === 'function' ? host.theme() : null) || {}
    } catch {
      theme = {}
    }
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    response.end(JSON.stringify(theme))
    return
  }
  if (url.pathname === '/notify') {
    receiveNotification(request, response)
    return
  }
  // The picture of what is playing. It is kept out of the answers the phone asks for, so a phone
  // that asks every two seconds carries the track and not the album art with it.
  if (url.pathname === '/now-art') {
    let picture = null
    try {
      picture = typeof host.artwork === 'function' ? host.artwork() : null
    } catch {
      picture = null
    }
    if (!picture || !picture.bytes || !picture.bytes.length) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('No picture')
      return
    }
    response.writeHead(200, {
      'Content-Type': picture.type || 'image/jpeg',
      'Content-Length': picture.bytes.length,
      'Cache-Control': 'no-store',
    })
    response.end(picture.bytes)
    return
  }

  // The app itself, so a phone needs no internet to install it.
  if (url.pathname === '/netstar-remote.apk') {
    serveApp(response)
    return
  }
  // The path comes from the network, and an escape that is not a character — /%E0%A4%A, say — makes
  // decodeURIComponent throw. That throw reached the uncaught-exception handler and ended the whole
  // shell, so a bad address is answered like any other bad request instead.
  let name
  try {
    name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.replace(/^\/+/, ''))
  } catch {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('Bad request')
    return
  }
  const file = path.join(WEB_ROOT, name)
  const type = TYPES[path.extname(file).toLowerCase()]
  if (!type || path.relative(WEB_ROOT, file).startsWith('..')) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('Not found')
    return
  }
  fs.readFile(file, (error, data) => {
    if (error) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Not found')
      return
    }
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Length': data.length,
      // The phone's service worker keeps its own copy for offline use. The page itself is never to be
      // stored by the browser's cache, so a new build is what the next load asks for.
      'Cache-Control': 'no-store',
    })
    response.end(data)
  })
}

function upgrade(request, socket) {
  let pathname = '/'
  try {
    pathname = new URL(request.url || '/', 'http://localhost').pathname
  } catch {
    socket.destroy()
    return
  }
  const key = request.headers['sec-websocket-key']
  if (pathname !== '/ws' || !key) {
    socket.destroy()
    return
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64')
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  )
  peers.add(new Peer(socket))
}

// --- Lifecycle --------------------------------------------------------------------------------

// The search listener. It sits on its own port, apart from the web server, and it answers only the
// probe. A network that refuses the listener costs only the search: the app still works by address.
let discovery = null

function startDiscovery() {
  if (discovery) return
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  discovery = socket
  socket.on('error', (error) => {
    events.emit('warn', `the phone search is off: ${error.message}`)
    try {
      socket.close()
    } catch {}
    if (discovery === socket) discovery = null
  })
  socket.on('message', (message, remote) => {
    const text = message.toString('utf8').trim()
    if (text !== DISCOVERY_PROBE && text !== `${DISCOVERY_PROBE} FIND`) return
    // The address the phone reached is the address to open: the reply says the port and the name,
    // and the app shows that address beside them.
    const reply = JSON.stringify({ t: 'netstar-remote', name: os.hostname(), port: PORT })
    socket.send(reply, remote.port, remote.address, () => {})
  })
  socket.bind(DISCOVERY_PORT, '0.0.0.0', () => {
    try {
      socket.setBroadcast(true)
    } catch {}
  })
}

function stopDiscovery() {
  const socket = discovery
  discovery = null
  if (!socket) return
  try {
    socket.close()
  } catch {}
}

function start() {
  if (server) return { ok: true, port: PORT }
  useElectronHost()
  load()
  newCode()
  server = http.createServer(serve)
  server.on('upgrade', upgrade)
  server.on('error', (error) => {
    events.emit('warn', error.code === 'EADDRINUSE' ? `port ${PORT} is already in use` : error.message)
  })
  server.listen(PORT, '0.0.0.0', async () => {
    const bound = server.address()
    // The port as it actually came up, not as it was asked for: where something keeps servers on
    // this machine, 0.0.0.0 turns into 127.0.0.1 and a phone cannot reach the app at all.
    localOnly = Boolean(bound && (bound.address === '127.0.0.1' || bound.address === '::1'))
    routed = await probeAddress()
    shownAddress = address()
    if (localOnly) {
      // Said plainly, with no address and no code: both would be for a phone that cannot arrive.
      console.warn(
        'NetStar Remote: only this computer can reach the phone app — port 8787 came up on 127.0.0.1 instead of the network, so there is no address or pairing code to give a phone. Start NetStar Launcher without the listener hook that keeps servers on this machine and both come back.',
      )
    } else {
      console.log(`NetStar Remote: http://${address()}:${PORT} · code ${code}`)
      // The address is only settled once the route has been probed, so the QRs are drawn after that.
      refreshQr()
      // A new release should reach the first phone that asks, not the second.
      lookForNewerApp()
    }
    events.emit('devices', list())
    if (!addressTimer) addressTimer = setInterval(refreshAddress, ADDRESS_CHECK_MS)
    // A phone with no address can look for this computer instead of being told where it is.
    startDiscovery()
  })
  return { ok: true, port: PORT }
}

function stop() {
  stopDiscovery()
  clearInterval(addressTimer)
  addressTimer = null
  for (const peer of [...peers]) peer.drop()
  peers.clear()
  live.clear()
  if (server) {
    server.close()
    server = null
  }
}

function rotateCode() {
  newCode()
  events.emit('devices', list())
  return state()
}

function removeDevice(id) {
  const device = devices.find((item) => item.id === String(id || ''))
  if (!device) return state()
  devices = devices.filter((item) => item !== device)
  const peer = live.get(device.id)
  if (peer) {
    peer.send({ t: 'expired' })
    peer.device = null
    peer.drop()
  }
  live.delete(device.id)
  save()
  events.emit('devices', list())
  return state()
}

// A phone is named when it pairs, and "Android phone" says nothing once there are two of them.
// Renaming keeps the pairing: the token, the history and the open connection stay as they are.
function renameDevice(id, name) {
  const device = devices.find((item) => item.id === String(id || ''))
  if (!device) return state()
  const wanted = String(name || '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 40)
  if (!wanted) return state()
  device.name = wanted
  const peer = live.get(device.id)
  if (peer) peer.send({ t: 'renamed', name: wanted })
  save()
  events.emit('devices', list())
  return state()
}

// Every phone at once: each is told it expired before its entry goes, so a phone still open pairs
// again instead of retrying a token the computer has dropped.
function removeAllDevices() {
  for (const device of devices) {
    const peer = live.get(device.id)
    if (peer) {
      peer.send({ t: 'expired' })
      peer.device = null
      peer.drop()
    }
    live.delete(device.id)
  }
  devices = []
  save()
  events.emit('devices', list())
  return state()
}

// An answer to a notification, sent back to the phone that raised it. It carries the notification's
// title so the phone can say what is being answered.
function reply(deviceId, title, text) {
  const device = devices.find((item) => item.id === String(deviceId || ''))
  if (!device) return { ok: false, reason: 'That phone is not paired any more.' }
  const peer = live.get(device.id)
  // The peer can still be listed for a moment after its socket has gone: say so rather than claim a
  // reply was sent into a closed connection.
  if (!peer || peer.socket.destroyed) return { ok: false, reason: `${device.name} is not connected right now.` }
  // An answer is a line or two, not a clipboard: it is capped well below one so a stray paste cannot
  // put a wall of text on a phone screen.
  const body = String(text || '').trim().slice(0, REPLY_MAX)
  if (!body) return { ok: false, reason: 'Type a reply first.' }
  peer.send({ t: 'reply', title: String(title || '').slice(0, 64), text: body })
  return { ok: true, name: device.name }
}

function sendClipboard(text) {
  // No text means this computer's clipboard: the Devices pane's button sends what is on it, and the
  // host is the only thing that knows where that clipboard lives.
  const value = String(text || clipboardText()).slice(0, MAX_TEXT)
  if (!value) return 0
  let sent = 0
  for (const device of devices) {
    const peer = live.get(device.id)
    if (!peer) continue
    peer.send({ t: 'clip', text: value })
    sent += 1
  }
  return sent
}

function ping() {
  let sent = 0
  for (const device of devices) {
    const peer = live.get(device.id)
    if (!peer) continue
    peer.send({ t: 'ping' })
    sent += 1
  }
  return sent
}

module.exports = {
  configure,
  setApi,
  setTheme,
  setArtwork,
  start,
  stop,
  state,
  list,
  rotateCode,
  removeDevice,
  removeAllDevices,
  renameDevice,
  sendClipboard,
  reply,
  ping,
  checkApp,
  on: (event, listener) => events.on(event, listener),
}
