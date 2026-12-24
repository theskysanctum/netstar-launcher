'use strict'

// The family's API keys, read from and written to the one store in the profile. Settings → API is
// the only editor; this file is how the launcher reaches it.
//
// The store itself lives in NetStar Core, so every program reads the same file: an emulator started
// from NetStar Shell gets RetroAchievements credentials from it, NetStar Store reads the GitHub token for
// its downloads, and neither keeps a copy of its own. Nothing here is committed or shipped.

const { app } = require('electron')
const core = require('../vendor/netstar-core')

function options() {
  return { appDataDir: app.getPath('appData') }
}

/** Every service, with empty strings for the fields that were never filled in. */
function get() {
  return core.apiKeys.get(options())
}

/** Writes the whole store: the form sends every field it shows, so the others survive. */
function set(input) {
  return core.apiKeys.set(input, options())
}

module.exports = { get, set }
