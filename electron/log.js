'use strict'

// NetStar Shell runs without a console, so anything that goes wrong has to leave a trail. The console is
// mirrored into `%APPDATA%\netstar-shell\logs\netstar-shell.log`, rotated once it reaches a megabyte, and the
// About pane can open the folder or copy a short diagnostics report.

const fs = require('node:fs')
const path = require('node:path')
const { app } = require('electron')

const MAX_BYTES = 1024 * 1024
const KEEP = 3

let installed = false
let stream = null
let file = ''
let buffered = []
const original = { log: console.log, warn: console.warn, error: console.error }

function folder() {
  return path.join(app.getPath('userData'), 'logs')
}

function filePath() {
  return path.join(folder(), 'netstar-shell.log')
}

function line(level, args) {
  const text = args
    .map((value) => {
      if (typeof value === 'string') return value
      try {
        return JSON.stringify(value)
      } catch {
        return String(value)
      }
    })
    .join(' ')
  const entry = `${new Date().toISOString()} [${level}] ${text}\n`
  if (stream) {
    try {
      stream.write(entry)
    } catch {
      // a log that cannot be written must not break the thing being logged
    }
  } else {
    buffered.push(entry)
    if (buffered.length > 400) buffered = buffered.slice(-400)
  }
}

function rotate() {
  try {
    const stat = fs.statSync(file)
    if (stat.size < MAX_BYTES) return
  } catch {
    return
  }
  for (let index = KEEP - 1; index >= 1; index -= 1) {
    const from = index === 1 ? file : `${file}.${index - 1}`
    const to = `${file}.${index}`
    try {
      fs.renameSync(from, to)
    } catch {
      // the older rotation may not exist yet
    }
  }
}

function init() {
  if (stream) return
  try {
    fs.mkdirSync(folder(), { recursive: true })
    file = filePath()
    rotate()
    stream = fs.createWriteStream(file, { flags: 'a' })
    stream.on('error', () => {
      stream = null
    })
    for (const entry of buffered) stream.write(entry)
    buffered = []
  } catch {
    // no profile folder: keep buffering, and the app still runs
  }
}

function install() {
  if (installed) return
  installed = true
  for (const level of ['log', 'warn', 'error']) {
    console[level] = (...args) => {
      original[level](...args)
      line(level === 'log' ? 'info' : level, args)
    }
  }
  process.on('uncaughtException', (error) => {
    line('fatal', [error && error.stack ? error.stack : String(error)])
    // A main-process exception is not something a shell can keep running through; the next start
    // restores the taskbar from its crash marker.
    try {
      app.exit(1)
    } catch {
      process.exit(1)
    }
  })
  process.on('unhandledRejection', (reason) => {
    line('error', [reason && reason.stack ? reason.stack : String(reason)])
  })
}

function tail(count = 80) {
  try {
    const text = fs.readFileSync(filePath(), 'utf8')
    return text.split(/\r?\n/).filter(Boolean).slice(-count).join('\n')
  } catch {
    return ''
  }
}

function openFolder() {
  return app.openPath(folder())
}

module.exports = { install, init, folder, filePath, tail, openFolder }
