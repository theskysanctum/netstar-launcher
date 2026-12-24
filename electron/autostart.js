'use strict'

// Start NetStar Launcher with Windows, without becoming the Windows shell. Electron writes the per-user Run
// entry, so there is no elevation and no Winlogon value to repair if it goes wrong.

const { app } = require('electron')

function supported() {
  return process.platform === 'win32'
}

function options() {
  return { path: process.execPath, args: [app.getAppPath()] }
}

function state() {
  if (!supported()) return { supported: false, enabled: false }
  try {
    const current = app.getLoginItemSettings(options())
    return { supported: true, enabled: Boolean(current.openAtLogin) }
  } catch {
    return { supported: true, enabled: false, error: 'Windows would not report the startup entry.' }
  }
}

function set(enabled) {
  if (!supported()) return { ok: false, error: 'Starting with Windows is only wired for Windows.' }
  try {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled), ...options() })
    return { ok: true, ...state() }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

module.exports = { state, set, supported }
