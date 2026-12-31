'use strict'

// Starts NetStar Launcher from this folder on Windows, Linux or macOS. The launchers in this folder
// (NetStar.bat, netstar.sh and NetStar.command) call this file; it can also be run by hand:
//   node netstar.js              starts the launcher
//   node netstar.js --windowed   starts it in a small normal window, like npm run dev

const fs = require('node:fs')
const { spawn, spawnSync } = require('node:child_process')

const root = __dirname
const windows = process.platform === 'win32'

function electronBinary() {
  try {
    const binary = require('electron')
    if (typeof binary === 'string' && fs.existsSync(binary)) return binary
  } catch {
    // Electron is not installed in this folder yet.
  }
  return null
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

let electron = electronBinary()
if (!electron) {
  console.log('The dependencies are not installed yet. Running npm install...')
  const install = spawnSync(windows ? 'npm.cmd' : 'npm', ['install'], {
    cwd: root,
    stdio: 'inherit',
    shell: windows,
  })
  if (install.error) fail(`Could not run npm install: ${install.error.message}`)
  if (install.status !== 0) fail('npm install failed, so NetStar Launcher cannot start.')
  electron = electronBinary()
  if (!electron) fail('Electron is still missing after npm install.')
}

if (!windows) {
  console.log(
    'Note: NetStar Launcher runs on Windows only for now. Electron starts, but this build is not expected to work on this system.',
  )
}

const child = spawn(electron, [root, ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' })
child.on('error', (error) => fail(`Could not start Electron: ${error.message}`))
child.on('exit', (code, signal) => {
  if (signal) process.exit(1)
  process.exit(code === null ? 1 : code)
})
