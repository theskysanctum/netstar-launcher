'use strict'

// The emulated library: every platform folder that holds something playable, the emulator each one
// opens in, and the launch that starts a game.
//
// Emulation is the launcher's own view now — the Emulation top level — so the library, the wiring it
// reads and the launch that starts a game live here. It was a program of its own once, and that
// window is no longer started.
//
// The files are the ones that program kept, in the same places: emulators.json and roms.json under
// %APPDATA%\NetStar ROMs, and setup.json under %APPDATA%\NetStar Setup. A machine that was wired
// before the move opens its platforms in the same emulators, with nothing to set up again.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { app } = require('electron')
const { spawn } = require('node:child_process')
const { pathToFileURL } = require('node:url')

const core = require('../vendor/netstar-core')
const gamepad = require('./gamepad')
const paths = require('./gaming-paths')
const retroCores = require('./core-download')
// Batocera's own table, copied out of its es_systems.yml: one entry per platform, in Batocera's
// order of preference, each with the cores it names. It is the library's defaults, so a platform
// wires itself instead of waiting for someone to pick an emulator.
const BATOCERA = require('./data/batocera-systems.json')

const STANDALONE_IDS = {
  mame: 'mame',
  dolphin: 'dolphin',
  dolphin_triforce: 'dolphin',
  pcsx2: 'pcsx2',
  duckstation: 'duckstation',
  melonds: 'melonds',
  // The rest of the emulators the core recognizes, under the names Batocera's table uses: a
  // platform whose standalone is installed opens in it rather than falling back to a core.
  rpcs3: 'rpcs3',
  cemu: 'cemu',
  // Batocera's table still names the original Xbox emulator xemu; the launcher uses xbased.
  xemu: 'xbased',
  xbased: 'xbased',
  xenia: 'xenia',
  // Standalone emulators up to 7th gen. Batocera's table names them as below.
  mesen: 'mesen',
  snes9x: 'snes9x',
  mgba: 'mgba',
  project64: 'project64',
  fusion: 'fusion',
  ares: 'ares',
  mednafen: 'mednafen',
  stella: 'stella',
  bigpemu: 'bigpemu',
  dosbox: 'dosbox',
  scummvm: 'scummvm',
  'xenia-canary': 'xenia',
  vita3k: 'vita3k',
  ppsspp: 'ppsspp',
  supermodel: 'supermodel',
  ryujinx: 'ryujinx',
  yuzu: 'yuzu',
  citra: 'citra',
  cxbx: 'cxbx',
  'cxbx-reloaded': 'cxbx',
  redream: 'redream',
  flycast: 'flycast',
  mupen64plus: 'mupen64plus',
  'solarus-run': 'solarus',
  'scummvm-run': 'scummvm',
  'easyrpg-player': 'easyrpg',
  'pico-8': 'pico8',
}

// Standalone emulators to try before Batocera's own entries for a platform, most wanted first.
// Batocera's table (electron/data/batocera-systems.json) is generated from es_systems.yml by
// tools/build-batocera-table.js, so preferences written there would be lost on a rebuild: they live
// here in code instead. Names are Batocera's emulator names, resolved through STANDALONE_IDS.
const STANDALONE_FIRST = {
  nes: ['mesen'],
  fds: ['mesen'],
  snes: ['snes9x'],
  gb: ['mgba'],
  gbc: ['mgba'],
  gba: ['mgba'],
  sgb: ['mgba'],
  megadrive: ['fusion'],
  'msu-md': ['fusion'],
  mastersystem: ['fusion'],
  gamegear: ['fusion'],
  sg1000: ['fusion'],
  segacd: ['fusion'],
  sega32x: ['fusion'],
  saturn: ['ares', 'mednafen'],
  pcengine: ['mednafen'],
  pcenginecd: ['mednafen'],
  supergrafx: ['mednafen'],
  pcfx: ['mednafen'],
  ngp: ['mednafen'],
  ngpc: ['mednafen'],
  wswan: ['mednafen'],
  wswanc: ['mednafen'],
  virtualboy: ['mednafen'],
  n64: ['mupen64plus', 'project64'],
}

// Emulators up to 7th gen that can boot a game disc from a real optical drive, and the arguments
// that start them into it. Each one uses its own way in:
//   PCSX2: -disc <drive> uses the host DVD drive as the source.
//   DuckStation: a boot filename of \\.\X: names a physical CD-ROM device, not an image file.
//   RPCS3: a path starting with the drive letter is read as that optical drive's raw disc.
//   xbased: its dashboard finds an Xbox disc in a GDOX-compatible PC drive; it has no drive flag.
// Dolphin, Xenia, Flycast, redream, Mednafen, Ares, RetroArch and the rest have no stock command
// line that boots a real disc drive, so they are not offered for this. Stock Xenia and Dolphin only
// play physical discs through GDOX's own bundled builds, and RPCS3 needs a compatible Blu-ray drive
// and the disc's key in data/redump.
const DISC_BOOTERS = [
  { id: 'pcsx2', name: 'PCSX2', console: 'PS2', args: (drive) => ['-fullscreen', '-disc', drive] },
  {
    id: 'duckstation',
    name: 'DuckStation',
    console: 'PS1',
    args: (drive) => ['-fullscreen', '--', `\\\\.\\${drive}`],
  },
  {
    id: 'rpcs3',
    name: 'RPCS3',
    console: 'PS3',
    args: (drive) => ['--no-gui', '--fullscreen', drive],
    hint: 'PS3 discs need a compatible Blu-ray drive and the disc key in data/redump.',
  },
  {
    id: 'xbased',
    name: 'xbased',
    console: 'Xbox',
    args: () => [],
    hint: 'xbased opens its dashboard; an Xbox disc in a GDOX-compatible drive shows first in Games.',
  },
]

let settings = null
let setup = null
let registry = null
let artCache = null
let artCacheAt = 0
let artworkCache = null
let artworkAt = 0

// What a running game asks of the shell: the launcher steps out of the way while it takes the
// screen, and comes back when it is gone (see main.js).
const hooks = { start: () => {}, end: () => {} }

function setSessionHooks(next = {}) {
  if (typeof next.start === 'function') hooks.start = next.start
  if (typeof next.end === 'function') hooks.end = next.end
}

/**
 * The library's own files. They live under the folder NetStar ROMs used, not under this program's
 * userData: the wiring the two shared before the move is the wiring this one keeps.
 */
function romsFile(name) {
  return path.join(app.getPath('appData'), 'NetStar ROMs', name)
}

function settingsFile() {
  return romsFile('roms.json')
}

function registryFile() {
  return romsFile('emulators.json')
}

function defaultSettings() {
  return { overrides: {} }
}

/**
 * NetStar Config's file, under the folder that app named itself: the BIOS folder, the emulator
 * paths picked by hand, and the RetroAchievements username (never the token).
 */
function setupFile() {
  return path.join(app.getPath('appData'), 'NetStar Setup', 'setup.json')
}

function defaultSetup() {
  return {
    biosRoot: path.join(os.homedir(), 'NetStar Shell', 'BIOS'),
    overrides: {},
    achievements: { username: '' },
  }
}

function currentSetup() {
  if (setup === null) {
    try {
      const parsed = JSON.parse(fs.readFileSync(setupFile(), 'utf8'))
      const defaults = defaultSetup()
      setup = {
        ...defaults,
        ...parsed,
        overrides: { ...defaults.overrides, ...(parsed.overrides || {}) },
        achievements: { ...defaults.achievements, ...(parsed.achievements || {}) },
      }
    } catch {
      setup = defaultSetup()
    }
  }
  return setup
}

function currentSettings() {
  if (settings === null) {
    try {
      const parsed = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))
      const defaults = defaultSettings()
      settings = {
        ...defaults,
        ...parsed,
        overrides: { ...defaults.overrides, ...(parsed.overrides || {}) },
      }
    } catch {
      settings = defaultSettings()
    }
  }

  // The folders belong to Settings → Advanced, so they are read fresh each time rather than saved
  // here: one choice covers every program, and a change made in the shell shows on the next scan.
  const shared = paths.read()
  return { ...settings, romsRoot: shared.romsRoot, pools: shared.pools, emulatorsRoot: shared.emulatorsRoot }
}

function currentRegistry() {
  if (registry === null) registry = core.EmulatorRegistry.load(registryFile())
  return registry
}

/**
 * Batocera's emulator entries for one platform, with STANDALONE_FIRST ahead of them. A standalone
 * that Batocera already lists keeps Batocera's own entry (and its cores); a duplicate standalone is
 * dropped, while every libretro entry is kept in order.
 */
function batoceraEntries(slug) {
  const base = BATOCERA.systems[slug] || []
  const entries = []
  const seen = new Set()
  const push = (entry) => {
    if (entry.emulator !== 'libretro') {
      if (seen.has(entry.emulator)) return
      seen.add(entry.emulator)
    }
    entries.push(entry)
  }
  for (const name of STANDALONE_FIRST[slug] || []) {
    push(base.find((entry) => entry.emulator === name) || { emulator: name, cores: [name] })
  }
  for (const entry of base) push(entry)
  return entries
}

/**
 * What Batocera would start this platform with, on this machine.
 *
 * First the emulators in STANDALONE_FIRST and Batocera's list that are already installed — a
 * standalone, or a libretro core on disk. When nothing is installed yet, the core Batocera names
 * first is returned with `pending` set: the first press fetches that core rather than opening a
 * dialog.
 */
function batoceraLaunch(slug, found) {
  const entries = batoceraEntries(slug)
  const retroArch = found.find((emulator) => emulator.id === 'retroarch') || null

  for (const entry of entries) {
    if (entry.emulator === 'libretro') {
      if (!retroArch) continue
      for (const name of entry.cores) {
        const file = retroCores.findCore(retroArch, name)
        if (file === null) continue
        return {
          emulatorPath: retroArch.exePath,
          argumentTemplate: `-L "${file}" "{rom}"`,
          name: 'RetroArch',
          core: name,
        }
      }
      continue
    }

    const id = STANDALONE_IDS[entry.emulator]
    const installed = id === undefined ? null : found.find((emulator) => emulator.id === id)
    if (installed) {
      // The emulator's own fullscreen/launch flags, not a bare ROM path: a standalone that opens
      // windowed on a TV has not really been set up.
      return {
        emulatorPath: installed.exePath,
        argumentTemplate: installed.argumentTemplate || core.wiring.launchTemplate(installed.exePath) || '"{rom}"',
        name: installed.name,
        core: (entry.cores || [])[0] || '',
      }
    }
  }

  if (retroArch) {
    for (const entry of entries) {
      if (entry.emulator !== 'libretro' || entry.cores.length === 0) continue
      // Batocera's first choice may not be published for Windows at all (pocketsnes is not), so the
      // whole list travels with the answer and the launch moves down it until a core lands.
      const name = entry.cores[0]
      return {
        emulatorPath: retroArch.exePath,
        argumentTemplate: `-L "${retroCores.corePath(retroArch, name)}" "{rom}"`,
        name: 'RetroArch',
        core: name,
        pending: name,
        pendingList: [...entry.cores],
      }
    }
  }

  return null
}

/** The registry the core reads: a path picked by hand first, then Batocera's defaults. */
function launchers(found) {
  return {
    for(slug) {
      const manual = currentRegistry().for(slug)
      if (manual) return manual
      const automatic = batoceraLaunch(slug, found)
      return automatic === null
        ? null
        : { emulatorPath: automatic.emulatorPath, argumentTemplate: automatic.argumentTemplate }
    },
  }
}

function detectedEmulators() {
  // One level into the shared emulators folder, which is where NetStar Store installs.
  return core.wiring.detectEmulators({
    overrides: handPickedOverrides(),
    extraRoots: paths.emulatorRoots(),
  })
}

// Both places a hand-picked emulator path can already be: NetStar Config's setup.json and the
// roms.json NetStar ROMs wrote for the same purpose. Config's wins, and neither file is rewritten.
function handPickedOverrides() {
  return { ...currentSettings().overrides, ...currentSetup().overrides }
}

// The launcher keeps the box art it has looked up, keyed "<slug>:<full path>". It is read at most
// once a minute, and an entry with no cover simply leaves the tile with its initial.
function art() {
  const file = path.join(app.getPath('appData'), 'netstar-shell', 'metadata.json')
  try {
    const stat = fs.statSync(file)
    if (artCache && stat.mtimeMs === artCacheAt) return artCache
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    artCache = parsed && typeof parsed === 'object' ? parsed : {}
    artCacheAt = stat.mtimeMs
  } catch {
    artCache = artCache || {}
  }
  return artCache
}

/**
 * The platform pictures RGSX downloads.
 *
 * Its catalogue lists every platform its sets cover with the folder its ROMs live in and an id; the
 * picture is artwork/<id>.png beside it. That folder is the same slug the library scans, so a
 * platform folder finds its own artwork without a second table. The catalogue can list a folder
 * twice — the plain set and a RomHacks set — and the plain one comes first.
 */
function platformArtwork() {
  const base = path.join(app.getPath('appData'), 'NetStar RGSX')
  const catalogue = path.join(base, 'catalog.json')
  let stat
  try {
    stat = fs.statSync(catalogue)
  } catch {
    return artworkCache || new Map()
  }
  if (artworkCache && stat.mtimeMs === artworkAt) return artworkCache
  const map = new Map()
  try {
    const parsed = JSON.parse(fs.readFileSync(catalogue, 'utf8'))
    for (const entry of Array.isArray(parsed.platforms) ? parsed.platforms : []) {
      const folder = String(entry.folder || '').toLowerCase()
      const id = Number(entry.id)
      if (!folder || !Number.isFinite(id) || map.has(folder)) continue
      const image = path.join(base, 'artwork', `${id}.png`)
      if (fs.existsSync(image)) map.set(folder, pathToFileURL(image).href)
    }
  } catch {
    // A catalogue that cannot be read costs the pictures, not the library.
  }
  artworkCache = map
  artworkAt = stat.mtimeMs
  return map
}

function coverFor(slug, romPath) {
  const entry = art()[`${slug}:${romPath}`]
  if (!entry || typeof entry !== 'object') return ''
  const cover = entry.cover || entry.art || entry.image || ''
  return typeof cover === 'string' ? cover : ''
}

/** The folder a ROM was read from: the root its platform has to be launched against. */
function rootFor(romPath) {
  const file = path.resolve(romPath).toLowerCase()
  return (
    paths.romRoots().find((root) => {
      const base = path.resolve(root).toLowerCase()
      return file === base || file.startsWith(`${base}${path.sep}`)
    }) || ''
  )
}

/**
 * What the Emulation section of Settings shows: the library's folders, its BIOS, the emulators found
 * on this machine and which one each platform opens in. This was the separate frontend's Manage
 * screen.
 */
function manage() {
  const found = detectedEmulators()
  const shared = paths.read()
  const library = scan()
  const biosRoot = currentSetup().biosRoot
  let biosExists = false
  try {
    biosExists = fs.statSync(biosRoot).isDirectory()
  } catch {
    biosExists = false
  }
  return {
    paths: { romsRoot: shared.romsRoot, pools: shared.pools, emulatorsRoot: shared.emulatorsRoot },
    biosRoot,
    biosExists,
    // The RetroAchievements name lives in Settings' API section, not as a second copy here.
    achievementsUsername: currentSetup().achievements.username || '',
    detected: found.map((emulator) => ({ id: emulator.id, name: emulator.name, exePath: emulator.exePath })),
    platforms: library.platforms.map((platform) => {
      const manual = currentRegistry().for(platform.slug)
      return {
        slug: platform.slug,
        name: platform.name,
        games: platform.games.length,
        emulator: platform.emulator,
        // Which emulator was picked by hand, so the row opens on it; empty follows Batocera's table.
        manual: manual === null ? '' : manual.emulatorPath,
      }
    }),
  }
}

/** Wires a platform to one emulator by hand, or back to Batocera's table with no emulator. */
function wire(slug, emulatorId) {
  const target = String(slug || '').toLowerCase()
  if (!target) return { ok: false, error: 'There is no platform to wire.' }
  const registry = currentRegistry()
  const id = String(emulatorId || '')
  if (!id) {
    delete registry.emulators[target]
    registry.save(registryFile())
    return { ok: true }
  }
  const emulator = detectedEmulators().find((entry) => entry.id === id)
  if (!emulator) return { ok: false, error: 'That emulator is not installed.' }
  registry.set(
    target,
    emulator.exePath,
    emulator.argumentTemplate || core.wiring.launchTemplate(emulator.exePath) || '"{rom}"',
  )
  registry.save(registryFile())
  return { ok: true }
}

/** The BIOS folder the emulators read, as picked in Settings. */
function setBios(folder) {
  const target = String(folder || '').trim()
  if (!target) return { ok: false, error: 'There is no folder to use.' }
  setup = { ...currentSetup(), biosRoot: target }
  fs.mkdirSync(path.dirname(setupFile()), { recursive: true })
  fs.writeFileSync(setupFile(), `${JSON.stringify(setup, null, 2)}\n`)
  return { ok: true, biosRoot: target }
}

/** The BIOS folder the emulators read. The Disc Loader copies a disc's missing BIOS files here. */
function biosFolder() {
  return currentSetup().biosRoot
}

/** The BIOS folder, picked by hand: the answer says whether it was cancelled. */
async function chooseBios(parent) {
  const { dialog } = require('electron')
  const picked = await dialog.showOpenDialog(parent, {
    title: 'Choose the BIOS folder',
    properties: ['openDirectory'],
  })
  if (picked.canceled || !picked.filePaths.length) return { ok: true, cancelled: true }
  return setBios(picked.filePaths[0])
}

/**
 * The whole library: one entry per platform folder that actually holds something playable. The games
 * folder and every drive pool are read as one library, so a collection split across drives is listed
 * once, with all of its games.
 */
function scan() {
  const found = detectedEmulators()
  const roots = paths.romRoots()
  const merged = new Map()
  let coreVersion = null
  let platformsKnown = 0

  for (const root of roots) {
    let base
    try {
      base = core.library.scan({ romsRoot: root, registry: launchers(found), found })
    } catch {
      // A missing or unreadable pool costs its own games, not the rest of the library.
      continue
    }
    if (coreVersion === null) {
      coreVersion = base.coreVersion
      platformsKnown = base.platformsKnown
    }
    for (const platform of base.platforms) {
      const entry = merged.get(platform.slug)
      if (entry === undefined) {
        merged.set(platform.slug, { ...platform, games: [...platform.games] })
        continue
      }
      entry.games = [...entry.games, ...platform.games]
      entry.count = entry.games.length
      if (entry.launcher === null && platform.launcher !== null) entry.launcher = platform.launcher
    }
  }

  const platforms = [...merged.values()]
    .filter((platform) => platform.games.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((platform) => ({
      slug: platform.slug,
      name: platform.name,
      art: platformArtwork().get(platform.slug.toLowerCase()) || '',
      emulator: platform.launcher === null ? null : platform.launcher.name,
      games: platform.games.map((game) => ({
        title: game.title,
        path: game.path,
        file: game.file,
        art: coverFor(platform.slug, game.path),
      })),
    }))

  return {
    platforms,
    totalGames: platforms.reduce((total, platform) => total + platform.games.length, 0),
    // A machine with no folders yet still draws the Emulation level: the note says where the games
    // folder is and that Settings → Advanced points the library at it.
    romsRoot: roots[0] || '',
    coreVersion: coreVersion ?? core.platforms.coreVersion(),
    platformsKnown: platformsKnown || core.platforms.all().length,
  }
}

/**
 * One ROM file's own facts, for the library's details column: its size and when it changed last.
 * A file that has gone since the library was read answers with nothing rather than an error.
 */
function details(filePath) {
  const file = String(filePath || '')
  if (!file) return null
  try {
    const stat = fs.statSync(file)
    if (!stat.isFile()) return null
    return {
      path: file,
      file: path.basename(file),
      folder: path.dirname(file),
      size: stat.size,
      changed: stat.mtimeMs,
    }
  } catch {
    return null
  }
}

/**
 * Starts one ROM with the emulator its platform resolves to; the core owns the check and spawn. A
 * platform whose core has never been fetched gets it here, before the emulator is started, so a
 * fresh machine plays on the first press instead of asking which emulator to use.
 */
async function launch(slug, romPath) {
  return startEmulator(slug, romPath, { underRoot: true })
}

/**
 * Starts one ROM that sits outside the library's folders, such as a ROM on a disc the Disc Loader
 * read. The platform still picks the emulator the same way, and the launch still hides the
 * launcher until the emulator is gone.
 */
async function launchFile(slug, romPath) {
  return startEmulator(slug, romPath, { underRoot: false })
}

async function startEmulator(slug, romPath, { underRoot }) {
  const found = detectedEmulators()
  const manual = currentRegistry().for(slug)
  const automatic = manual === null ? batoceraLaunch(slug, found) : null
  if (automatic !== null && automatic.pending) {
    const retroArch = found.find((emulator) => emulator.id === 'retroarch') || null
    const wanted = automatic.pendingList && automatic.pendingList.length > 0 ? automatic.pendingList : [automatic.pending]
    const failures = []
    for (const name of wanted) {
      try {
        await retroCores.ensureCore(retroArch, name)
        failures.length = 0
        break
      } catch (error) {
        failures.push((error && error.message) || String(error))
      }
    }
    if (failures.length > 0) throw new Error(failures[failures.length - 1])
  }
  // RetroArch's port 1 binds live in the kiosk file the launch hands it, so the bridge's pad plays
  // even when the emulator found that pad after its own autoconfig pass had already run. The index
  // it asks for is that pad's place among the pads RetroArch will list: one controller puts it
  // second, two put it third. NetStar Shell counts them here, just before the emulator starts.
  const retroArch = found.find((emulator) => emulator.id === 'retroarch') || null
  if (retroArch !== null) core.wiring.writeRetroArchKiosk(retroArch, gamepad.ownPadIndex())
  const registry = launchers(found)
  const result = underRoot
    ? core.library.launch({ romsRoot: rootFor(romPath), slug, romPath, registry, found })
    : core.library.launchFile({ slug, romPath: path.resolve(romPath), registry, found })
  // Out of the way until that emulator is closed (see below).
  beginSession(result && result.pid)
  return result
}

/**
 * Each platform's emulator as a launch resolves it, plus how many emulators were found. The Disc
 * Loader shows the name on its cards, so a card names the emulator a press on Start really uses.
 */
function launcherNames() {
  const found = detectedEmulators()
  const registry = launchers(found)
  const names = {}
  for (const platform of core.platforms.all()) {
    const launcher = core.library.launcherFor(platform.slug, { registry, found })
    names[platform.slug] = launcher === null ? '' : core.library.launcherName(launcher)
  }
  return { names, installed: found.length }
}

/** The installed emulators that can boot a real game disc from a drive, in a fixed order. */
function discEmulators() {
  const found = detectedEmulators()
  const list = []
  for (const entry of DISC_BOOTERS) {
    const emulator = found.find((candidate) => candidate.id === entry.id)
    if (emulator) {
      list.push({ id: entry.id, name: emulator.name || entry.name, console: entry.console, hint: entry.hint || '' })
    }
  }
  return list
}

/**
 * Starts a game disc in a drive with one of the disc-capable emulators, in that emulator's own
 * disc mode. The drive is a letter and a colon, such as H:. The emulator is started detached and
 * the launcher hides until it closes, the same as a game from the Emulation shelf.
 */
async function launchDisc(emulatorId, drive) {
  const id = String(emulatorId || '')
  const entry = DISC_BOOTERS.find((candidate) => candidate.id === id)
  if (!entry) throw new Error('That emulator cannot start a game disc.')
  const letter = String(drive || '').toUpperCase()
  if (!/^[A-Z]:$/.test(letter)) throw new Error('There is no drive to start the disc from.')
  const found = detectedEmulators()
  const emulator = found.find((candidate) => candidate.id === entry.id)
  if (!emulator || !emulator.exePath || !fs.existsSync(emulator.exePath)) {
    throw new Error(`${entry.name} is not installed.`)
  }
  const retroArch = found.find((candidate) => candidate.id === 'retroarch') || null
  if (retroArch !== null) core.wiring.writeRetroArchKiosk(retroArch, gamepad.ownPadIndex())
  const child = spawn(emulator.exePath, entry.args(letter), { detached: true, stdio: 'ignore' })
  child.unref()
  beginSession(child.pid)
  return { ok: true, emulator: emulator.name || entry.name, pid: child.pid ?? 0 }
}

// A launched game takes the screen: the launcher steps out of the way and the bar holds itself down
// until that process is gone, so nothing the launcher draws can sit over the game. The emulator is
// started detached, so its pid is all there is to watch — no exit event ever arrives for it.
let sessionPid = 0
let sessionTimer = null

/** Whether a process is still there, which is how a session ends. */
function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: the process is there but not ours to signal, which still counts as running.
    return Boolean(error && error.code === 'EPERM')
  }
}

function beginSession(pid) {
  const target = Number(pid)
  if (!Number.isInteger(target) || target <= 0) return null
  if (sessionTimer) clearInterval(sessionTimer)
  sessionPid = target
  hooks.start()
  sessionTimer = setInterval(() => {
    if (alive(sessionPid)) return
    endSession()
  }, 1000)
  return target
}

/** The emulator is gone: the launcher comes back, and the bar is free to slide again. */
function endSession() {
  if (sessionTimer) clearInterval(sessionTimer)
  sessionTimer = null
  if (!sessionPid) return false
  sessionPid = 0
  hooks.end()
  return true
}

module.exports = { scan, details, launch, launchFile, launcherNames, discEmulators, launchDisc, setSessionHooks, endSession, alive, manage, wire, setBios, chooseBios, biosFolder }
