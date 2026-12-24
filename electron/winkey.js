'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { app } = require('electron')

// scripts/winkey.ps1 installs a low-level keyboard hook: the bare Windows key belongs to NetStar Shell
// while it runs, and Win+<key> combinations still reach Windows. The helper says "win" on a tap;
// this turns that into the launcher's toggle.
let child = null
let buffer = ''
let stopped = false
let unavailable = false

function handleLine(line, onWinKey) {
  const text = line.trim()
  if (!text) return
  if (text === 'win') onWinKey()
  else if (text === 'error') console.warn('Windows key: the keyboard hook could not be installed')
}

function startChild(onWinKey) {
  if (child || stopped || unavailable) return
  const script = path.join(app.getAppPath(), 'scripts', 'winkey.ps1')
  // An install that left the helper scripts out can never run this one, so say so once instead of
  // starting a PowerShell every second and a half for nothing.
  if (!fs.existsSync(script)) {
    unavailable = true
    console.warn(`Windows key: ${script} is missing, so the Windows key goes to Windows`)
    return
  }
  const proc = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-File', script],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  child = proc
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      handleLine(buffer.slice(0, index), onWinKey)
      buffer = buffer.slice(index + 1)
    }
  })
  proc.stderr.on('data', () => {})
  // The pipe breaks when the hook process is gone, and a write to it then raises EPIPE as an
  // event; unhandled, that stops the launcher with a JavaScript error dialog.
  proc.stdin.on('error', () => {})
  proc.on('error', () => {
    child = null
  })
  proc.on('exit', () => {
    if (child === proc) child = null
    // The hook goes away with the process; bring it back unless we are shutting down, or unless
    // there is no script to start.
    if (!stopped && !unavailable) setTimeout(() => startChild(onWinKey), 1500)
  })
}

function start(onWinKey) {
  stopped = false
  startChild(onWinKey)
}

function stop() {
  stopped = true
  if (!child) return
  try {
    child.stdin.write('quit\n')
  } catch {
    // already gone
  }
  try {
    child.kill()
  } catch {
    // already gone
  }
  child = null
}

module.exports = { start, stop }
