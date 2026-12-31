'use strict'

// Installing games from a disc into the launcher's games folder. Each game goes into its platform
// folder (romsRoot/<slug>). A single-file game is copied as one file; a game that needs track files
// (.cue/.gdi/.m3u/.ccd/.mds and whatever they name) is copied whole into a folder named after the
// game, with its files in the same shape as on the disc. The disc rules stay in disc-format; this
// module plans, checks and copies.

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const format = require('./disc-format')
const core = require('../vendor/netstar-core')

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

function pathKey(target) {
  const resolved = path.resolve(target)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function lstatExists(target) {
  try {
    fs.lstatSync(target)
    return true
  } catch {
    return false
  }
}

/** A folder name Windows accepts, made from the game's own name. */
function safeFolderName(name) {
  let cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
  if (!cleaned || cleaned === '.' || cleaned === '..') cleaned = 'Game'
  if (WINDOWS_RESERVED.test(cleaned)) cleaned = `${cleaned}_`
  return cleaned.slice(0, 120)
}

/** Old CUE sheets often use the Windows code page; Latin-1 keeps every byte of those names. */
function readText(file) {
  const buffer = fs.readFileSync(file)
  let bytes = buffer
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3)
  let text = bytes.toString('utf8')
  if (text.includes('\ufffd')) text = bytes.toString('latin1')
  return text.replace(/^\ufeff/, '')
}

function cueReferences(text) {
  const refs = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const match = /^FILE\s+(?:"([^"]+)"|(\S+))(?:\s+\S+)?\s*$/i.exec(line)
    if (!match) continue
    const name = (match[1] || match[2] || '').trim()
    if (name) refs.push(name)
  }
  return refs
}

function gdiReferences(text) {
  const refs = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const match = /^\d+\s+\d+\s+\d+\s+\d+\s+(.+?)\s+\d+\s*$/.exec(line)
    if (!match) continue
    let name = match[1].trim()
    if (name.length >= 2 && name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1).trim()
    if (name) refs.push(name)
  }
  return refs
}

function m3uReferences(text) {
  const refs = []
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line.length >= 2 && line.startsWith('"') && line.endsWith('"')) line = line.slice(1, -1).trim()
    if (line) refs.push(line)
  }
  return refs
}

function siblingReferences(file, extensions) {
  const dir = path.dirname(file)
  const stem = path.basename(file, path.extname(file)).toLowerCase()
  let entries = []
  try {
    entries = fs.readdirSync(dir)
  } catch {
    return []
  }
  return entries.filter((name) => {
    const extension = path.extname(name).toLowerCase()
    return extensions.includes(extension) && path.basename(name, path.extname(name)).toLowerCase() === stem
  })
}

/** Every file one game needs, with its path relative to the game's folder on the disc. */
function collectNeeded(disc) {
  const sourceRoot = format.real(disc.folder)
  const primary = format.real(disc.romPath)
  const label = disc.name || (disc.rom ? path.basename(disc.rom, path.extname(disc.rom)) : 'game')

  const ensureFile = (file) => {
    const real = format.real(file)
    if (!format.inside(sourceRoot, real)) {
      throw new Error(`${label}: ${path.basename(file)} points outside the game folder.`)
    }
    if (!format.isFile(real)) throw new Error(`${label}: ${path.basename(file)} is missing from the game folder.`)
    return real
  }

  const resolveRef = (fromDir, ref) => {
    const candidate = String(ref)
      .split(/[\\/]+/)
      .join(path.sep)
    const real = format.real(path.resolve(fromDir, candidate))
    if (!format.inside(sourceRoot, real)) throw new Error(`${label}: ${ref} points outside the game folder.`)
    if (!format.isFile(real)) throw new Error(`${label}: ${ref} is missing from the game folder.`)
    return real
  }

  const found = new Map()
  const visited = new Set()

  const walk = (file) => {
    const real = ensureFile(file)
    const key = pathKey(real)
    if (!found.has(key)) found.set(key, real)
    if (visited.has(key)) return
    visited.add(key)

    const extension = path.extname(real).toLowerCase()
    const dir = path.dirname(real)
    let refs = []
    if (extension === '.cue') {
      refs = cueReferences(readText(real))
      if (refs.length === 0) throw new Error(`${label}: no tracks are listed in ${path.basename(real)}.`)
    } else if (extension === '.gdi') {
      refs = gdiReferences(readText(real))
      if (refs.length === 0) throw new Error(`${label}: no tracks are listed in ${path.basename(real)}.`)
    } else if (extension === '.m3u') {
      refs = m3uReferences(readText(real))
      if (refs.length === 0) throw new Error(`${label}: no games are listed in ${path.basename(real)}.`)
    } else if (extension === '.ccd') {
      refs = siblingReferences(real, ['.img', '.sub'])
    } else if (extension === '.mds') {
      refs = siblingReferences(real, ['.mdf'])
    }

    for (const ref of refs) {
      if (extension === '.ccd' || extension === '.mds') walk(path.join(dir, ref))
      else walk(resolveRef(dir, ref))
    }
  }

  walk(primary)

  return [...found.values()].map((source) => {
    const relative = path.relative(sourceRoot, source)
    if (!relative || relative === '.' || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`${label}: the game files must stay in the game folder.`)
    }
    return { source, relative: relative.split(path.sep).join('/') }
  })
}

/**
 * Works out where one game goes and which files it needs. Nothing is written here, so the caller can
 * ask about a game already in the games folder before anything is touched.
 */
function plan(disc, romsRoot) {
  const slug = String(disc.slug || '')
  const platformFolder = core.platforms.romFolder(romsRoot, slug)
  const files = collectNeeded(disc)
  const label = disc.name || (disc.rom ? path.basename(disc.rom, path.extname(disc.rom)) : 'Game')
  const multi = files.length > 1
  const target = multi
    ? path.join(platformFolder, safeFolderName(label))
    : path.join(platformFolder, path.basename(disc.romPath))
  if (!format.inside(platformFolder, target)) throw new Error(`${label}: the install path is not valid.`)

  const targetKey = pathKey(target)
  for (const file of files) {
    const sourceKey = pathKey(file.source)
    if (sourceKey === targetKey) throw new Error(`${label} is already in your games folder.`)
    if (multi && sourceKey.startsWith(`${targetKey}${path.sep}`)) {
      throw new Error(`${label} is already in your games folder.`)
    }
  }

  return {
    name: label,
    slug,
    platform: disc.platform || slug,
    files,
    multi,
    target,
    platformFolder,
  }
}

/** Copies one planned game into place: into a temporary name first, then renamed to its target. */
async function copy(planned, options = {}) {
  const replace = Boolean(options.replace)
  if (lstatExists(planned.target) && !replace) throw new Error('That game is already in your games folder.')
  await fsp.mkdir(planned.platformFolder, { recursive: true })
  const temp = path.join(
    planned.platformFolder,
    `.installing-${process.pid}-${Date.now()}-${crypto.randomBytes(5).toString('hex')}`,
  )
  try {
    if (planned.multi) {
      await fsp.mkdir(temp, { recursive: true })
      for (const file of planned.files) {
        const dest = path.join(temp, ...file.relative.split('/'))
        if (!format.inside(temp, dest)) throw new Error(`${planned.name}: the install path is not valid.`)
        await fsp.mkdir(path.dirname(dest), { recursive: true })
        await fsp.copyFile(file.source, dest, fs.constants.COPYFILE_EXCL)
      }
    } else {
      await fsp.copyFile(planned.files[0].source, temp, fs.constants.COPYFILE_EXCL)
    }
    if (lstatExists(planned.target)) {
      if (!replace) throw new Error('That game is already in your games folder.')
      await fsp.rm(planned.target, { recursive: true, force: true })
    }
    await fsp.rename(temp, planned.target)
  } catch (error) {
    await fsp.rm(temp, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

function itemLabel(item) {
  const source = item || {}
  const file = String(source.file || '')
  if (file) return path.basename(file, path.extname(file)) || file
  const folder = String(source.folder || '')
  return path.basename(folder) || 'A game'
}

/**
 * Installs a list of scanned games. `resolve` checks each item against the discs currently mounted
 * and returns its disc record. With existing: 'ask', any game already at its target stops the batch
 * before copying and returns the conflicts so the page can ask; a second call with 'replace' or
 * 'skip' carries out the answer.
 */
async function install(payload, options = {}) {
  try {
    const rawRoot = String(options.romsRoot || '').trim()
    if (!rawRoot) throw new Error('The games folder is not set. Choose one in Settings → Advanced.')
    const romsRoot = path.resolve(rawRoot)
    const resolve = options.resolve
    if (typeof resolve !== 'function') throw new Error('The disc drives could not be read.')
    const items = payload && Array.isArray(payload.games) ? payload.games : []
    if (items.length === 0) throw new Error('Choose at least one game to install.')
    let mode = payload && payload.existing
    if (mode !== 'replace' && mode !== 'skip') mode = 'ask'

    const failed = []
    const plans = []
    for (const item of items) {
      try {
        const disc = resolve(item || {})
        plans.push(plan(disc, romsRoot))
      } catch (error) {
        failed.push({ name: itemLabel(item), error: String((error && error.message) || error) })
      }
    }

    const unique = []
    const seen = new Map()
    for (const planned of plans) {
      const key = pathKey(planned.target)
      if (seen.has(key)) {
        failed.push({
          name: planned.name,
          error: `Another selected game (${seen.get(key)}) uses the same install folder or file name.`,
        })
        continue
      }
      seen.set(key, planned.name)
      unique.push(planned)
    }

    if (unique.length === 0) {
      if (failed.length === 1) throw new Error(failed[0].error)
      throw new Error(failed.length ? `None of the games could be installed: ${failed[0].error}` : 'That game could not be installed.')
    }

    if (mode === 'ask') {
      const conflicts = unique.filter((planned) => lstatExists(planned.target))
      if (conflicts.length > 0) {
        return {
          ok: false,
          needsDecision: true,
          conflicts: conflicts.map((planned) => ({
            name: planned.name,
            platform: planned.platform || planned.slug,
          })),
          failed,
        }
      }
    }

    const installed = []
    const skipped = []
    for (const planned of unique) {
      const exists = lstatExists(planned.target)
      if (exists && mode === 'skip') {
        skipped.push(planned.name)
        continue
      }
      try {
        await copy(planned, { replace: mode === 'replace' })
        installed.push(planned.name)
      } catch (error) {
        failed.push({ name: planned.name, error: String((error && error.message) || error) })
      }
    }

    return { ok: true, installed, skipped, failed, destination: romsRoot }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

module.exports = {
  plan,
  exists: lstatExists,
  copy,
  install,
  safeFolderName,
}
