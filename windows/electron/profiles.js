'use strict'

// Profiles: several people share one PC, and each keeps their own NetShell.
//
// The folder NetShell used before profiles holds the files that belong to the PC: the registry
// (profiles.json), the games and emulator paths, the API keys and the phone pairing. Each profile
// is one folder under profiles/<id> that becomes Electron's userData for that run, so every store
// (settings, tiles, sites, parental lock, history, controller lights, recents and the rest) lands
// there without knowing that profiles exist.
//
// Nothing here needs Electron: the base folder is passed in, so the tests drive it with a
// temporary folder and the launcher passes the real userData folder.

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { readJsonSync, writeJsonSync } = require('./store-file')

const VERSION = 1
const MAX_PROFILES = 8
const NAME_MAX = 24
const COLORS = ['#38bdf8', '#f43f5e', '#f59e0b', '#22c55e', '#a855f7', '#ec4899', '#14b8a6', '#f97316']
const ICONS = ['sports_esports', 'person', 'star', 'pets', 'rocket_launch', 'favorite', 'bolt', 'face']

// Files and folders that stay at the shared root instead of moving into a profile. The games and
// emulators paths (gaming.json) are read by every NetShell program; the API keys and the phone
// pairing belong to the PC, not to one person.
const SHARED = new Set([
  'profiles',
  'profiles.json',
  'gaming.json',
  'api.json',
  'netstar-remote.json',
  'netstar-remote.apk',
  'netshell-connect.json',
  'netconnect.json',
  'netshell-connect.apk',
])

const ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

function registryFile(base) {
  return path.join(base, 'profiles.json')
}

function profileDir(base, id) {
  return path.join(base, 'profiles', id)
}

/** Where a profile keeps its own game saves and memory cards. */
function savesDir(base, id) {
  return path.join(profileDir(base, id), 'saves')
}

function cleanName(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, NAME_MAX)
}

function cleanColor(value) {
  const color = String(value || '').toLowerCase()
  return COLORS.includes(color) ? color : COLORS[0]
}

function cleanIcon(value) {
  const icon = String(value || '')
  return ICONS.includes(icon) ? icon : ICONS[0]
}

function defaultRegistry() {
  return {
    version: VERSION,
    active: 'default',
    askAtStart: true,
    profiles: [
      {
        id: 'default',
        name: 'Main',
        color: COLORS[0],
        icon: ICONS[0],
        createdAt: new Date().toISOString(),
      },
    ],
  }
}

function normalizeProfile(raw, fallbackId) {
  if (!raw || typeof raw !== 'object') return null
  const id = String(raw.id || fallbackId || '')
  if (!ID_RE.test(id)) return null
  const profile = {
    id,
    name: cleanName(raw.name) || 'Profile',
    color: cleanColor(raw.color),
    icon: cleanIcon(raw.icon),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
  }
  return profile
}

/** A registry that is always usable: one profile at least, and an active profile that exists. */
function normalize(raw) {
  if (!raw || typeof raw !== 'object') return defaultRegistry()
  const profiles = []
  const seen = new Set()
  for (const item of Array.isArray(raw.profiles) ? raw.profiles : []) {
    const profile = normalizeProfile(item)
    if (!profile || seen.has(profile.id)) continue
    seen.add(profile.id)
    profiles.push(profile)
    if (profiles.length >= MAX_PROFILES) break
  }
  if (profiles.length === 0) return defaultRegistry()
  let active = String(raw.active || '')
  if (!profiles.some((profile) => profile.id === active)) active = profiles[0].id
  return {
    version: VERSION,
    active,
    // Absent means on: a registry written before the switch should still ask when there is a choice.
    askAtStart: typeof raw.askAtStart === 'boolean' ? raw.askAtStart : true,
    profiles,
  }
}

function snapshot(registry) {
  return {
    active: registry.active,
    askAtStart: registry.askAtStart,
    profiles: registry.profiles.map((profile) => ({
      ...profile,
      active: profile.id === registry.active,
    })),
  }
}

function read(base) {
  return normalize(readJsonSync(registryFile(base), null))
}

function save(base, registry) {
  writeJsonSync(registryFile(base), normalize(registry))
  return normalize(registry)
}

function exists(target) {
  try {
    fs.lstatSync(target)
    return true
  } catch {
    return false
  }
}

/**
 * First run on a machine that has no registry yet: the existing stores become the Main profile,
 * and the shared files stay where they are. Returns the registry for every later run.
 */
function migrate(base) {
  if (exists(registryFile(base))) return read(base)
  const registry = defaultRegistry()
  const mainDir = profileDir(base, registry.active)
  fs.mkdirSync(mainDir, { recursive: true })
  let entries = []
  try {
    entries = fs.readdirSync(base)
  } catch {
    entries = []
  }
  for (const name of entries) {
    if (SHARED.has(name)) continue
    const from = path.join(base, name)
    const to = path.join(mainDir, name)
    if (exists(to)) continue
    try {
      fs.renameSync(from, to)
    } catch {
      // Another drive or a lock: copy instead, then drop the old copy.
      try {
        fs.cpSync(from, to, { recursive: true })
        fs.rmSync(from, { recursive: true, force: true })
      } catch {
        // A file that cannot move stays shared; the launcher still starts.
      }
    }
  }
  return save(base, registry)
}

function argValue(argv, name) {
  const args = Array.isArray(argv) ? argv.map(String) : []
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === name && index + 1 < args.length) return args[index + 1]
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1)
  }
  return ''
}

/**
 * What the launcher calls once, at start-up, before it reads any store.
 *
 * `needsPicker` is true when the registry asks for a picker, there is more than one profile and
 * this run was not told which profile to open. A forced `--profile=<id>` skips the picker and
 * becomes the active profile.
 */
function prepare(base, argv = []) {
  const registry = migrate(base)
  const forced = argValue(argv, '--profile')
  if (forced && registry.profiles.some((profile) => profile.id === forced)) {
    registry.active = forced
    save(base, registry)
  }
  const active = registry.profiles.find((profile) => profile.id === registry.active) || registry.profiles[0]
  const dataDir = profileDir(base, active.id)
  fs.mkdirSync(dataDir, { recursive: true })
  if (active.id !== registry.active) {
    registry.active = active.id
    save(base, registry)
  }
  const skipped = argv.includes('--profile-chosen') || Boolean(forced)
  return {
    base,
    registry,
    active,
    dataDir,
    needsPicker: registry.askAtStart && registry.profiles.length > 1 && !skipped,
  }
}

function view(base) {
  return snapshot(migrate(base))
}

function newId(registry) {
  for (let tries = 0; tries < 20; tries += 1) {
    const id = `p-${crypto.randomBytes(4).toString('hex')}`
    if (!registry.profiles.some((profile) => profile.id === id)) return id
  }
  return `p-${Date.now().toString(36)}`
}

function nameError(registry, name, exceptId) {
  if (!name) return 'A profile needs a name.'
  const taken = registry.profiles.some(
    (profile) => profile.id !== exceptId && profile.name.toLowerCase() === name.toLowerCase(),
  )
  return taken ? 'A profile with that name already exists.' : ''
}

function add(base, input = {}) {
  const registry = migrate(base)
  const name = cleanName(input.name)
  const error = nameError(registry, name, '')
  if (error) return { ok: false, error }
  if (registry.profiles.length >= MAX_PROFILES) {
    return { ok: false, error: `A PC can have ${MAX_PROFILES} profiles at most.` }
  }
  const profile = {
    id: newId(registry),
    name,
    color: cleanColor(input.color),
    icon: cleanIcon(input.icon),
    createdAt: new Date().toISOString(),
  }
  fs.mkdirSync(profileDir(base, profile.id), { recursive: true })
  registry.profiles.push(profile)
  const saved = save(base, registry)
  return { ok: true, ...snapshot(saved) }
}

function edit(base, id, input = {}) {
  const registry = migrate(base)
  const profile = registry.profiles.find((entry) => entry.id === String(id || ''))
  if (!profile) return { ok: false, error: 'That profile does not exist.' }
  if (input.name !== undefined) {
    const name = cleanName(input.name)
    const error = nameError(registry, name, profile.id)
    if (error) return { ok: false, error }
    profile.name = name
  }
  if (input.color !== undefined) profile.color = cleanColor(input.color)
  if (input.icon !== undefined) profile.icon = cleanIcon(input.icon)
  const saved = save(base, registry)
  return { ok: true, ...snapshot(saved) }
}

function remove(base, id) {
  const registry = migrate(base)
  const profile = registry.profiles.find((entry) => entry.id === String(id || ''))
  if (!profile) return { ok: false, error: 'That profile does not exist.' }
  if (profile.id === registry.active) {
    return { ok: false, error: 'Switch to another profile before deleting this one.' }
  }
  if (registry.profiles.length <= 1) {
    return { ok: false, error: 'The last profile cannot be deleted.' }
  }
  registry.profiles = registry.profiles.filter((entry) => entry.id !== profile.id)
  const saved = save(base, registry)
  try {
    fs.rmSync(profileDir(base, profile.id), { recursive: true, force: true })
  } catch {
    // A folder that cannot be deleted leaves files behind, but the profile is gone from the list.
  }
  return { ok: true, ...snapshot(saved) }
}

function setActive(base, id) {
  const registry = migrate(base)
  if (!registry.profiles.some((profile) => profile.id === String(id || ''))) {
    return { ok: false, error: 'That profile does not exist.' }
  }
  registry.active = String(id)
  const saved = save(base, registry)
  return { ok: true, ...snapshot(saved) }
}

function setAskAtStart(base, value) {
  const registry = migrate(base)
  registry.askAtStart = Boolean(value)
  const saved = save(base, registry)
  return { ok: true, ...snapshot(saved) }
}

module.exports = {
  VERSION,
  MAX_PROFILES,
  NAME_MAX,
  COLORS,
  ICONS,
  registryFile,
  profileDir,
  savesDir,
  migrate,
  prepare,
  view,
  read,
  add,
  edit,
  remove,
  setActive,
  setAskAtStart,
}
