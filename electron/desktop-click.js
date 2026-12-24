'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { app } = require('electron')

// scripts/desktop-click.ps1 installs a low-level mouse hook that drops right clicks on the desktop.
// Explorer's own context menus land in the top left corner while NetStar Shell's bar keeps its taskbar
// window hidden, so the desktop does not offer one at all.
let child = null
let stopped = false
let unavailable = false

function startChild() {
  if (child || stopped || unavailable) return
  const script = path.join(app.getAppPath(), 'scripts', 'desktop-click.ps1')
  // An install that left the helper scripts out can never run this one, so say so once instead of
  // starting a PowerShell every second and a half for nothing.
  if (!fs.existsSync(script)) {
    unavailable = true
    console.warn(`Desktop: ${script} is missing, so right clicks on the desktop are not dropped`)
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
    for (const line of String(chunk).split('\n')) {
      const text = line.trim()
      if (text === 'ready') console.log('Desktop: right clicks are off')
      else if (text === 'error') console.warn('Desktop: the mouse hook could not be installed')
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
    // A hook goes away with its process; bring it back unless NetStar Shell is shutting down, or unless
    // there is no script to start.
    if (!stopped && !unavailable) setTimeout(startChild, 1500)
  })
}

function start() {
  stopped = false
  startChild()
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
