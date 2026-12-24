'use strict'

// The adult block's keeper.
//
// A hard kill — Task Manager, a crash, a `taskkill /F` — runs no handler inside NetStar Shell, so the proxy
// setting would be left pointing at a port nobody listens on and the PC would have no web. This small
// process is started beside the launcher with its pid and the file that holds the values to put back.
// It reads that file twice a second:
//
//   the file is there and the launcher is alive   nothing to do
//   the file is gone                              the launcher put the setting back itself: stop
//   the launcher is gone, the file is there        put the setting back, then stop
//
// It is started with ELECTRON_RUN_AS_NODE, so it is the launcher's own binary running a plain node
// script: no window, no app, nothing to install.

const fs = require('node:fs')
const path = require('node:path')

const { putBack } = require('./adult-proxy')

function argument(name) {
  const at = process.argv.indexOf(name)
  return at >= 0 ? String(process.argv[at + 1] || '') : ''
}

const parent = Number(argument('--parent'))
const file = path.join(argument('--dir'), 'adult-proxy.json')

const TICK = 500

/** Whether a process is still there. Windows says EPERM for a process it will not let us signal. */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error && error.code === 'EPERM'
  }
}

function left() {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

let restoring = false

async function tick() {
  if (restoring) return
  const saved = left()
  // No file means the launcher restored the setting on its way out, or never engaged it.
  if (!saved) process.exit(0)
  // A file written by another run belongs to that run's keeper, not this one.
  if (saved.pid && saved.pid !== parent) process.exit(0)
  if (alive(parent)) return
  restoring = true
  try {
    if (saved && saved.previous) await putBack(saved.previous)
  } catch {
    // A setting that cannot be written is a job for the next start of NetStar Shell, not a reason to spin.
  }
  try {
    fs.unlinkSync(file)
  } catch {
    // already gone
  }
  process.exit(0)
}

setInterval(tick, TICK)
tick()
