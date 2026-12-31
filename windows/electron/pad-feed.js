'use strict'

// The controller belongs to NetStar Shell: SDL3 has it open here, and HidHide can hide it from every
// other process on the machine. A second program therefore cannot read it at all, which is why
// this feed exists. NetStar Shell publishes the samples it already reads, and a program that needs them
// navigates from those instead of opening a controller stack of its own.
//
// The channel is a loopback socket, not a named pipe: creating a pipe is refused on this machine
// (EACCES from both Node and Electron), and binding 127.0.0.1 needs no firewall rule and is not
// reachable from the network. The port and a one-off token are published in the app data folder
// (`%APPDATA%\netstar-shell\pad-feed.json`), so a listener joins without guessing and nothing else on
// the machine can pretend to be the feed.

const crypto = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { app } = require('electron')
const gamepad = require('./gamepad')

const HOST = '127.0.0.1'
const PORT_FIRST = 45123
const PORT_LAST = 45130
const TICK_MS = 33 // 30 Hz; navigation repeats run at 120 ms, so a press is never missed
// A pad holding a direction still reports this often, so a listener can tell "no change" from "gone"
// without waiting long enough to notice. Play calls the feed stale after 500 ms of silence, so this
// has to stay well under that or a held direction stops repeating.
const KEEPALIVE_MS = 150

const token = crypto.randomBytes(16).toString('hex')
let server = null
let port = 0
let timer = null
let stopping = false
const clients = new Set()
let lastText = ''
let lastSent = 0
// Whether a program other than the frontend itself holds the pad. The frontend is a pad owner for the
// virtual pad's sake, but it is the listener here: counting its own window would switch the navigation
// it feeds off.
let padOwner = false
// Whether NetStar Shell's own panel is up. It is a window of the launcher's, not a game, so the owner test
// above does not cover it — and while it is open the same presses are the panel's, never the
// frontend's behind it.
let panelOpen = false

function feedFile() {
  return path.join(app.getPath('userData'), 'pad-feed.json')
}

function sample() {
  const current = gamepad.read()
  // Whether something else owns the pad this instant: NetStar Shell stands its virtual pad down for a game
  // or an emulator in front, and a listener that navigates from these samples has to do the same or
  // the same stick moves both.
  const owner = padOwner
  // The SDL GUID travels too: an emulator that names a controller by GUID can only be pointed at this
  // pad from inside the process that has it open.
  const guid = gamepad.status().guid || ''
  if (!current) return { connected: false, owner, panel: panelOpen, guid }
  return {
    connected: true,
    owner,
    panel: panelOpen,
    guid,
    name: current.name || 'Controller',
    wired: Boolean(current.wired),
    buttons: current.buttons,
    axes: current.axes,
  }
}

// The pad itself is published beside the port and token, rewritten only when it changes: a program
// that wires emulators then knows which controller to expect without a socket of its own, and the GUID
// is only readable in here.
let lastPadText = ''
function publishPad() {
  const status = gamepad.status()
  const pad = { name: status.controller || '', guid: status.guid || '' }
  const text = JSON.stringify(pad)
  if (text === lastPadText) return
  lastPadText = text
  try {
    fs.writeFileSync(feedFile(), `${JSON.stringify({ port, token, pid: process.pid, pad })}\n`)
  } catch {
    // publish() reports a folder that cannot be written; this copy is not worth a second report
  }
}

function broadcast(force) {
  publishPad()
  if (clients.size === 0) return
  const text = JSON.stringify(sample())
  const now = Date.now()
  if (!force && text === lastText && now - lastSent < KEEPALIVE_MS) return
  lastText = text
  lastSent = now
  for (const socket of clients) {
    try {
      socket.write(`${text}\n`)
    } catch {
      // a listener that went away mid-write drops itself on its close event
    }
  }
}

function publish() {
  const file = feedFile()
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `${JSON.stringify({ port, token, pid: process.pid, pad: JSON.parse(lastPadText || '{}') })}\n`)
  } catch (error) {
    console.warn(`Pad feed: could not publish ${file}: ${String((error && error.message) || error)}`)
  }
}

function unpublish() {
  try {
    fs.rmSync(feedFile(), { force: true })
  } catch {
    // a file that is already gone needs no removing
  }
}

function accept(socket) {
  socket.setEncoding('utf8')
  socket.setNoDelay(true)
  // A listener introduces itself with the token from the published file; anything else is dropped
  // without ever seeing a sample.
  socket.once('data', (chunk) => {
    if (String(chunk).trim() !== token) {
      socket.destroy()
      return
    }
    clients.add(socket)
    socket.on('data', () => {}) // after the introduction, listeners only read
    socket.on('error', () => clients.delete(socket))
    socket.on('close', () => clients.delete(socket))
    broadcast(true) // the state right now, not at the next change
  })
  socket.on('error', () => {})
}

function listen(candidate) {
  if (stopping) return
  server = net.createServer(accept)
  server.once('error', (error) => {
    const code = error && error.code
    try {
      server.close()
    } catch {
      // already closed
    }
    server = null
    if (code === 'EADDRINUSE' && candidate < PORT_LAST) {
      listen(candidate + 1)
      return
    }
    console.warn(`Pad feed: ${String((error && error.message) || error)}`)
  })
  server.listen(candidate, HOST, () => {
    port = candidate
    publish()
  })
}

function start() {
  if (timer) return { running: true }
  stopping = false
  listen(PORT_FIRST)
  timer = setInterval(() => broadcast(false), TICK_MS)
  return { running: true }
}

function stop() {
  stopping = true
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  for (const socket of clients) {
    try {
      socket.destroy()
    } catch {
      // already gone
    }
  }
  clients.clear()
  if (server) {
    try {
      server.close()
    } catch {
      // already closed
    }
    server = null
  }
  unpublish()
  lastText = ''
  lastSent = 0
  lastPadText = ''
}

function setPadOwner(on) {
  padOwner = Boolean(on)
}

/** The panel going up or down is told to the listeners at once, not at the next change. */
function setPanelOpen(on) {
  const next = Boolean(on)
  if (next === panelOpen) return
  panelOpen = next
  broadcast(true)
}

module.exports = { start, stop, setPadOwner, setPanelOpen, feedFile }
