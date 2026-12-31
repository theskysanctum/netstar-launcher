'use strict'

// The SkyDisc disc rules, shared by the Disc Loader and the Disc Builder. They are the rules of the
// Batocera SkyDisc add-on, kept the same here so a disc made on this PC reads the same way there.
//
// One game:
//
//   <disc folder>/root   marker file; its content is not read
//   <disc folder>/emu    one line: the platform key (psx, saturn, ...)
//   <disc folder>/rom    one line: the ROM file, relative to the disc folder
//   <disc folder>/<ROM>  the ROM itself
//
// A SkySet is a folder with root and emu but no rom marker: every ROM file directly in it is a
// game for that platform. A build source is one folder per platform key with the ROM files inside,
// plus an optional bios/ folder that goes to the disc root.

const fs = require('node:fs')
const path = require('node:path')
const core = require('../vendor/netstar-core')

const MARKER = 'root'
const EMU_FILE = 'emu'
const ROM_FILE = 'rom'
// Joliet holds 64 characters in one name; a longer name is refused before a build starts.
const JOLIET_NAME_LIMIT = 64

class DiscError extends Error {}

/** The first non-empty line of a small text file, or '' when there is none. */
function firstLine(file) {
  try {
    return (
      fs
        .readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)[0] || ''
    )
  } catch {
    return ''
  }
}

function isFile(target) {
  try {
    return fs.statSync(target).isFile()
  } catch {
    return false
  }
}

function isDirectory(target) {
  try {
    return fs.statSync(target).isDirectory()
  } catch {
    return false
  }
}

function isLink(target) {
  try {
    return fs.lstatSync(target).isSymbolicLink()
  } catch {
    return false
  }
}

/** The real path of a target, or its resolved path when it is not there any more. */
function real(target) {
  try {
    return fs.realpathSync(target)
  } catch {
    return path.resolve(target)
  }
}

/** Whether target sits inside root, and is not root itself. */
function inside(root, target) {
  const relative = path.relative(root, target)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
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

/** The platform for one disc key, or null. The key has to be the platform's own slug, as in SkyDisc. */
function platformFor(key) {
  const text = String(key || '').trim()
  if (!text) return null
  const platform = core.platforms.find(text)
  return platform && platform.slug === text ? platform : null
}

/** Every platform key the disc tools accept, in the platform table's order. */
function platformKeys() {
  return core.platforms.all().map((platform) => platform.slug)
}

// --- Plain romset folders -----------------------------------------------------------------------

// A disc made without the root, emu and rom markers can still hold a romset: a folder named after a
// platform ("Genesis Collection", "MegaDrive", "SNES"), or a disc whose label names one, with ROM
// files directly inside. It is read like a SkySet: every ROM file the platform accepts is a game,
// and a .cue wins over its .bin tracks. Words that only say "these are games" are ignored.
const NAME_FILLER = new Set([
  'roms',
  'rom',
  'romset',
  'romsets',
  'games',
  'game',
  'collection',
  'collections',
  'set',
  'sets',
  'disc',
  'discs',
  'disk',
  'disks',
  'iso',
  'backup',
  'backups',
  'archive',
  'archives',
  'library',
  'full',
  'pack',
  'the',
  'my',
  'all',
  'usa',
  'europe',
  'eur',
  'japan',
  'jp',
  'world',
  'pal',
  'ntsc',
])

// Common names for a platform, mapped onto the platform keys the launcher uses. Most are the short
// names people give a romset folder or an old disc label.
const NAME_ALIASES = {
  genesis: 'megadrive',
  megadrive: 'megadrive',
  'mega drive': 'megadrive',
  'sega genesis': 'megadrive',
  'sega mega drive': 'megadrive',
  'mega cd': 'megacd',
  'sega cd': 'megacd',
  segacd: 'megacd',
  megacd: 'megacd',
  'master system': 'mastersystem',
  'sega master system': 'mastersystem',
  sms: 'mastersystem',
  'game gear': 'gamegear',
  gamegear: 'gamegear',
  'sega 32x': 'sega32x',
  '32x': 'sega32x',
  'super nintendo': 'snes',
  'super nes': 'snes',
  'super famicom': 'snes',
  snes: 'snes',
  nes: 'nes',
  famicom: 'nes',
  'nintendo entertainment system': 'nes',
  n64: 'n64',
  'nintendo 64': 'n64',
  playstation: 'psx',
  'playstation 1': 'psx',
  'sony playstation': 'psx',
  ps1: 'psx',
  psx: 'psx',
  'playstation 2': 'ps2',
  ps2: 'ps2',
  'sega saturn': 'saturn',
  saturn: 'saturn',
  dreamcast: 'dreamcast',
  'sega dreamcast': 'dreamcast',
  'game boy': 'gb',
  gameboy: 'gb',
  'game boy color': 'gbc',
  gameboycolor: 'gbc',
  'game boy advance': 'gba',
  gameboyadvance: 'gba',
  'turbografx 16': 'pcengine',
  turbografx: 'pcengine',
  'pc engine': 'pcengine',
  'neo geo': 'neogeo',
  neogeo: 'neogeo',
  'atari 2600': 'atari2600',
  'atari 5200': 'atari5200',
  'atari 7800': 'atari7800',
  'sega sg-1000': 'sg1000',
  'sg-1000': 'sg1000',
}

function nameWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

/** The platform a folder or disc name points at, or null when it names none or more than one. */
function platformFromName(text) {
  const tokens = nameWords(text)
  if (tokens.length === 0) return null

  const full = tokens.join(' ')
  const direct = platformFor(full.replace(/ /g, ''))
  if (direct) return direct
  if (NAME_ALIASES[full]) return platformFor(NAME_ALIASES[full])

  const words = tokens.filter((token) => !NAME_FILLER.has(token))
  if (words.length === 0) return null
  const joined = words.join(' ')
  const compact = joined.replace(/ /g, '')
  const whole = platformFor(compact) || (NAME_ALIASES[joined] ? platformFor(NAME_ALIASES[joined]) : null)
  if (whole) return whole

  const found = new Set()
  for (let index = 0; index < words.length; index += 1) {
    const phrases = [words[index]]
    if (index + 1 < words.length) phrases.push(`${words[index]} ${words[index + 1]}`)
    for (const phrase of phrases) {
      const platform =
        platformFor(phrase.replace(/ /g, '')) ||
        (NAME_ALIASES[phrase] ? platformFor(NAME_ALIASES[phrase]) : null)
      if (platform) found.add(platform.slug)
    }
  }
  return found.size === 1 ? platformFor([...found][0]) : null
}

/** The platform a plain folder stands for: its own name first, then the disc label. */
function plainPlatform(folderName, driveLabel) {
  return platformFromName(folderName) || platformFromName(driveLabel)
}

/** Checks the root marker and the emu file of one folder. Returns { key, platform }. */
function folderKey(folder, platform) {
  if (!isFile(path.join(folder, MARKER))) throw new DiscError('The root marker file is missing.')
  const key = firstLine(path.join(folder, EMU_FILE))
  if (!key) throw new DiscError('The emu file is missing or empty.')
  const found = platform(key)
  if (!found) throw new DiscError(`"${key}" is not a platform key the launcher can run.`)
  return { key, platform: found }
}

function entryFields(folder, key, platform, rom, romPath, name, options) {
  return {
    folder,
    key,
    slug: platform.slug,
    platform: platform.name,
    rom,
    romPath,
    name,
    collection: options.collection || '',
    skyset: options.skyset || '',
    mount: options.mount || '',
    plain: Boolean(options.plain),
    warning: '',
    error: '',
  }
}

/** Reads one disc folder with root, emu and rom. Throws DiscError with the reason. */
function resolveDisc(folder, options = {}) {
  const platform = options.platformFor || platformFor
  const base = real(path.resolve(String(folder || '')))
  if (!isDirectory(base)) throw new DiscError('The disc folder is not there any more.')
  const { key, platform: known } = folderKey(base, platform)

  const rom = firstLine(path.join(base, ROM_FILE))
  if (!rom) throw new DiscError('The rom file is missing or empty.')
  if (path.isAbsolute(rom)) throw new DiscError('The rom file must name a file inside the disc folder.')

  const romPath = real(path.join(base, rom))
  if (!inside(base, romPath)) throw new DiscError('The rom file must stay inside the disc folder.')
  if (!isFile(romPath)) throw new DiscError(`${rom} is not in the disc folder.`)

  return entryFields(base, key, known, rom, romPath, path.basename(base) || 'disc', {
    collection: options.collection,
    mount: options.mount,
  })
}

/** Reads one ROM file of a SkySet folder. Throws DiscError with the reason. */
function resolveSetGame(folder, romName, options = {}) {
  const platform = options.platformFor || platformFor
  const base = real(path.resolve(String(folder || '')))
  if (!isDirectory(base)) throw new DiscError('The SkySet folder is not there any more.')
  const { key, platform: known } = folderKey(base, platform)

  const name = String(romName || '')
  if (
    !name ||
    path.isAbsolute(name) ||
    path.basename(name) !== name ||
    name === '.' ||
    name === '..' ||
    name.startsWith('.')
  ) {
    throw new DiscError('The rom file must name a file inside the SkySet folder.')
  }

  const romPath = real(path.join(base, name))
  if (!inside(base, romPath)) throw new DiscError('The rom file must stay inside the SkySet folder.')
  if (!isFile(romPath)) throw new DiscError(`${name} is not in the SkySet folder.`)

  return entryFields(base, key, known, name, romPath, path.basename(name, path.extname(name)) || name, {
    collection: options.collection,
    skyset: path.basename(base) || 'SkySet',
    mount: options.mount,
  })
}

const MULTI_FILE_EXTENSIONS = new Set(['.cue', '.gdi', '.m3u', '.ccd', '.mds'])
const BOXART_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg'])

/** A bare file name that sits directly in the set folder, or '' for a nested or outside path. */
function topLevelName(ref) {
  const text = String(ref || '').trim().replace(/\\/g, '/')
  if (!text || text.startsWith('/') || /^[a-z]:/i.test(text)) return ''
  const normalized = path.posix.normalize(text)
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.includes('/')) {
    return ''
  }
  return normalized
}

/**
 * Top-level files that belong to a CUE, GDI, M3U, CCD or MDS game, so they are not listed as games
 * on their own. Files in subfolders are never entries of their own, so only bare names matter here.
 */
function companionFiles(base, entries) {
  const available = new Map()
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue
    available.set(entry.name.toLowerCase(), entry.name)
  }
  const hidden = new Set()
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue
    const extension = path.extname(entry.name).toLowerCase()
    if (!MULTI_FILE_EXTENSIONS.has(extension)) continue
    const file = path.join(base, entry.name)
    let refs = []
    try {
      if (extension === '.cue') refs = cueReferences(readText(file))
      else if (extension === '.gdi') refs = gdiReferences(readText(file))
      else if (extension === '.m3u') refs = m3uReferences(readText(file))
      else if (extension === '.ccd') refs = siblingReferences(file, ['.img', '.sub'])
      else if (extension === '.mds') refs = siblingReferences(file, ['.mdf'])
    } catch {
      continue
    }
    for (const ref of refs) {
      const name = topLevelName(ref)
      if (!name) continue
      const key = name.toLowerCase()
      if (key === entry.name.toLowerCase()) continue
      const found = available.get(key)
      if (found) hidden.add(found.toLowerCase())
    }
  }
  return hidden
}

/**
 * The games one set folder holds, read once. `accept(name)` picks the files that count as games: a
 * SkySet takes every game file and skips box art images, and a plain folder takes only the
 * extensions its platform accepts. Track files named by a CUE, GDI, M3U, CCD or MDS are part of
 * that game, not games of their own. Two
 * files with the same game name count as one game: a .cue wins over its .bin tracks, and any other
 * pair keeps the first file and adds a warning line. The directory listing already says which
 * entries are files, so a disc with hundreds of games is not asked about each one in turn.
 */
function setGames(base, key, platform, options, accept) {
  const setName = path.basename(base) || options.driveLabel || 'Disc'
  let entries = []
  try {
    entries = fs.readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  } catch {
    throw new DiscError('The SkySet folder cannot be read.')
  }

  const hidden = companionFiles(base, entries)
  const groups = new Map()
  const outside = []
  for (const entry of entries) {
    const name = entry.name
    if (name.startsWith('.') || name === MARKER || name === EMU_FILE || name === ROM_FILE) continue
    if (hidden.has(name.toLowerCase())) continue
    const extension = path.extname(name)
    if (BOXART_EXTENSIONS.has(extension.toLowerCase())) continue
    let romPath = path.join(base, name)
    if (entry.isSymbolicLink()) {
      romPath = real(romPath)
      if (!inside(base, romPath)) {
        outside.push(name)
        continue
      }
      if (!isFile(romPath)) continue
    } else if (!entry.isFile()) {
      continue
    }
    if (accept && !accept(name)) continue
    const stem = path.basename(name, extension) || name
    const folded = stem.toLowerCase()
    if (!groups.has(folded)) groups.set(folded, [])
    groups.get(folded).push({ name, stem, extension: extension.toLowerCase(), romPath })
  }

  const games = []
  const problems = outside.map((name) => `${name} points outside the SkySet folder.`)
  for (const folded of [...groups.keys()].sort()) {
    const group = groups.get(folded)
    const chosen = group.find((item) => item.extension === '.cue') || group[0]
    if (chosen.extension !== '.cue') {
      for (const other of group) {
        if (other !== chosen) {
          problems.push(`${other.name} has the same game name as ${chosen.name}; kept ${chosen.name}.`)
        }
      }
    }
    games.push(
      entryFields(base, key, platform, chosen.name, chosen.romPath, chosen.stem, {
        collection: options.collection,
        skyset: setName,
        mount: options.mount,
        plain: options.plain,
      }),
    )
  }
  return { games, problems }
}

/**
 * Reads a SkySet folder (root and emu, no rom marker) into game records. Returns { games, problems }
 * and throws DiscError when the folder itself is not valid or holds no ROM files.
 */
function resolveSet(folder, options = {}) {
  const platform = options.platformFor || platformFor
  const base = real(path.resolve(String(folder || '')))
  if (!isDirectory(base)) throw new DiscError('The SkySet folder is not there any more.')
  const { key, platform: known } = folderKey(base, platform)
  const { games, problems } = setGames(base, key, known, options, null)
  if (games.length === 0) throw new DiscError('The SkySet has no ROM files.')
  return { games, problems }
}

/**
 * Reads a plain romset folder, without markers. Returns null when the folder does not name a
 * platform or holds no ROM file for it. The platform comes from the folder name, or the disc label.
 */
function resolvePlainSet(folder, options = {}) {
  const base = real(path.resolve(String(folder || '')))
  if (!isDirectory(base)) return null
  const platform = plainPlatform(path.basename(base), options.driveLabel || '')
  if (!platform) return null
  const accept = (name) => core.platforms.acceptsExtension(platform, path.extname(name))
  const { games, problems } = setGames(base, platform.slug, platform, { ...options, plain: true }, accept)
  if (games.length === 0) return null
  return { platform, games, problems }
}

/** Reads one ROM file of a plain romset folder. Throws DiscError with the reason. */
function resolvePlainGame(folder, romName, options = {}) {
  const base = real(path.resolve(String(folder || '')))
  if (!isDirectory(base)) throw new DiscError('The disc folder is not there any more.')
  const platform = plainPlatform(path.basename(base), options.driveLabel || '')
  if (!platform) throw new DiscError('That folder does not name a platform the launcher can run.')
  const name = String(romName || '')
  if (
    !name ||
    path.isAbsolute(name) ||
    path.basename(name) !== name ||
    name === '.' ||
    name === '..' ||
    name.startsWith('.')
  ) {
    throw new DiscError('The rom file must name a file inside the disc folder.')
  }
  const romPath = real(path.join(base, name))
  if (!inside(base, romPath)) throw new DiscError('The rom file must stay inside the disc folder.')
  if (!isFile(romPath)) throw new DiscError(`${name} is not in the disc folder.`)
  if (!core.platforms.acceptsExtension(platform, path.extname(name))) {
    throw new DiscError(`${name} is not a ROM file for ${platform.name}.`)
  }
  return entryFields(base, platform.slug, platform, name, romPath, path.basename(name, path.extname(name)) || name, {
    collection: options.collection,
    skyset: path.basename(base) || options.driveLabel || '',
    mount: options.mount,
    plain: true,
  })
}

/** Reads the entry the sheet starts: one disc folder, or one SkySet folder and its ROM file. */
function resolveEntry(payload, options = {}) {
  const folder = String((payload && payload.folder) || '')
  const file = String((payload && payload.file) || '')
  const plain = Boolean(payload && payload.plain)
  if (!folder) throw new DiscError('There is no disc folder to start.')
  if (!isDirectory(folder)) throw new DiscError('The disc folder is not there any more.')
  if (plain) return resolvePlainGame(folder, file, options)
  return file ? resolveSetGame(folder, file, options) : resolveDisc(folder, options)
}

/** A volume label ISO 9660 accepts: A-Z, 0-9 and _, at most 32 characters. */
function sanitizeLabel(text) {
  const cleaned = String(text || '')
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
  return cleaned.slice(0, 32) || 'SKYDISC'
}

/**
 * Reads a build source of <platform key>/<ROM files> into a disc plan. Box art PNG, JPG and JPEG
 * files are not games; each one is kept with the game that has the same name. Returns the games,
 * the folders that are not platform keys, the names over the Joliet limit and the pairs of files
 * that share one game name.
 */
function planLoader(source, options = {}) {
  const platform = options.platformFor || platformFor
  const root = path.resolve(String(source || ''))
  if (!isDirectory(root)) throw new DiscError('That source folder is not there.')

  const discs = []
  const unknown = []
  const tooLong = []
  const conflicts = []

  let top = []
  try {
    top = fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  } catch (error) {
    throw new DiscError(`That source folder cannot be read: ${(error && error.message) || error}`)
  }

  for (const entry of top) {
    if (entry.name.startsWith('.') || !entry.isDirectory()) continue
    if (entry.name === 'bios') continue
    const key = entry.name
    const known = platform(key)
    if (!known) {
      unknown.push(key)
      continue
    }
    const folder = path.join(root, key)
    let files = []
    try {
      files = fs
        .readdirSync(folder, { withFileTypes: true })
        .filter((item) => item.isFile() && !item.name.startsWith('.'))
        .map((item) => item.name)
        .sort((a, b) => a.localeCompare(b))
    } catch (error) {
      throw new DiscError(`Cannot read ${folder}: ${(error && error.message) || error}`)
    }

    const seen = new Map()
    const games = new Map()
    const images = []
    for (const file of files) {
      const extension = path.extname(file)
      if (BOXART_EXTENSIONS.has(extension.toLowerCase())) {
        images.push(file)
        continue
      }
      const stem = path.basename(file, extension)
      const folded = stem.toLowerCase()
      if (seen.has(folded)) {
        conflicts.push(`${key}/${seen.get(folded)} and ${key}/${file} share one game name`)
        continue
      }
      seen.set(folded, file)
      if (stem.length > JOLIET_NAME_LIMIT) {
        tooLong.push(`${key}/${file} (game name is over ${JOLIET_NAME_LIMIT} characters)`)
        continue
      }
      if (file.length > JOLIET_NAME_LIMIT) {
        tooLong.push(`${key}/${file} (file name is over ${JOLIET_NAME_LIMIT} characters)`)
        continue
      }
      const disc = {
        key,
        slug: known.slug,
        platform: known.name,
        game: stem,
        file,
        source: path.join(folder, file),
        boxart: [],
      }
      discs.push(disc)
      games.set(folded, disc)
    }
    for (const file of images) {
      const stem = path.basename(file, path.extname(file))
      const disc = games.get(stem.toLowerCase())
      if (!disc) continue
      if (file.length > JOLIET_NAME_LIMIT) {
        tooLong.push(`${key}/${file} (file name is over ${JOLIET_NAME_LIMIT} characters)`)
        continue
      }
      disc.boxart.push({ file, source: path.join(folder, file) })
    }
  }

  return { discs, unknown, tooLong, conflicts }
}

/** Reads the optional bios/ folder of a source. Returns the files to copy to the disc root. */
function planBios(source) {
  const root = path.join(path.resolve(String(source || '')), 'bios')
  if (!fs.existsSync(root)) return []
  if (isLink(root) || !isDirectory(root)) {
    throw new DiscError('bios in the source folder must be a normal folder.')
  }
  const files = []
  const walk = (folder) => {
    const entries = fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(folder, entry.name)
      const relative = path.relative(root, full).split(path.sep).join('/')
      if (entry.isSymbolicLink()) {
        throw new DiscError(`${relative} is a symbolic link; symbolic links are not supported.`)
      }
      if (entry.isDirectory()) {
        if (relative.split('/').some((part) => part.length > JOLIET_NAME_LIMIT)) {
          throw new DiscError(`bios/${relative} is over ${JOLIET_NAME_LIMIT} characters in a name.`)
        }
        walk(full)
        continue
      }
      if (!entry.isFile()) continue
      if (relative.split('/').some((part) => part.length > JOLIET_NAME_LIMIT)) {
        throw new DiscError(`bios/${relative} is over ${JOLIET_NAME_LIMIT} characters in a name.`)
      }
      files.push({ relative, source: full })
    }
  }
  walk(root)
  return files
}

/** The one sentence (or list) that stops a loader build, or '' when the plan is good. */
function loaderProblem(plan, source) {
  const problems = []
  if (plan.unknown.length) {
    problems.push(
      `These folders are not platform keys the launcher can run: ${plan.unknown.join(', ')}. Use a key such as psx, megadrive or snes.`,
    )
  }
  if (plan.tooLong.length) {
    problems.push(`Joliet holds at most ${JOLIET_NAME_LIMIT} characters in a name:\n  ${plan.tooLong.join('\n  ')}`)
  }
  if (plan.conflicts.length) {
    problems.push(
      'Keep one ROM per game (for a CUE disc, keep only the .cue and its .bin files will not be needed as separate games):\n  ' +
        plan.conflicts.join('\n  '),
    )
  }
  if (problems.length) return problems.join('\n')
  if (plan.discs.length === 0) {
    return `No games found in ${path.resolve(String(source || ''))}. Pick the folder that holds your platform folders, such as psx/ or megadrive/, and put each game inside its platform folder.`
  }
  return ''
}

/** Writes the loader shape into target: <key>/<game>/root, emu, rom, the ROM file and box art, plus bios/. */
function writeLoaderTree(discs, target, biosFiles = []) {
  for (const disc of discs) {
    const folder = path.join(target, disc.key, disc.game)
    fs.mkdirSync(folder, { recursive: true })
    fs.copyFileSync(disc.source, path.join(folder, disc.file))
    for (const art of disc.boxart || []) {
      fs.copyFileSync(art.source, path.join(folder, art.file))
    }
    fs.writeFileSync(path.join(folder, MARKER), 'disc\n')
    fs.writeFileSync(path.join(folder, EMU_FILE), `${disc.key}\n`)
    fs.writeFileSync(path.join(folder, ROM_FILE), `${disc.file}\n`)
  }
  for (const item of biosFiles) {
    const dest = path.join(target, 'bios', ...item.relative.split('/'))
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(item.source, dest)
  }
  return { games: discs.length, bios: biosFiles.length }
}

module.exports = {
  MARKER,
  EMU_FILE,
  ROM_FILE,
  JOLIET_NAME_LIMIT,
  DiscError,
  firstLine,
  isFile,
  isDirectory,
  isLink,
  real,
  inside,
  readText,
  cueReferences,
  gdiReferences,
  m3uReferences,
  siblingReferences,
  platformFor,
  platformKeys,
  platformFromName,
  plainPlatform,
  resolveDisc,
  resolveSetGame,
  resolveSet,
  resolvePlainSet,
  resolvePlainGame,
  resolveEntry,
  sanitizeLabel,
  planLoader,
  planBios,
  loaderProblem,
  writeLoaderTree,
}
