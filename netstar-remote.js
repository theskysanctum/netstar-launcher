#!/usr/bin/env node
'use strict'

// NetStar Remote on its own, without the shell:
//
//   node netstar-remote.js                  serve the phone app on this network
//   node netstar-remote.js --data-dir DIR   keep its files somewhere else, such as a NetStar Shell profile
//
// It listens on port 8787, prints the address and pairing code, and stops with Ctrl+C. Everything a
// phone can do inside NetStar Shell works here too: pairing, the trackpad and keyboard, the clipboard both
// ways, pings and notifications. The clipboard is the one Windows keeps, read and written through
// PowerShell and clip.exe, so nothing needs a window.
//
// The file NetStar Shell keeps its paired phones in is %APPDATA%\netstar-shell\netstar-remote.json; this entry keeps
// its own list in %APPDATA%\NetStar Remote unless --data-dir points at the shell's profile, which is how
// the same phone stays paired with both.

const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const netstarRemote = require('./electron/netstar-remote')

const roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
const flag = process.argv.indexOf('--data-dir')
const dataDir = flag !== -1 && process.argv[flag + 1] ? process.argv[flag + 1] : path.join(roaming, 'NetStar Remote')

function clipboardRead() {
  try {
    return execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], {
      encoding: 'utf8',
      windowsHide: true,
    })
  } catch {
    return ''
  }
}

function clipboardWrite(text) {
  try {
    execFileSync('clip.exe', [], { input: text, windowsHide: true })
  } catch {
    // nothing to do: a clipboard Windows will not take leaves the phone's copy where it was
  }
}

netstarRemote.configure({ dataDir, clipboard: { read: clipboardRead, write: clipboardWrite } })

netstarRemote.on('devices', (devices) => {
  const connected = devices.filter((device) => device.reachable).length
  console.log(`NetStar Remote: ${devices.length} phone${devices.length === 1 ? '' : 's'} paired, ${connected} connected`)
})
netstarRemote.on('ping', (ping) => console.log(`NetStar Remote: ${ping.name} is looking for you`))
netstarRemote.on('clipboard', (clip) => console.log(`NetStar Remote: ${clip.device.name} sent its clipboard`))
netstarRemote.on('notify', (note) => console.log(`NetStar Remote: ${note.title || 'notification'} — ${note.text || ''}`))
netstarRemote.on('warn', (message) => console.warn(`NetStar Remote: ${message}`))

console.log(`NetStar Remote standalone, files in ${dataDir}`)
netstarRemote.start()

process.on('SIGINT', () => {
  netstarRemote.stop()
  process.exit(0)
})
