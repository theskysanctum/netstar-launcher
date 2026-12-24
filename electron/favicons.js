'use strict'

const path = require('node:path')
const { spawn } = require('node:child_process')
const { app } = require('electron')

// A website's own icon, kept as a data URL so it can be drawn inside NetStar Shell (whose pages may not
// load remote images) and shown on the bar without a round trip each time.
//
// The fetching runs in icons-worker.js, its own Node process: this side only reads the copy the
// worker hands over and hands the tiles that copy, so nothing here ever waits on the network,
// decodes an image or writes the cache. Icons older than a week are fetched again so a site that
// redesigns its icon updates eventually, but the old one stays on screen until the new one arrives,
// and a site with no icon to be had is remembered for the week too rather than asked again on every
// launch. The worker keeps to its own pace, a few sites at a time, and it is the only writer of the
// cache file, so two icons landing at the same moment cannot lose each other.
const WORKER = path.join(__dirname, 'icons-worker.js')
const START_TIMEOUT_MS = 5000

// Cache keys are origins ("https://example.com"), so two schemes or ports never collide.
const cache = new Map() // origin -> { icon: data URL or '', at: ms }, mirrored from the worker
const listeners = new Set()
let worker = null
let loading = null
let output = ''
let dead = false
// Whether icons reached this side before the worker said it was ready. The cache is tens of
// megabytes, so the wait for it can end while the rest is still arriving.
let streamed = false

function cachePath() {
  return path.join(app.getPath('userData'), 'favicon-cache.json')
}

function originOf(url) {
  try {
    return new URL(String(url || '')).origin
  } catch {
    return ''
  }
}

function hostOf(url) {
  try {
    return new URL(String(url || '')).hostname.toLowerCase()
  } catch {
    return ''
  }
}

// Called whenever a newly fetched icon has been stored, with the origin it belongs to.
function onChange(callback) {
  listeners.add(callback)
}

function notify(origin) {
  for (const listener of listeners) {
    try {
      listener(origin)
    } catch {
      // a listener that throws must not stop the others
    }
  }
}

function take(entry) {
  if (!entry || typeof entry !== 'object') return
  const origin = String(entry[0] || '')
  const value = entry[1] || {}
  if (!origin) return
  const icon = typeof value.icon === 'string' && value.icon.startsWith('data:image/') ? value.icon : ''
  cache.set(origin, { icon, at: Number(value.at) || 0 })
}

function handle(line, ready) {
  let message = null
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  if (!message || typeof message !== 'object') return
  if (message.ev === 'icons') {
    for (const entry of message.icons || []) take(entry)
    if ((message.icons || []).length) streamed = true
    return
  }
  if (message.ev === 'ready') {
    ready()
    // The hand-over can outlast the wait for it. Listeners are told once it is all here, so the
    // tiles built in the meantime take their real icons in place of the initials they were given.
    if (streamed) {
      streamed = false
      notify('')
    }
    return
  }
  if (message.ev !== 'icon' || !message.origin) return
  const origin = String(message.origin)
  const icon = typeof message.icon === 'string' ? message.icon : ''
  const previous = (cache.get(origin) || {}).icon || ''
  cache.set(origin, { icon, at: Number(message.at) || Date.now() })
  if (icon && icon !== previous) notify(origin)
}

// Starts the worker once. Resolves when it has handed over the cache it read, or after a few
// seconds without it — a launcher that cannot start the worker still draws its tiles, with the
// initial in place of the icons it would have had.
function start() {
  if (loading) return loading
  // A worker that ended before it ever handed over its cache is not started again: the launcher
  // draws initials instead, rather than spawning a process per request that never answers.
  if (dead) return Promise.resolve()
  loading = new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve()
    }
    const timer = setTimeout(finish, START_TIMEOUT_MS)
    let child = null
    try {
      child = spawn(process.execPath, [WORKER, cachePath()], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      })
    } catch {
      dead = true
      clearTimeout(timer)
      finish()
      return
    }
    worker = child
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      output += chunk
      let newline = output.indexOf('\n')
      while (newline >= 0) {
        const line = output.slice(0, newline).trim()
        output = output.slice(newline + 1)
        newline = output.indexOf('\n')
        if (line) handle(line, () => {
          clearTimeout(timer)
          finish()
        })
      }
    })
    child.on('error', () => {
      dead = true
      clearTimeout(timer)
      finish()
    })
    child.stdin.on('error', () => {
      // the worker has gone; the next request starts another
    })
    child.on('exit', () => {
      if (!settled) dead = true
      clearTimeout(timer)
      finish()
      worker = null
      loading = null
      output = ''
    })
  })
  return loading
}

function send(payload) {
  if (!worker || !worker.stdin.writable) return
  try {
    worker.stdin.write(`${JSON.stringify(payload)}\n`)
  } catch {
    // the worker has gone; the next request starts another
  }
}

// The launcher's copy of the cache, read by the worker. Awaited before tiles are drawn, so the
// icons that were already cached are there on the first frame.
function load() {
  return start()
}

// The icon already known for a site, without touching the network. '' while there is none.
function peek(url) {
  const origin = originOf(url)
  if (!origin) return ''
  return (cache.get(origin) || {}).icon || ''
}

// Asks the worker for this site's icon when it has none, or when it is old. Returns at once: the
// worker fetches a few at a time and keeps to its own pace, so asking for a whole catalogue does
// not put a burst of requests on the network, and nothing here waits for an answer.
function refresh(url) {
  if (!originOf(url)) return Promise.resolve()
  const started = start()
  send({ op: 'fetch', urls: [url] })
  return started
}

// Anything without an icon of its own — a site behind a verification page, a window whose program
// NetStar Shell cannot read — still gets one: its initial in a shade of grey, so it sits with the rest of
// the black-and-white icon set.
function letterFor(label, seed) {
  const text = String(label || '').trim() || '?'
  const initial = text.charAt(0).toUpperCase()
  let hash = 0
  for (const character of String(seed || '') || text) hash = (hash * 31 + character.charCodeAt(0)) % 360
  const shade = 18 + (hash % 12)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" rx="16" fill="rgb(${shade},${shade + 2},${shade + 5})"/>` +
    `<text x="32" y="43" text-anchor="middle" font-family="Segoe UI, Inter, Arial, sans-serif" ` +
    `font-size="34" font-weight="600" fill="#f2f5f9">${initial}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function letter(url, name) {
  const host = hostOf(url)
  return letterFor(name || host, host)
}

module.exports = { load, peek, refresh, letter, letterFor, onChange }
