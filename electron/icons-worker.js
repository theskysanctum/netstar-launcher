'use strict'

// Runs in a separate Node/Electron process, the way bluetooth-pair-worker.js does. Fetching an
// icon means up to seven requests to a site that may be slow, down or behind a challenge, and then
// decoding what it answers — none of that belongs on the launcher's main process, which draws the
// bar, governs the windows and answers the controller. This process only fetches icons: it reads
// favicon-cache.json once, fetches what the launcher asks for a few at a time, and is the file's
// only writer, so two icons landing at the same moment cannot lose each other.
//
//   electron.exe icons-worker.js <cache path>   (with ELECTRON_RUN_AS_NODE=1)
//
// To the launcher on stdout: {"ev":"icons","icons":[[origin,{icon,at}],…]} while it reads the
// cache, then {"ev":"ready"}, then {"ev":"icon","origin","icon","at"} for each icon that changed.
// From it on stdin: {"op":"fetch","urls":[…]} and {"op":"stop"}.

const path = require('node:path')
const { readJson, writeJson } = require('./store-file')

const file = String(process.argv[2] || '')
const TTL_MS = 7 * 24 * 60 * 60 * 1000
const TIMEOUT_MS = 2500
const MAX_BYTES = 512 * 1024
const MAX_HTML = 400 * 1024
const BATCH = 6
const PAUSE_MS = 140
const SAVE_MS = 4000
// A tile draws its icon at 34 points, so anything under this is stretched on a high-density screen
// and reads as a blur. Such an icon is turned down and the next source is asked instead; a site with
// nothing larger wears its initial, which is sharp at any size.
const MIN_SIDE = 48

const cache = new Map() // origin -> { icon: data URL or '', at: ms }
const queue = [] // origins still to look at, in the order they were asked for
const queued = new Set() // origins already in the queue, so one site is asked once
const asked = new Set() // origins looked at during this run, so a failure is not retried
let busy = false
let saveTimer = null
let stopping = false

function say(payload) {
  try {
    process.stdout.write(`${JSON.stringify(payload)}\n`)
  } catch {
    // the launcher is gone; the cache on disk is still worth writing below
  }
}

function originOf(url) {
  try {
    return new URL(String(url || '')).origin
  } catch {
    return ''
  }
}

function hostOf(origin) {
  try {
    return new URL(String(origin || '')).hostname.toLowerCase()
  } catch {
    return ''
  }
}

// The width and height an icon file declares, read from its own header. Null when the format is not
// one of those read here, which is not a reason to turn the icon down.
function sizeOf(dataUrl) {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(String(dataUrl || ''))
  if (!match) return null
  const type = match[1].toLowerCase()
  // A vector icon has no size to be short of.
  if (type.includes('svg')) return { width: 1024, height: 1024 }
  let buffer = null
  try {
    buffer = Buffer.from(match[2], 'base64')
  } catch {
    return null
  }
  if (buffer.length < 24) return null
  // PNG: the IHDR chunk holds both sides as 32-bit big-endian numbers.
  if (buffer[0] === 0x89 && buffer.toString('ascii', 1, 4) === 'PNG') {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  }
  // GIF: the logical screen size, 16-bit little-endian.
  if (buffer.toString('ascii', 0, 3) === 'GIF') {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) }
  }
  // ICO: one entry per size, and the largest is the one worth having. A zero side means 256.
  if (buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1 && buffer[3] === 0) {
    const count = buffer.readUInt16LE(4)
    let best = 0
    for (let index = 0; index < count; index += 1) {
      const at = 6 + index * 16
      if (at + 2 > buffer.length) break
      best = Math.max(best, buffer[at] === 0 ? 256 : buffer[at], buffer[at + 1] === 0 ? 256 : buffer[at + 1])
    }
    return best ? { width: best, height: best } : null
  }
  // JPEG: walk the markers to the frame header, which carries the size.
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let at = 2
    while (at + 9 < buffer.length) {
      if (buffer[at] !== 0xff) {
        at += 1
        continue
      }
      const marker = buffer[at + 1]
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        at += 2
        continue
      }
      const length = buffer.readUInt16BE(at + 2)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: buffer.readUInt16BE(at + 5), width: buffer.readUInt16BE(at + 7) }
      }
      at += 2 + length
    }
    return null
  }
  return null
}

// Whether an icon is too small to draw sharp. An icon whose size cannot be read is kept: a guess
// against it would throw away good artwork.
function tooSmall(dataUrl) {
  const size = sizeOf(dataUrl)
  if (!size) return false
  return Math.max(size.width || 0, size.height || 0) < MIN_SIDE
}

async function download(url) {
  try {
    const response = await fetch(new URL(url).toString(), { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!response || !response.ok) return ''
    const type = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!type.startsWith('image/')) return ''
    const buffer = Buffer.from(await response.arrayBuffer())
    if (!buffer.length || buffer.length > MAX_BYTES) return ''
    const icon = `data:${type};base64,${buffer.toString('base64')}`
    return tooSmall(icon) ? '' : icon
  } catch {
    return ''
  }
}

// The icon a page points at itself: <link rel="icon">, "shortcut icon", apple-touch-icon, in
// whatever form. This is where sites that do not serve /favicon.ico keep their artwork.
async function iconFromPage(origin) {
  let html = ''
  try {
    const response = await fetch(`${origin}/`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!response || !response.ok) return ''
    const type = String(response.headers.get('content-type') || '').toLowerCase()
    if (type && !type.includes('html')) return ''
    html = (await response.text()).slice(0, MAX_HTML)
  } catch {
    return ''
  }

  // The largest icon the page offers is asked for first: an apple-touch-icon is usually 180 points,
  // a "sizes" list names its own, and a vector icon is sharp at any size. A mask icon is a single
  // flat colour meant to be tinted, so it comes last.
  const hrefs = []
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const rel = (tag.match(/\brel\s*=\s*["']?([^"'>]+)["']?/i) || [])[1] || ''
    if (!/\bicon\b/i.test(rel) && !/apple-touch-icon/i.test(rel)) continue
    const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1]
    if (!href) continue
    let score = 0
    if (/apple-touch-icon/i.test(rel)) score += 1000
    const sizes = (tag.match(/\bsizes\s*=\s*["']?([^"'>]+)["']?/i) || [])[1] || ''
    for (const one of sizes.split(/\s+/)) {
      const match = /^(\d+)x(\d+)$/i.exec(one)
      if (match) score = Math.max(score, Number(match[1]))
    }
    if (/\.svg(?:[?#]|$)/i.test(href)) score += 500
    if (/mask-icon/i.test(rel)) score -= 2000
    try {
      hrefs.push({ href: new URL(href, `${origin}/`).toString(), score })
    } catch {
      // a link that does not resolve is not an icon
    }
  }
  hrefs.sort((one, two) => two.score - one.score)
  for (const one of hrefs.slice(0, 6)) {
    const icon = await download(one.href)
    if (icon) return icon
  }
  return ''
}

async function fetchIcon(origin) {
  // The well-known address first, then whatever the page declares, then the usual alternatives,
  // and only then the third-party services, which answer for the sites they already know.
  const direct = await download(`${origin}/favicon.ico`)
  if (direct) return direct

  const declared = await iconFromPage(origin)
  if (declared) return declared

  for (const name of ['/apple-touch-icon.png', '/favicon.png', '/favicon.svg']) {
    const icon = await download(`${origin}${name}`)
    if (icon) return icon
  }

  // The services last, and at the largest size Google will hand over: its answer is a scaled copy of
  // the site's own icon, so a small one here is the site's own small icon again.
  const host = hostOf(origin)
  const [google, duck] = await Promise.all([
    download(`https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(host)}`),
    download(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`),
  ])
  return google || duck || ''
}

function stale(origin) {
  const entry = cache.get(origin)
  if (!entry) return true
  // An icon kept from before the size rule is asked for again, so a fuzzy one is replaced once
  // rather than waiting out its week.
  if (entry.icon && tooSmall(entry.icon)) return true
  return Date.now() - (entry.at || 0) > TTL_MS
}

async function fetchOrigin(origin) {
  const previous = (cache.get(origin) || {}).icon || ''
  // Nothing to be had: the old icon stays and the site is left alone for a while, so the failure is
  // remembered with a date rather than asked again on the next launch.
  const icon = (await fetchIcon(origin)) || previous
  const at = Date.now()
  cache.set(origin, { icon, at })
  saveLater()
  if (!icon || icon === previous) return
  say({ ev: 'icon', origin, icon, at })
}

async function work() {
  if (busy) return
  busy = true
  try {
    while (queue.length && !stopping) {
      const batch = queue.splice(0, BATCH)
      for (const origin of batch) queued.delete(origin)
      await Promise.all(batch.map((origin) => fetchOrigin(origin).catch(() => {})))
      // A pause between batches keeps the fetches from flooding a network the launcher is also using.
      if (queue.length && !stopping) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
    }
  } finally {
    busy = false
  }
}

function ask(urls) {
  for (const url of Array.isArray(urls) ? urls : [urls]) {
    const origin = originOf(url)
    if (!origin || queued.has(origin) || asked.has(origin) || !stale(origin)) continue
    asked.add(origin)
    queued.add(origin)
    queue.push(origin)
  }
  work().catch(() => {})
}

async function save() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  const data = {}
  for (const [origin, entry] of cache) {
    if (entry && Number.isFinite(entry.at)) data[origin] = { icon: entry.icon || '', at: entry.at }
  }
  // No backup copy: a lost or unreadable cache is filled again from the sites, so a second 46 MB
  // file beside it buys nothing.
  await writeJson(file, data, { backup: false }).catch(() => {})
}

// A batch of icons used to rewrite the whole cache once per icon; the write is now one per few
// seconds, and the flush on the way out covers the rest.
function saveLater() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    save().catch(() => {})
  }, SAVE_MS)
}

async function finish() {
  if (stopping) return
  stopping = true
  await save()
  process.exit(0)
}

async function load() {
  const data = await readJson(file, null)
  for (const [key, value] of Object.entries(data || {})) {
    const origin = key.includes('://') ? key : `https://${key}`
    if (typeof value === 'string' && value.startsWith('data:image/')) {
      // Written before icons had a date: treat it as old and refresh it in the background.
      cache.set(origin, { icon: value, at: 0 })
    } else if (value && typeof value.at === 'number') {
      const icon = typeof value.icon === 'string' && value.icon.startsWith('data:image/') ? value.icon : ''
      cache.set(origin, { icon, at: Number(value.at) || 0 })
    }
  }
  // Sent in chunks: the whole cache is a few megabytes of data URLs, and one line of that is a
  // spike on both sides for no reason.
  const entries = [...cache]
  for (let index = 0; index < entries.length; index += 100) {
    say({ ev: 'icons', icons: entries.slice(index, index + 100) })
  }
  say({ ev: 'ready' })
}

let buffered = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buffered += chunk
  let newline = buffered.indexOf('\n')
  while (newline >= 0) {
    const line = buffered.slice(0, newline).trim()
    buffered = buffered.slice(newline + 1)
    newline = buffered.indexOf('\n')
    if (!line) continue
    let message = null
    try {
      message = JSON.parse(line)
    } catch {
      continue
    }
    if (message && message.op === 'fetch') ask(message.urls)
    else if (message && message.op === 'stop') finish()
  }
})
// The launcher has gone: whatever is still queued is dropped, and what has landed is written out.
process.stdin.on('end', finish)
process.stdin.on('error', finish)

load().catch(() => say({ ev: 'ready' }))
