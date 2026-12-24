'use strict'

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { spawn } = require('node:child_process')

// Electron is loaded only when the running app needs it, so the unit tests can require this module
// under plain Node where the electron package has no runtime.
let electronModule = null
function getElectron() {
  if (!electronModule) electronModule = require('electron')
  return electronModule
}

// The site logos, as files in one folder: `<host>.png`, `<host>.svg`, `<host>.webp`, `<host>.ico`,
// `<host>.jpg` or `<host>.gif`. They are kept in the repository and pulled down once, so every launch
// after the first reads them from the folder and no tile waits on a site to answer. The files are the
// full-size art, so a tile draws them sharp at any size, and nothing here ever writes over the folder
// after the first unpack.
//
// A site with no file falls back to the fetched favicon and then to its initial (see apps.js), and a
// download that fails leaves that chain in place rather than an empty shelf.
//
// The page receives short netstar-icon:// URLs instead of megabytes of base64, and the files are
// served from the folder through a local protocol route. Reading the folder only reads its file
// names; the bytes are read when a tile asks for one.
// A mirror can be named for a test or a local copy of the bundle; the release asset is the default.
const BUNDLE =
  process.env.NETSTAR_SITE_ICONS_URL ||
  'https://github.com/theskysanctum/netstar-launcher/releases/download/site-icons/site-icons.zip'
const MARKER = '.ready'
const TIMEOUT_MS = 120000
const FORMATS = ['.png', '.svg', '.webp', '.jpg', '.gif', '.ico']
const MIME = {
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
}
const SCHEME = 'netstar-icon'
const ICON_HOST = 'site'

const icons = new Map() // host -> file name in the folder
const listeners = new Set()
let loading = null
let downloading = false
let served = false

function iconDir() {
  return path.join(getElectron().app.getPath('userData'), 'site-icons')
}

function hostOf(url) {
  try {
    return new URL(String(url || '')).hostname.toLowerCase()
  } catch {
    return ''
  }
}

// The short local URL a tile uses for one logo file.
function iconUrl(name) {
  return `${SCHEME}://${ICON_HOST}/${encodeURIComponent(name)}`
}

// A logo file name is a plain file in the folder with a known image extension. Anything with a path
// separator, a parent reference or an unknown type is refused.
function safeIconName(value) {
  const name = String(value || '')
  if (!name || name === '.' || name === '..') return ''
  if (name.includes('/') || name.includes('\\') || name.includes('\0')) return ''
  if (path.basename(name) !== name) return ''
  if (!MIME[path.extname(name).toLowerCase()]) return ''
  return name
}

// Maps logo file names to host -> file name. The first file for a host wins, as it did when the
// folder was read into memory.
function iconMapFromNames(names) {
  const map = new Map()
  for (const name of names) {
    const extension = path.extname(name).toLowerCase()
    if (!MIME[extension]) continue
    const host = path.basename(name, path.extname(name)).toLowerCase()
    if (!host || map.has(host)) continue
    map.set(host, name)
  }
  return map
}

/** The logo for a site, as a short local URL, or '' while there is none. */
function peek(url) {
  const host = hostOf(url)
  if (!host) return ''
  const name = icons.get(host)
  return name ? iconUrl(name) : ''
}

/** How many logos the folder holds, for the log and for a check. */
function count() {
  return icons.size
}

// Called once the folder has been read after a download, so whoever is showing the sites can draw
// them with the logos that just arrived.
function onChange(callback) {
  listeners.add(callback)
}

function notify() {
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      // a listener that throws must not stop the others
    }
  }
}

// Reads the folder's file names into memory once. It is a lookup per site after this, and the image
// files are not read until the page asks for one.
async function readFolder() {
  let names = []
  try {
    names = await fsp.readdir(iconDir())
  } catch {
    return 0
  }
  for (const [host, name] of iconMapFromNames(names)) {
    if (!icons.has(host)) icons.set(host, name)
  }
  return icons.size
}

function unpack(zip, folder) {
  return new Promise((resolve, reject) => {
    // Windows 11 has Expand-Archive, and NetStar Launcher runs nowhere else. It is one unpack of one
    // file, so a hand-written zip reader would be more code to get wrong.
    const script = `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${folder.replace(/'/g, "''")}' -Force`
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: 'ignore',
    })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Expand-Archive ended with ${code}`))))
  })
}

// The one download. A marker file says it is done, so the folder is not fetched again, and a failed
// download leaves no marker, so the next launch tries again.
async function download() {
  if (downloading) return
  downloading = true
  try {
    const response = await fetch(BUNDLE, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!response || !response.ok) return
    const bytes = Buffer.from(await response.arrayBuffer())
    if (!bytes.length) return
    await fsp.mkdir(iconDir(), { recursive: true })
    const zip = path.join(getElectron().app.getPath('temp'), `netstar-site-icons-${Date.now()}.zip`)
    await fsp.writeFile(zip, bytes)
    try {
      await unpack(zip, iconDir())
    } finally {
      await fsp.rm(zip, { force: true }).catch(() => {})
    }
    await fsp.writeFile(path.join(iconDir(), MARKER), String(Date.now()))
  } catch {
    // no network, no release, no unpacker: the fallbacks draw the tiles as they did before
  } finally {
    downloading = false
  }
}

/**
 * Reads the folder, and fetches the bundle the first time when the folder is empty.
 *
 * Resolves as soon as the folder has been read. The download is left to run behind this call: it
 * takes the better part of a minute on a first launch, and the shelves must not wait on it. Tiles
 * drawn in the meantime wear their fallbacks and fill in when the logos land (onChange).
 */
function load() {
  if (loading) return loading
  loading = (async () => {
    const read = await readFolder()
    if (read > 0) return
    if (fs.existsSync(path.join(iconDir(), MARKER))) return
    download()
      .then(async () => {
        if ((await readFolder()) > 0) notify()
      })
      .catch(() => {
        // the fallbacks stay, and the next launch tries again
      })
  })()
  return loading
}

// Serves one logo file from the folder through netstar-icon://site/<file>. The protocol handler is
// registered once, after the app is ready.
async function handleRequest(request) {
  const notFound = () => new Response('Not found', { status: 404 })
  try {
    const url = new URL(request.url)
    if (url.hostname !== ICON_HOST) return notFound()
    const name = safeIconName(decodeURIComponent(url.pathname.replace(/^\/+/, '')))
    if (!name) return notFound()
    const bytes = await fsp.readFile(path.join(iconDir(), name))
    return new Response(bytes, {
      headers: {
        'content-type': MIME[path.extname(name).toLowerCase()],
        'cache-control': 'public, max-age=3600',
      },
    })
  } catch {
    return notFound()
  }
}

function serve() {
  if (served) return
  served = true
  getElectron().protocol.handle(SCHEME, handleRequest)
}

module.exports = {
  load,
  peek,
  count,
  onChange,
  iconDir,
  FORMATS,
  scheme: SCHEME,
  serve,
  _internal: { hostOf, iconUrl, safeIconName, iconMapFromNames },
}
