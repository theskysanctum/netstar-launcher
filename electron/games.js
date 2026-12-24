'use strict'

// The Games tab's own entries: the games added by hand.
//
// Three kinds, because NetStar Launcher starts them in three different ways:
//   pc    an executable or shortcut, started and maximized (launch-maximized.js)
//   rom   a file for one platform, started by the vendored core. These are the entries added before
//         emulation moved into the launcher: nothing adds one now, but they still edit and start.
//   web   an address, opened in a Brave app window (apps.launchUrl)
//
// The store is this app's own file, userData/games.json; nothing here is written to the Apps store
// or the site store, so a game is never two entries on two tabs.

const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { app, dialog } = require('electron')

const apps = require('./apps')
const favicons = require('./favicons')
const siteIcons = require('./site-icons')
const { readJson, writeJson } = require('./store-file')
const apiKeys = require('./api-keys')
const parental = require('./parental')
const padGuard = require('./pad-guard')
const { launchMaximized } = require('./launch-maximized')
const core = require('../vendor/netstar-core')

const KINDS = ['pc', 'rom', 'web']

// The Games tab's Standalone and Web strips file hand-added games by category. The shipped web games
// are filed in gaming.js. The same list is drawn in src/desktop/desktop.js; anything else is Other.
const CATEGORIES = new Set([
  'action',
  'adventure',
  'arcade',
  'rpg',
  'strategy',
  'simulation',
  'sports',
  'puzzle',
  'tabletop',
  'other',
  'shooter',
  'fighting',
  'platformer',
  'beat-em-up',
  'hack-and-slash',
  'stealth',
  'survival',
  'horror',
  'roguelike',
  'metroidvania',
  'battle-royale',
  'bullet-hell',
  'shoot-em-up',
  'sandbox',
  'open-world',
  'mmo',
  'moba',
  'rts',
  'turn-based',
  'tactics',
  'four-x',
  'tower-defense',
  'auto-battler',
  'deckbuilder',
  'card',
  'casino',
  'management',
  'tycoon',
  'building',
  'farming',
  'life-sim',
  'flight',
  'trivia',
  'word',
  'educational',
  'idle',
  'escape-room',
  'hidden-object',
  'physics',
  'rhythm',
  'music',
  'creative',
  'visual-novel',
  'point-and-click',
  'casual',
  'retro',
  'endless-runner',
  'match-3',
  'typing',
  'coding',
  'fitness',
])

function cleanCategory(value) {
  const category = String(value || '').trim().toLowerCase()
  return CATEGORIES.has(category) ? category : 'other'
}

let store = null

function storePath() {
  return path.join(app.getPath('userData'), 'games.json')
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

// Only a complete entry is kept: the kind decides which of the three addresses it has to carry.
function isGame(entry) {
  if (!entry || typeof entry.id !== 'string' || !hasText(entry.name)) return false
  if (!KINDS.includes(entry.kind)) return false
  if (entry.kind === 'pc') return hasText(entry.target)
  if (entry.kind === 'rom') return hasText(entry.target) && hasText(entry.platform)
  return hasText(entry.url)
}

// A game's cover lives on its entry, whether it was looked up when the game was added or picked by
// hand later. Only what the tile shows is kept.
function cleanArt(art) {
  if (!art || typeof art.image !== 'string' || art.image.length === 0) return null
  return { title: String(art.title || ''), year: String(art.year || ''), image: art.image }
}

/**
 * A name that carries no words: just a DLsite work id such as RJ150726. Such a tile reads as a code,
 * so the work's own title replaces it.
 */
// DLsite works are adult, so its source belongs to the Adult section: a game is only read by a work
// id while that section is open. Shut, a normal game keeps its own name and IGDB's art.
async function adultSectionOpen() {
  const state = await parental.state().catch(() => null)
  return Boolean(state && state.pinSet && !state.hidden && state.unlocked)
}

function namesOnlyWorkId(name) {
  const text = String(name || '').trim()
  const id = core.metadata.dlsiteWorkId(text)
  return id.length > 0 && text.replace(/\s+/g, '').toUpperCase() === id
}

function cleanEntry(entry) {
  return {
    id: entry.id,
    kind: entry.kind,
    name: entry.name.trim(),
    target: entry.kind === 'pc' || entry.kind === 'rom' ? String(entry.target) : '',
    platform: entry.kind === 'rom' ? String(entry.platform) : '',
    url: entry.kind === 'web' ? String(entry.url) : '',
    icon: typeof entry.icon === 'string' ? entry.icon : '',
    art: cleanArt(entry.art),
    // A game added under the Adult chip belongs to that section, wherever its file lives.
    adult: entry.adult === true,
    // Standalone and web games are filed by category; a game with none is Other.
    category: cleanCategory(entry.category),
    // A PC game is guarded unless it says otherwise; nothing else is started as a PC game.
    padGuard: entry.padGuard !== false,
  }
}

// Hand-added games read A to Z in the store, so a new one lands in its alphabetical place.
function sortEntries(entries) {
  return entries.sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true }),
  )
}

async function getStore() {
  if (store) return store
  try {
    const parsed = await readJson(storePath(), null)
    const entries = Array.isArray(parsed) ? parsed : Array.isArray(parsed && parsed.entries) ? parsed.entries : []
    store = { entries: sortEntries(entries.filter(isGame).map(cleanEntry)) }
  } catch {
    store = { entries: [] }
  }
  return store
}

async function saveStore() {
  await writeJson(storePath(), { entries: store.entries })
}

let onArtLanded = null

/** Called with the fresh list whenever a background lookup adds a cover. */
function onArt(callback) {
  onArtLanded = typeof callback === 'function' ? callback : null
}

/** The automatic cover: by romset for an emulated game, by title for a PC one. */
async function artFor(entry) {
  if (entry.kind === 'web') return null
  const platform = entry.kind === 'rom' ? core.platforms.find(entry.platform) : undefined
  if (entry.kind === 'rom' && platform === null) return null
  try {
    const found = await core.metadata.lookup({
      game: { id: entry.target, file: path.basename(entry.target), title: entry.name },
      platform,
      igdb: igdbCredentials(),
      // A DLsite work id is only read inside the Adult section.
      dlsite: await adultSectionOpen(),
    })
    const art = cleanArt(found)
    // The source is not part of the tile, but a DLsite answer also renames the game (storeArt).
    return art === null ? null : { ...art, source: found.source }
  } catch {
    return null
  }
}

/** A pc game's icon is the file's own; a web game's is its site's; a ROM has none until art lands. */
async function iconFor(entry) {
  if (entry.kind === 'pc') {
    try {
      const image = await app.getFileIcon(entry.target, { size: 'large' })
      return image && !image.isEmpty() ? image.toDataURL() : ''
    } catch {
      return ''
    }
  }
  // The logo folder first, as the site tiles do: the full-size art is sharp on a plate.
  if (entry.kind === 'web') {
    return siteIcons.peek(entry.url) || favicons.peek(entry.url) || favicons.letter(entry.url, entry.name)
  }
  return ''
}

async function list() {
  await favicons.load()
  const current = await getStore()
  // The Adult shelf is a session: while it is locked, its games are left out of the list itself,
  // not merely hidden behind a chip.
  const parentalControls = await parental.state().catch(() => ({ unlocked: false }))
  // Listing is a disk read: every cover was looked up when its game was added or picked, so opening
  // the tab never waits on the network per game.
  const entries = []
  for (const entry of current.entries) {
    if (entry.adult && !parentalControls.unlocked) continue
    entries.push({ ...entry, icon: entry.icon || (await iconFor(entry)) })
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  for (const entry of current.entries) if (entry.kind === 'web') favicons.refresh(entry.url)
  return { entries }
}

/** The platform table, for the picker in the edit dialog. */
function platforms() {
  return core.platforms.all().map((platform) => ({ slug: platform.slug, name: platform.name, category: platform.category }))
}

// IGDB is the one source of covers that needs credentials: the pair is entered in Settings →
// Credentials (see api-keys.js), or set NETSTAR_IGDB_CLIENT_ID and NETSTAR_IGDB_CLIENT_SECRET for
// a development run. Without them a lookup answers from the sources that need no key.
function igdbCredentials() {
  const fromEnv = {
    clientId: process.env.NETSTAR_IGDB_CLIENT_ID || '',
    clientSecret: process.env.NETSTAR_IGDB_CLIENT_SECRET || '',
  }
  if (fromEnv.clientId && fromEnv.clientSecret) return fromEnv

  const { igdb } = apiKeys.get()
  return { clientId: igdb.clientId, clientSecret: igdb.clientSecret }
}

function samePath(a, b) {
  return path.resolve(String(a || '')).toLowerCase() === path.resolve(String(b || '')).toLowerCase()
}

async function addPc(parent, name = '', options = {}) {
  const result = await dialog.showOpenDialog(parent, {
    title: 'Add a PC game',
    properties: ['openFile'],
    filters: [
      { name: 'Games and shortcuts', extensions: ['exe', 'lnk', 'bat', 'cmd', 'url'] },
      { name: 'Everything', extensions: ['*'] },
    ],
  })
  if (result.canceled || result.filePaths.length === 0) return null

  const current = await getStore()
  const target = result.filePaths[0]
  if (current.entries.some((entry) => entry.kind === 'pc' && samePath(entry.target, target))) {
    return { ok: false, error: 'That game is already here.' }
  }

  const entry = {
    id: randomUUID(),
    kind: 'pc',
    name: String(name || '').trim() || path.basename(target, path.extname(target)),
    target,
    platform: '',
    url: '',
    icon: '',
    art: null,
    // The Adult chip's + files the game in that section; its tile then shows only there.
    adult: options.adult === true,
    category: cleanCategory(options.category),
    padGuard: true,
  }
  current.entries.push(entry)
  sortEntries(current.entries)
  await saveStore()
  // The cover is looked up after the answer is on its way, as for an emulated game.
  catchUpArt(entry).catch(() => {})
  return { ok: true, ...(await list()) }
}

async function addWeb(input = {}) {
  const raw = String(input.url || '').trim()
  if (!raw) return { ok: false, error: 'Enter a web address.' }

  let parsed
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return { ok: false, error: 'That is not a web address.' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only web addresses can be added.' }
  }

  const normalized = parsed.toString()
  const current = await getStore()
  if (current.entries.some((entry) => entry.kind === 'web' && entry.url === normalized)) {
    return { ok: false, error: 'That web game is already here.' }
  }

  current.entries.push({
    id: randomUUID(),
    kind: 'web',
    name: String(input.name || '').trim() || parsed.hostname.replace(/^www\./, ''),
    target: '',
    platform: '',
    url: normalized,
    icon: '',
    art: null,
    category: cleanCategory(input.category),
  })
  sortEntries(current.entries)
  await saveStore()
  return { ok: true, ...(await list()) }
}

async function update(id, input = {}) {
  const current = await getStore()
  const entry = current.entries.find((item) => item.id === String(id || ''))
  if (!entry) return { ok: false, error: 'That game is not here.' }

  const name = String(input.name || '').trim()
  if (name) entry.name = name

  if (entry.kind === 'web' && hasText(input.url)) {
    let parsed
    try {
      const raw = String(input.url).trim()
      parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
    } catch {
      return { ok: false, error: 'That is not a web address.' }
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, error: 'Only web addresses can be added.' }
    entry.url = parsed.toString()
  }

  if (entry.kind === 'pc' && hasText(input.target)) entry.target = String(input.target)
  const wasGuarded = entry.padGuard !== false
  const guardedTarget = entry.target
  if (entry.kind === 'pc' && typeof input.padGuard === 'boolean') entry.padGuard = input.padGuard
  if (Object.prototype.hasOwnProperty.call(input, 'category')) entry.category = cleanCategory(input.category)

  if (entry.kind === 'rom' && hasText(input.platform)) {
    const platform = core.platforms.find(String(input.platform))
    if (platform === null) return { ok: false, error: `"${input.platform}" is not a platform NetStar Launcher knows.` }
    entry.platform = platform.slug
  }

  sortEntries(current.entries)
  await saveStore()
  // The guard holds a game by the executable its target resolves to, so the target it was last armed
  // with is let go whenever it stops being the one that is guarded: the switch was turned off here,
  // or the target behind the same game was pointed somewhere else. Nothing else would release the
  // one before it — a copy still running would keep the pad away, or a restart would hold a program
  // that no longer asks — so the old ask goes as well as the new one.
  if (entry.kind === 'pc' && wasGuarded && (entry.padGuard === false || guardedTarget !== entry.target)) {
    await padGuard.forget(entry.target)
    if (guardedTarget !== entry.target) await padGuard.forget(guardedTarget)
  }
  return { ok: true, ...(await list()) }
}

async function remove(id) {
  const current = await getStore()
  const entry = current.entries.find((item) => item.id === String(id || ''))
  if (!entry) return { ok: false, error: 'That game is not here.' }
  current.entries = current.entries.filter((item) => item !== entry)
  await saveStore()
  // A deleted game cannot run from here again, so the guard it asked for goes with it, the same way
  // the off switch lets it go: the ask written down would otherwise hold the pad away from a program
  // that is no longer in the list, and a copy of it still open would keep the pad until it closed.
  if (entry.kind === 'pc' && entry.padGuard !== false) await padGuard.forget(entry.target)
  return { ok: true, ...(await list()) }
}

async function launch(id) {
  const current = await getStore()
  const entry = current.entries.find((item) => item.id === String(id || ''))
  if (!entry) return { ok: false, error: 'That game is not here.' }
  if (entry.adult && !(await parental.isUnlocked())) {
    return { ok: false, error: 'Enter the PIN to open the Adult section.' }
  }

  // A PC game is guarded unless its entry says otherwise: the launcher's own virtual pad would
  // otherwise turn up as a second controller in a game that reads pads itself.
  if (entry.kind === 'pc') {
    const result = await launchMaximized(entry.target)
    return { ...result, name: entry.name, padGuard: entry.padGuard !== false }
  }
  if (entry.kind === 'web') return apps.launchUrl(entry.url, entry.name, entry.icon)

  try {
    const result = core.library.launchFile({ slug: entry.platform, romPath: entry.target })
    return { ok: true, platform: result.platform, emulator: result.emulator }
  } catch (error) {
    return { ok: false, error: error.message }
  }
}

function notifyArtLanded() {
  if (onArtLanded) onArtLanded()
}

/**
 * Looks up one game's cover and keeps it; true when a cover was stored. A game removed meanwhile, or
 * one whose cover the user picked by hand, is left alone.
 */
async function storeArt(entry) {
  const art = await artFor(entry)
  if (art === null) return false
  const current = await getStore()
  const stored = current.entries.find((item) => item.id === entry.id)
  if (!stored || stored.art) return false
  stored.art = cleanArt(art)
  // A game named only by its DLsite work id shows that code on its tile; the work's title reads.
  if (art.source === 'dlsite' && namesOnlyWorkId(stored.name) && hasText(art.title)) stored.name = art.title.trim()
  await saveStore()
  return true
}

/** The cover for a game just added, fetched after the add has already answered. */
async function catchUpArt(entry) {
  if (await storeArt(entry)) notifyArtLanded()
}

/**
 * Re-runs the automatic lookup for a game that has none, for games added before IGDB was set up.
 * It never replaces a cover, so a manual pick is safe.
 */
async function refreshArt(id) {
  const current = await getStore()
  const entry = current.entries.find((item) => item.id === String(id || ''))
  if (!entry) return { ok: false, error: 'That game is not here.' }
  if (entry.art) return { ok: false, error: 'That game already has box art.' }
  if (entry.kind === 'web') return { ok: false, error: 'Web games take their icon from their site.' }
  if (!(await storeArt(entry))) return { ok: false, error: 'No box art found. Use Find box art… to pick one.' }
  return { ok: true, ...(await list()) }
}

/**
 * The same retry for every emulated game still without a cover. Four at a time: enough to be quick,
 * few enough that a large library does not arrive at a provider all at once.
 */
async function refreshMissingArt() {
  const current = await getStore()
  const missing = current.entries.filter((entry) => entry.kind !== 'web' && !entry.art)

  for (let index = 0; index < missing.length; index += 4) {
    await Promise.all(missing.slice(index, index + 4).map((entry) => storeArt(entry)))
  }

  const found = missing.filter((entry) => entry.art).length
  if (found > 0) notifyArtLanded()
  return { ok: true, found, remaining: missing.length - found, ...(await list()) }
}

/**
 * The manual scrape: the same search GridShell's cover window runs. Arcade sets go to ArcadeItalia,
 * everything else to IGDB; the caller shows the candidates and the user picks one.
 */
async function scrape(id, query = '') {
  const current = await getStore()
  const entry = current.entries.find((item) => item.id === String(id || ''))
  if (!entry) return { ok: false, error: 'That game is not here.' }

  const platform = entry.kind === 'rom' ? core.platforms.find(entry.platform) : undefined
  try {
    const candidates = await core.metadata.search({
      name: String(query || '').trim() || entry.name,
      platform,
      igdb: igdbCredentials(),
      // The scrape reads a work id only while the Adult section is open, as the automatic lookup does.
      dlsite: await adultSectionOpen(),
    })
    return { ok: true, candidates }
  } catch (error) {
    return { ok: false, error: error.message }
  }
}

/** Applies one picked candidate to the game's own entry. */
async function applyArt(id, candidate = {}) {
  const current = await getStore()
  const entry = current.entries.find((item) => item.id === String(id || ''))
  if (!entry) return { ok: false, error: 'That game is not here.' }
  if (!candidate || typeof candidate.source !== 'string' || typeof candidate.ref !== 'string') {
    return { ok: false, error: 'Pick one of the covers in the list.' }
  }

  let art
  try {
    art = cleanArt(await core.metadata.resolveCandidate({ candidate }))
  } catch (error) {
    return { ok: false, error: error.message }
  }
  if (art === null) return { ok: false, error: 'That cover could not be read.' }

  entry.art = art
  if (candidate.source === 'dlsite' && namesOnlyWorkId(entry.name) && hasText(candidate.title)) {
    entry.name = String(candidate.title).trim()
  }
  await saveStore()
  return { ok: true, ...(await list()) }
}

/** One stored game, for the launcher's own questions about it. */
async function findEntry(id) {
  const current = await getStore()
  return current.entries.find((item) => item.id === String(id || '')) || null
}

module.exports = {
  list,
  findEntry,
  platforms,
  addPc,
  addWeb,
  update,
  remove,
  launch,
  scrape,
  applyArt,
  refreshArt,
  refreshMissingArt,
  onArt,
}
