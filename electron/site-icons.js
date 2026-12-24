'use strict'

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { app } = require('electron')

// The site logos, as files in one folder: `<host>.png`, `<host>.svg`, `<host>.webp`, `<host>.ico`,
// `<host>.jpg` or `<host>.gif`. They are kept in the repository and pulled down once, so every launch
// after the first reads them from the folder and no tile waits on a site to answer. The files are the
// full-size art, so a tile draws them sharp at any size, and nothing here ever writes over the folder
// after the first unpack.
//
// A site with no file falls back to the fetched favicon and then to its initial (see apps.js), and a
// download that fails leaves that chain in place rather than an empty shelf.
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

const icons = new Map() // host -> data URL
const listeners = new Set()
let loading = null
let downloading = false

function iconDir() {
  return path.join(app.getPath('userData'), 'site-icons')
}

function hostOf(url) {
  try {
    return new URL(String(url || '')).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** The logo for a site, as a data URL, or '' while there is none. */
function peek(url) {
  const host = hostOf(url)
  if (!host) return ''
  return icons.get(host) || ''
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

// Reads the folder into memory once. It is a lookup per site after this, so building the whole list
// of sites costs nothing on the network and one read per file.
async function readFolder() {
  let names = []
  try {
    names = await fsp.readdir(iconDir())
  } catch {
    return 0
  }
  let read = 0
  for (const name of names) {
    const extension = path.extname(name).toLowerCase()
    const type = MIME[extension]
    if (!type) continue
    const host = path.basename(name, path.extname(name)).toLowerCase()
    if (!host || icons.has(host)) continue
    try {
      const bytes = await fsp.readFile(path.join(iconDir(), name))
      icons.set(host, `data:${type};base64,${bytes.toString('base64')}`)
      read += 1
    } catch {
      // a file that cannot be read is skipped; the site keeps its fallback
    }
  }
  return read
}

function unpack(zip, folder) {
  return new Promise((resolve, reject) => {
    // Windows 11 has Expand-Archive, and NetStar Shell runs nowhere else. It is one unpack of one file,
    // so a hand-written zip reader would be more code to get wrong.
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
    const zip = path.join(app.getPath('temp'), `netstar-site-icons-${Date.now()}.zip`)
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

module.exports = { load, peek, count, onChange, iconDir, FORMATS }
