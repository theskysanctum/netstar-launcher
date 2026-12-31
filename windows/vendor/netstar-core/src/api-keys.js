'use strict'

// Every API credential the family uses, in one file in NetStar Shell's own profile:
// <appData>/netstar-shell/api.json. Settings → API in the launcher is the only editor; an emulator it
// starts and NetStar Store read the same file for the services they hand to a game or a download,
// so a key is typed once and no app keeps a private copy. The file lives in the profile, never in an app
// folder, so it cannot be committed or shipped.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// The services and the fields each holds. Only these are read or written, so a hand-edited file
// cannot smuggle anything else into the store.
const SERVICES = {
  igdb: ['clientId', 'clientSecret'],
  realdebrid: ['token'],
  retroachievements: ['username', 'key'],
  github: ['token'],
  // The Media Center's catalogues: two general ones, two adult ones, and AniList for anime.
  tmdb: ['key', 'token'],
  tvdb: ['key'],
  anilist: ['token'],
  stashdb: ['key'],
  theporndb: ['token'],
}

/** The roaming profile that holds NetStar Shell's own folder; an explicit one wins, for tests. */
function profileRoot(options = {}) {
  return options.appDataDir || process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
}

/** The one file every program in the family reads. */
function filePath(options = {}) {
  return path.join(profileRoot(options), 'netstar-shell', 'api.json')
}

// Only the known services and fields, as trimmed strings.
function clean(input) {
  const keys = {}
  for (const [service, fields] of Object.entries(SERVICES)) {
    const given = input && typeof input[service] === 'object' ? input[service] : {}
    keys[service] = {}
    for (const field of fields) {
      keys[service][field] = typeof given[field] === 'string' ? given[field].trim() : ''
    }
  }
  return keys
}

function get(options = {}) {
  try {
    return clean(JSON.parse(fs.readFileSync(filePath(options), 'utf8')))
  } catch {
    return clean(null)
  }
}

/**
 * Writes the whole store. A caller that edits one service reads first and sends the rest back, so
 * the other apps' keys survive: there is one file, and no app owns a part of it.
 */
function set(input, options = {}) {
  const keys = clean(input)
  try {
    fs.mkdirSync(path.dirname(filePath(options)), { recursive: true })
    fs.writeFileSync(filePath(options), `${JSON.stringify(keys, null, 2)}\n`, 'utf8')
  } catch {
    return { ok: false, error: 'Those keys could not be saved.' }
  }
  return { ok: true, keys }
}

module.exports = { SERVICES, filePath, get, set }
