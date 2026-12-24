'use strict'

// What the computer is playing, for the phone's media remote: the title, the artist, the app and the
// picture the player offers — album art for music, the poster frame for a film.
//
// The reading is done by scripts/media-session.ps1, a long-lived helper that asks Windows' own media
// session — the one the volume flyout shows — and prints one JSON line each time anything changes.
// This turns those lines into the small answer a phone asks for, and keeps the picture apart: the
// bytes are held here and served once per track at /now-art, so a phone that polls does not carry a
// picture through every answer.

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const { app } = require('electron')

const player = require('./player')

const IDLE = {
  idle: true,
  title: '',
  artist: '',
  album: '',
  app: '',
  status: '',
  artKey: '',
}

let child = null
let buffer = ''
let stopped = false
let unavailable = false
let latest = { ...IDLE }
// The last picture, and the key the page asks for it with. A new key is a new picture.
let picture = null
let heard = false
// Resolves when the helper's first line arrives, or after a moment, so the first ask waits for it.
let firstLine = null
let firstLineDone = null
// The picture of the film on screen in NetStar Launcher's own player, and when it was taken.
let frame = null

/**
 * The app's name as a person reads it. Windows gives either an executable name or a package family
 * name with a publisher hash and the app's own id after a "!".
 */
function appName(raw) {
  let name = String(raw || '').trim()
  if (!name) return ''
  if (name.includes('!')) name = name.slice(name.indexOf('!') + 1)
  name = name.replace(/\.exe$/i, '')
  name = name.replace(/_[a-z0-9]{13}$/i, '')
  // The launcher itself can hold a media session, and "electron" says nothing to a person.
  if (/^electron$/i.test(name)) return 'NetStar Launcher'
  return name
}

function heardLine() {
  heard = true
  if (firstLineDone) {
    firstLineDone()
    firstLineDone = null
  }
}

function handleLine(line) {
  let info
  try {
    info = JSON.parse(line)
  } catch {
    return
  }
  if (info.idle || !info.title) {
    latest = { ...IDLE }
    picture = null
    heardLine()
    return
  }
  if (info.art) {
    const bytes = Buffer.from(String(info.art), 'base64')
    picture = {
      key: crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 12),
      type: String(info.artType || 'image/jpeg'),
      bytes,
    }
  } else {
    picture = null
  }
  latest = {
    idle: false,
    title: String(info.title || ''),
    artist: String(info.artist || ''),
    album: String(info.album || ''),
    app: appName(info.app),
    status: String(info.status || ''),
    artKey: picture ? picture.key : '',
  }
  heardLine()
}

function startChild() {
  if (child || stopped || unavailable) return
  const script = path.join(app.getAppPath(), 'scripts', 'media-session.ps1')
  // An install that left the helper scripts out has no session to read, so it says so once instead
  // of starting a PowerShell every second and a half for nothing.
  if (!fs.existsSync(script)) {
    unavailable = true
    console.warn(`Now playing: ${script} is missing, so the phone's media remote shows nothing`)
    return
  }
  const proc = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-File', script],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  child = proc
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      handleLine(buffer.slice(0, index).trim())
      buffer = buffer.slice(index + 1)
    }
  })
  proc.stderr.on('data', () => {})
  proc.on('error', () => {
    child = null
  })
  proc.on('exit', () => {
    if (child === proc) child = null
    // The helper polls on its own and ends only when it is killed, so a helper that goes away is
    // brought back — unless the shell is quitting, or there is no script to start.
    if (!stopped && !unavailable) setTimeout(startChild, 1500)
  })
}

function start() {
  stopped = false
  startChild()
}

/**
 * A film on screen in NetStar Launcher's own player. That window is part of this program and Windows does not
 * offer it as a media session, so it is read here, and the picture is a picture of the frame itself —
 * a screencap — taken no more often than every second and a half.
 */
async function filmAnswer() {
  const state = player.state()
  if (!state.open) {
    // The film is gone, so its last frame is not the picture of what is playing now.
    if (picture === frame) picture = null
    frame = null
    return null
  }
  const now = Date.now()
  if (!frame || now - frame.at >= 1500) {
    const bytes = await player.snapshot()
    if (bytes && bytes.length) {
      frame = {
        at: now,
        key: crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 12),
        type: 'image/jpeg',
        bytes,
      }
    }
  }
  if (frame) picture = frame
  return {
    idle: false,
    title: state.title,
    artist: '',
    album: '',
    app: 'NetStar Launcher',
    status: state.playing ? 'Playing' : state.ended ? 'Ended' : 'Paused',
    artKey: frame ? frame.key : '',
  }
}

/**
 * What is playing now. A film in NetStar Launcher's own player wins, because it is what the person just
 * started; otherwise it is what Windows' media session says. The first ask waits a moment for the
 * helper's first line, so the page draws the track rather than "nothing" while it is starting.
 */
async function current() {
  start()
  const film = await filmAnswer()
  if (film) return film
  if (!heard) {
    if (!firstLine) {
      firstLine = new Promise((resolve) => {
        firstLineDone = resolve
        setTimeout(resolve, 2500)
      })
    }
    await firstLine
  }
  return latest
}

/** The last picture, for /now-art. Null when the player offers none. */
function artwork() {
  return picture
}

function stop() {
  stopped = true
  if (!child) return
  try {
    child.kill()
  } catch {
    // already gone
  }
  child = null
}

module.exports = { start, stop, current, artwork }
