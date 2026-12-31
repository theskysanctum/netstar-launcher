'use strict'

// Emulator detection plus the config wiring that makes a fresh emulator install usable: point its
// BIOS/firmware folder at NetStar Shell's shared BIOS root, point RetroArch's system_directory and cores
// folder at it, and push a RetroAchievements login into every emulator that supports one.
//
// Every step is idempotent and per-emulator: a missing or locked config for one emulator does not
// stop the others, and running the same pass twice changes no file the second time.
//
// The input side is wired the same way: a pad driver that cannot see a DualSense is what a fresh
// emulator ships with, and NetStar Shell stands its own virtual pad down for an emulator to read the
// controller itself, so RetroArch, RPCS3, Xenia and MAME are moved to a driver that reads one.
// Cemu is not: its controller lives in a per-slot profile that names the pad by its SDL GUID, which
// cannot be written without the pad in hand — its API is chosen in Cemu's own settings.
//
// What is deliberately NOT wired (the same judgement the predecessor code recorded, not guesses):
//   Dolphin, Xenia   need no BIOS/firmware at all
//   Cemu, Azahar, Vita3K, RPCS3, Supermodel, xbased, and the standalone emulators added for
//   older systems   no single settable directory, or the exact
//   config key/location could not be confirmed against an authoritative source. Wiring those
//   would fail silently, which is worse than leaving them alone.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const configFile = require('./config-file')
const platforms = require('./platforms')
const { DEFAULT_ARGUMENT_TEMPLATE } = require('./emulator-config')

/**
 * The launch configuration each recognized emulator gets: a flag that starts it full screen, or
 * straight into the game, instead of leaving the TV looking at a window or a menu.
 *
 * This is the table GridShell kept on each platform row, brought over unchanged, including the
 * ones deliberately left out: DuckStation already opens full screen from its own config, RetroArch
 * is forced full screen by library.buildCommand because its launch line is per-core and cannot be a
 * fixed template here, and Mini vMac has no command-line fullscreen flag at all - inventing one
 * that does not exist is worse than leaving it alone.
 *
 * Matched by substring because release builds vary ("PPSSPPWindows64.exe", "Cemu_1.2.3.exe");
 * first match wins. This is the one place a template lives: every row in EMULATORS takes its own
 * from here, and anything else installed still launches with just the ROM path.
 */
const KNOWN_LAUNCH_TEMPLATES = [
  { exeContains: 'dolphin', argumentTemplate: '-b -e "{rom}" -C Dolphin.Display.Fullscreen=True' },
  { exeContains: 'pcsx2', argumentTemplate: '-fullscreen "{rom}"' },
  { exeContains: 'rpcs3', argumentTemplate: '--no-gui --fullscreen "{rom}"' },
  { exeContains: 'shadps4', argumentTemplate: '--fullscreen true "{rom}"' },
  { exeContains: 'cemu', argumentTemplate: '-f -g "{rom}"' },
  { exeContains: 'vita3k', argumentTemplate: '--fullscreen "{rom}"' },
  { exeContains: 'xbased', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'mesen', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'snes9x', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'mgba', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'mupen64plus', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'project64', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'fusion', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'ares', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'mednafen', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'flycast', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'redream', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'stella', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'bigpemu', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'cxbx', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'dosbox', argumentTemplate: '\"{rom}\"' },
  { exeContains: 'xenia', argumentTemplate: '--fullscreen=true "{rom}"' },
  { exeContains: 'ruffle', argumentTemplate: '--fullscreen --scale=show-all --force-scale "{rom}"' },
  { exeContains: 'azahar', argumentTemplate: '-f "{rom}"' },
  { exeContains: 'melonds', argumentTemplate: '-f "{rom}"' },
  { exeContains: 'ppsspp', argumentTemplate: '--fullscreen "{rom}"' },
  { exeContains: 'mame', argumentTemplate: '-nowindow "{rom}"' },
  { exeContains: 'supermodel', argumentTemplate: '"{rom}" -fullscreen' },
  { exeContains: 'vpinballx', argumentTemplate: '-Play "{rom}"' },
]

/**
 * The template to launch this exe with, given the one already configured.
 *
 * A template that has been set to anything but the untouched default is the user's own and is
 * returned unchanged - same rule GridShell's platform rows used, so choosing an emulator never
 * silently rewrites a launch line someone wrote on purpose.
 */
function launchTemplate(exePath, current = null) {
  if (typeof current === 'string' && current.length > 0 && current !== DEFAULT_ARGUMENT_TEMPLATE) return current

  const name = path.basename(String(exePath || '')).toLowerCase()
  if (name.length > 0) {
    const known = KNOWN_LAUNCH_TEMPLATES.find((entry) => name.includes(entry.exeContains))
    if (known !== undefined) return known.argumentTemplate
  }

  return typeof current === 'string' && current.length > 0 ? current : null
}

const EMULATORS = [
  {
    id: 'retroarch',
    name: 'RetroArch',
    exeNames: ['retroarch.exe'],
    dirNames: ['RetroArch-Win64', 'RetroArch', 'retroarch'],
    bios: true,
    achievements: true,
  },
  {
    id: 'pcsx2',
    name: 'PCSX2',
    exeNames: ['pcsx2-qt.exe', 'pcsx2.exe'],
    dirNames: ['PCSX2'],
    bios: true,
    achievements: true,
  },
  {
    id: 'duckstation',
    name: 'DuckStation',
    exeNames: ['duckstation-qt-x64-ReleaseLTCG.exe', 'duckstation-qt-x64-Release.exe', 'duckstation.exe'],
    dirNames: ['DuckStation'],
    bios: true,
    achievements: false,
  },
  {
    id: 'melonds',
    name: 'melonDS',
    exeNames: ['melonDS.exe'],
    dirNames: ['melonDS'],
    bios: true,
    achievements: false,
  },
  {
    id: 'mame',
    name: 'MAME',
    exeNames: ['mame.exe'],
    dirNames: ['mame', 'MAME'],
    bios: true,
    achievements: false,
  },
  {
    id: 'dolphin',
    name: 'Dolphin',
    exeNames: ['Dolphin.exe'],
    dirNames: ['Dolphin-x64', 'Dolphin'],
    bios: false,
    achievements: true,
  },
  {
    id: 'rpcs3',
    name: 'RPCS3',
    exeNames: ['rpcs3.exe'],
    dirNames: ['RPCS3', 'rpcs3'],
    bios: false,
    achievements: false,
  },
  {
    id: 'shadps4',
    name: 'shadPS4',
    exeNames: ['shadPS4.exe', 'shadps4.exe'],
    dirNames: ['shadPS4', 'shadps4'],
    bios: false,
    achievements: false,
  },
  {
    id: 'cemu',
    name: 'Cemu',
    exeNames: ['Cemu.exe', 'cemu.exe'],
    dirNames: ['Cemu', 'cemu'],
    bios: false,
    achievements: false,
  },
  {
    id: 'vita3k',
    name: 'Vita3K',
    exeNames: ['Vita3K.exe', 'vita3k.exe'],
    dirNames: ['Vita3K', 'vita3k'],
    bios: false,
    achievements: false,
  },
  {
    id: 'xbased',
    name: 'xbased',
    exeNames: ['xbased.exe'],
    dirNames: ['xbased', 'Xbased'],
    bios: false,
    achievements: false,
  },
  {
    id: 'mesen',
    name: 'Mesen',
    exeNames: ['Mesen.exe', 'mesen.exe'],
    dirNames: ['Mesen', 'Mesen2', 'mesen'],
    bios: false,
    achievements: false,
  },
  {
    id: 'snes9x',
    name: 'Snes9x',
    exeNames: ['snes9x-x64.exe', 'snes9x.exe'],
    dirNames: ['Snes9x', 'snes9x'],
    bios: false,
    achievements: false,
  },
  {
    id: 'mgba',
    name: 'mGBA',
    exeNames: ['mGBA.exe', 'mgba.exe'],
    dirNames: ['mGBA', 'mgba'],
    bios: false,
    achievements: false,
  },
  {
    id: 'mupen64plus',
    name: 'Mupen64Plus',
    exeNames: ['mupen64plus-gui.exe', 'mupen64plus-ui-console.exe', 'mupen64plus.exe'],
    dirNames: ['Mupen64Plus', 'mupen64plus', 'M64P', 'm64p'],
    bios: false,
    achievements: false,
  },
  {
    id: 'project64',
    name: 'Project64',
    exeNames: ['Project64.exe', 'project64.exe'],
    dirNames: ['Project64', 'Project 64'],
    bios: false,
    achievements: false,
  },
  {
    id: 'cxbx',
    name: 'Cxbx-Reloaded',
    exeNames: ['Cxbx.exe', 'cxbx.exe'],
    dirNames: ['Cxbx-Reloaded', 'cxbx', 'Cxbx'],
    bios: false,
    achievements: false,
  },
  {
    id: 'fusion',
    name: 'Kega Fusion',
    exeNames: ['Fusion.exe', 'fusion.exe'],
    dirNames: ['Fusion', 'Kega Fusion'],
    bios: false,
    achievements: false,
  },
  {
    id: 'ares',
    name: 'Ares',
    exeNames: ['ares.exe'],
    dirNames: ['ares', 'Ares'],
    bios: false,
    achievements: false,
  },
  {
    id: 'mednafen',
    name: 'Mednafen',
    exeNames: ['mednafen.exe'],
    dirNames: ['mednafen', 'Mednafen'],
    bios: false,
    achievements: false,
  },
  {
    id: 'flycast',
    name: 'Flycast',
    exeNames: ['flycast.exe', 'Flycast.exe'],
    dirNames: ['Flycast', 'flycast'],
    bios: true,
    achievements: false,
  },
  {
    id: 'redream',
    name: 'redream',
    exeNames: ['redream.exe'],
    dirNames: ['redream', 'Redream'],
    bios: false,
    achievements: false,
  },
  {
    id: 'stella',
    name: 'Stella',
    exeNames: ['Stella.exe', 'stella.exe'],
    dirNames: ['Stella', 'stella'],
    bios: false,
    achievements: false,
  },
  {
    id: 'bigpemu',
    name: 'BigPEmu',
    exeNames: ['BigPEmu.exe', 'bigpemu.exe'],
    dirNames: ['BigPEmu', 'bigpemu'],
    bios: false,
    achievements: false,
  },
  {
    id: 'dosbox',
    name: 'DOSBox',
    exeNames: ['DOSBox.exe', 'dosbox.exe'],
    dirNames: ['DOSBox', 'dosbox'],
    bios: false,
    achievements: false,
  },
  {
    id: 'xenia',
    name: 'Xenia',
    exeNames: ['xenia.exe', 'xenia_canary.exe'],
    dirNames: ['xenia', 'Xenia', 'xenia-canary'],
    bios: false,
    achievements: false,
  },
  {
    id: 'ruffle',
    name: 'Ruffle',
    exeNames: ['ruffle.exe'],
    dirNames: ['ruffle', 'Ruffle'],
    bios: false,
    achievements: false,
  },
  {
    id: 'azahar',
    name: 'Azahar',
    exeNames: ['azahar.exe'],
    dirNames: ['azahar', 'Azahar'],
    bios: false,
    achievements: false,
  },
  {
    id: 'ppsspp',
    name: 'PPSSPP',
    exeNames: ['PPSSPPWindows64.exe', 'PPSSPPWindows.exe', 'ppsspp.exe'],
    dirNames: ['PPSSPP', 'ppsspp'],
    bios: false,
    achievements: false,
  },
  {
    id: 'supermodel',
    name: 'Supermodel',
    exeNames: ['Supermodel.exe', 'supermodel.exe'],
    dirNames: ['Supermodel', 'supermodel'],
    bios: false,
    achievements: false,
  },
  {
    id: 'vpinballx',
    name: 'Visual Pinball',
    // vpinball publishes two Windows builds, plain and GL, and both carry the architecture in the
    // executable name: VPinballX64.exe and VPinballX_GL64.exe.
    exeNames: ['VPinballX64.exe', 'VPinballX_GL64.exe', 'VPinballX.exe', 'VPinballX_GL.exe'],
    dirNames: ['Visual Pinball', 'VPinballX', 'vpinball'],
    bios: false,
    achievements: false,
  },
]

function defaultDocumentsDirectory() {
  return path.join(os.homedir(), 'Documents')
}

function defaultAppDataDirectory() {
  return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
}

/** Steam library roots, read from Steam's own libraryfolders.vdf when present. */
function steamRoots(env = process.env) {
  const candidates = [
    env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'], 'Steam'),
    env.ProgramFiles && path.join(env.ProgramFiles, 'Steam'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Steam'),
  ].filter(Boolean)

  const roots = []
  const seen = new Set()

  const add = (steamDir) => {
    const common = path.join(steamDir, 'steamapps', 'common')
    if (!seen.has(common.toLowerCase()) && fs.existsSync(common)) {
      seen.add(common.toLowerCase())
      roots.push(common)
    }
  }

  for (const steamDir of candidates) {
    if (!fs.existsSync(steamDir)) continue
    add(steamDir)

    const vdf = path.join(steamDir, 'steamapps', 'libraryfolders.vdf')
    let text = null
    try {
      text = fs.readFileSync(vdf, 'utf8')
    } catch {
      continue
    }

    for (const match of text.matchAll(/"path"\s+"([^"]+)"/g)) {
      add(match[1].replace(/\\\\/g, '\\'))
    }
  }

  return roots
}

function searchRoots({ env = process.env, extraRoots = [] } = {}) {
  const roots = [
    env.ProgramFiles,
    env['ProgramFiles(x86)'],
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'),
    env.LOCALAPPDATA,
    env.USERPROFILE,
    ...extraRoots,
    ...steamRoots(env),
  ].filter(Boolean)

  const unique = []
  const seen = new Set()
  for (const root of roots) {
    const key = path.resolve(root).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(root)
  }

  return unique
}

/**
 * Finds the emulators that are actually installed.
 *
 * overrides ({ id: exePath }) wins, then the usual install roots and Steam libraries are searched
 * for each emulator's known directory and executable names. Anything installed somewhere else is
 * meant to be picked by hand in the app, not guessed here.
 */
const subdirectoryCache = new Map()

/** One root's immediate subfolders, read once and shared: the scan asks every emulator for them. */
function subdirectories(root) {
  const key = path.resolve(root).toLowerCase()
  if (subdirectoryCache.has(key)) return subdirectoryCache.get(key)

  let names = []
  try {
    names = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    names = []
  }

  subdirectoryCache.set(key, names)
  return names
}

/**
 * Every folder an exe might sit in, under one root: the root itself (releases that extract flat -
 * xbased, PPSSPP, RPCS3, Ruffle, shadPS4), a known folder name, then any folder one level down.
 *
 * One level down is not a guess: Cemu unpacks into `Cemu_2.6`, Azahar into
 * `azahar-windows-msvc-2127.1`, Supermodel into `supermodel-0.4-...`, and the versions in those
 * names change with every release, so an exact folder list would go stale.
 */
function executablePlaces(root, definition) {
  const places = [root]
  const seen = new Set([path.resolve(root).toLowerCase()])
  const push = (dir) => {
    const key = path.resolve(dir).toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    places.push(dir)
  }

  for (const dirName of definition.dirNames) push(path.join(root, dirName))

  // A named folder usually holds the unpacked release one level further down: `Cemu/Cemu_2.6`,
  // `azahar/azahar-windows-msvc-2127.1`, `Supermodel/supermodel-0.4-...`. Only the folders each
  // emulator already knows are read further, not every folder in Program Files: 17 emulators times
  // every application installed there is a scan this does not need to pay for.
  for (const dirName of definition.dirNames) {
    const dir = path.join(root, dirName)
    for (const name of subdirectories(dir)) push(path.join(dir, name))
  }

  return places
}

function detectEmulators({ overrides = {}, extraRoots = [], env = process.env } = {}) {
  const roots = searchRoots({ env, extraRoots })

  return EMULATORS.map((definition) => {
    const overridden = overrides[definition.id]
    if (typeof overridden === 'string' && overridden.length > 0 && fs.existsSync(overridden)) {
      return describe(definition, overridden)
    }

    for (const root of roots) {
      for (const place of executablePlaces(root, definition)) {
        for (const exeName of definition.exeNames) {
          const candidate = path.join(place, exeName)
          if (fs.existsSync(candidate)) return describe(definition, candidate)
        }
      }
    }

    return null
  }).filter(Boolean)
}

function describe(definition, exePath) {
  return {
    id: definition.id,
    name: definition.name,
    exePath,
    installDir: path.dirname(exePath),
    bios: definition.bios,
    achievements: definition.achievements,
    // What to launch it with: the emulator's own entry, or the known table by exe name.
    argumentTemplate: definition.argumentTemplate || launchTemplate(exePath),
  }
}

function capabilityFor(id) {
  const definition = EMULATORS.find((emulator) => emulator.id === id)
  return definition ? { bios: definition.bios, achievements: definition.achievements } : null
}

function ensureDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true })
  return directory
}

function biosSubfolder(biosRoot, name) {
  return ensureDirectory(path.join(biosRoot, name))
}

/**
 * PCSX2 keeps PCSX2.ini under Documents unless a portable.ini sits next to the exe, in which case
 * it is inis/ beside the exe. Which one it is gets detected, never assumed - winget's default
 * install is the non-portable layout.
 */
function pcsx2InisDirectory(emulator, documentsDir) {
  const portable = fs.existsSync(path.join(emulator.installDir, 'portable.ini'))
  return portable
    ? path.join(emulator.installDir, 'inis')
    : path.join(documentsDir, 'PCSX2', 'inis')
}

/** Same portable-vs-Documents split for DuckStation, keyed on an empty portable.txt. */
// RPCS3 has one handler per pad family, and each names its devices "… Pad #N". The profile is built
// from whichever pad is connected, so an Xbox pad is never handed a DualSense handler.
// Order matters: \"Xbox Wireless Controller\" carries the same two words as a DualShock's own SDL name,
// and a DualSense is caught before either of them.
const RPCS3_PADS = [
  { match: /dualsense/, handler: 'DualSense', device: 'DualSense Pad #1' },
  { match: /xbox|xinput/, handler: 'XInput', device: 'XInput Pad #1' },
  { match: /dualshock|ds4|playstation|wireless controller/, handler: 'DualShock 4', device: 'DS4 Pad #1' },
]

/**
 * The player-1 profile for the pad that is connected, exactly as RPCS3's own UI writes it, or null
 * when there is no pad to name or RPCS3 has no handler for that kind. Every other key in the profile
 * is filled in by RPCS3 when it loads the file.
 */
function rpcs3PadProfile(padName) {
  const name = String(padName || '').toLowerCase()
  if (!name) return null
  const found = RPCS3_PADS.find((entry) => entry.match.test(name))
  if (!found) return null
  return {
    handler: found.handler,
    text: ['Player 1 Input:', `  Handler: ${found.handler}`, `  Device: "${found.device}"`, ''].join('\r\n'),
  }
}

/** A portable RPCS3 keeps its config beside the exe; an installed one keeps it under %APPDATA%. */
function rpcs3ConfigDirectory(emulator, appDataDir) {
  const beside = path.join(emulator.installDir, 'config')
  if (fs.existsSync(path.join(emulator.installDir, 'portable.ini')) || fs.existsSync(beside)) return beside
  return path.join(appDataDir || defaultAppDataDirectory(), 'rpcs3', 'config')
}

/** Canary is portable on Windows; the master build keeps its config in Documents unless told otherwise. */
function xeniaConfigFile(emulator, documentsDir) {
  const exe = path.win32.basename(String(emulator.exePath || '')).toLowerCase()
  const canary = path.join(emulator.installDir, 'xenia-canary.config.toml')
  if (exe.includes('canary') || fs.existsSync(canary)) return canary
  const local = path.join(emulator.installDir, 'xenia.config.toml')
  if (fs.existsSync(path.join(emulator.installDir, 'portable.txt')) || fs.existsSync(local)) return local
  return path.join(documentsDir || defaultDocumentsDirectory(), 'Xenia', 'xenia.config.toml')
}

// Cemu names a controller by its SDL GUID and keeps the button mapping in the profile, so the profile
// below is Cemu's own default mapping for an SDL pad (VPADController::set_default_mapping), written
// with the emulated button ids on the left and the SDL button ids on the right. Sticks and triggers
// are axes, hence the 38+ ids in the second column.
const CEMU_SDL_MAPPINGS = [
  [1, 1], [2, 0], [3, 3], [4, 2], // A B X Y
  [5, 9], [6, 10], [7, 42], [8, 43], // L R ZL ZR
  [9, 6], [10, 4], // + and -
  [11, 11], [12, 12], [13, 13], [14, 14], // d-pad
  [15, 7], [16, 8], // stick clicks
  [17, 45], [18, 39], [19, 44], [20, 38], // left stick
  [21, 47], [22, 41], [23, 46], [24, 40], // right stick
]

/** A Cemu player-1 profile for the pad whose SDL GUID this is, exactly as Cemu writes one. */
function cemuControllerProfile(guid, padName) {
  const name = String(padName || 'Controller 1').replace(/[<>&]/g, '')
  const entries = CEMU_SDL_MAPPINGS.map(
    ([mapping, button]) =>
      `\t\t\t<entry>\n\t\t\t\t<mapping>${mapping}</mapping>\n\t\t\t\t<button>${button}</button>\n\t\t\t</entry>`,
  ).join('\n')

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<emulated_controller>',
    '\t<type>Wii U Gamepad</type>',
    '\t<controller>',
    '\t\t<api>SDLController</api>',
    `\t\t<uuid>0_${guid}</uuid>`,
    `\t\t<display_name>${name}</display_name>`,
    '\t\t<rumble>0</rumble>',
    '\t\t<axis>\n\t\t\t<deadzone>0.25</deadzone>\n\t\t\t<range>1</range>\n\t\t</axis>',
    '\t\t<rotation>\n\t\t\t<deadzone>0.25</deadzone>\n\t\t\t<range>1</range>\n\t\t</rotation>',
    '\t\t<trigger>\n\t\t\t<deadzone>0.25</deadzone>\n\t\t\t<range>1</range>\n\t\t</trigger>',
    '\t\t<mappings>',
    entries,
    '\t\t</mappings>',
    '\t</controller>',
    '</emulated_controller>',
    '',
  ].join('\n')
}

/**
 * Where Cemu keeps its profiles: a folder literally named "portable" beside the exe for 2.1 and later,
 * settings.xml beside it for older portable copies, and %APPDATA%\Cemu for an installed one.
 */
function cemuConfigDirectory(emulator, appDataDir) {
  const install = emulator.installDir
  if (fs.existsSync(path.join(install, 'portable'))) return path.join(install, 'portable')
  if (fs.existsSync(path.join(install, 'settings.xml'))) return install
  return path.join(appDataDir || defaultAppDataDirectory(), 'Cemu')
}

function duckStationSettingsDirectory(emulator, documentsDir) {
  const portable = fs.existsSync(path.join(emulator.installDir, 'portable.txt'))
  return portable ? emulator.installDir : path.join(documentsDir, 'DuckStation')
}

function dolphinConfigDirectory(emulator, documentsDir, appDataDir) {
  if (fs.existsSync(path.join(emulator.installDir, 'portable.txt'))) {
    return path.join(emulator.installDir, 'User', 'Config')
  }

  const documents = path.join(documentsDir, 'Dolphin Emulator', 'Config')
  if (fs.existsSync(documents)) return documents

  const appData = path.join(appDataDir, 'Dolphin Emulator', 'Config')
  if (fs.existsSync(appData)) return appData

  return documents
}

/**
 * BIOS/firmware wiring for one emulator. Returns the list of files it looked at, each with
 * whether it actually changed, so an app can show "12 files, 2 updated".
 */
function wireBios(emulator, options = {}) {
  const biosRoot = options.biosRoot
  const romsRoot = options.romsRoot
  const documentsDir = options.documentsDir || defaultDocumentsDirectory()

  if (!biosRoot) throw new Error('A BIOS root is required to wire BIOS folders.')

  switch (emulator.id) {
    case 'retroarch': {
      // RetroArch's BIOS lookup is recursive, so system_directory points at the shared root, and
      // a RetroArch subfolder is just a conventionally named place for its own files.
      ensureDirectory(biosRoot)
      biosSubfolder(biosRoot, 'RetroArch')
      ensureDirectory(path.join(emulator.installDir, 'cores'))
      return [
        configFile.setFlatValue(path.join(emulator.installDir, 'retroarch.cfg'), 'system_directory', biosRoot),
        ...writeRetroArchKiosk(emulator),
      ]
    }

    case 'pcsx2': {
      const biosDir = biosSubfolder(biosRoot, 'PCSX2')
      const inisDir = ensureDirectory(pcsx2InisDirectory(emulator, documentsDir))
      return [configFile.setIniValue(path.join(inisDir, 'PCSX2.ini'), 'Folders', 'Bios', biosDir)]
    }

    case 'duckstation': {
      const biosDir = biosSubfolder(biosRoot, 'DuckStation')
      const settingsDir = ensureDirectory(duckStationSettingsDirectory(emulator, documentsDir))
      return [
        configFile.setIniValue(path.join(settingsDir, 'settings.ini'), 'BIOS', 'SearchDirectory', biosDir),
      ]
    }

    case 'melonds': {
      const biosDir = biosSubfolder(biosRoot, 'melonDS')
      const tomlPath = path.join(emulator.installDir, 'melonDS.toml')
      return [
        configFile.setTomlString(tomlPath, 'DS.BIOS9Path', path.join(biosDir, 'bios9.bin')),
        configFile.setTomlString(tomlPath, 'DS.BIOS7Path', path.join(biosDir, 'bios7.bin')),
        configFile.setTomlString(tomlPath, 'DS.FirmwarePath', path.join(biosDir, 'firmware.bin')),
      ]
    }

    case 'mame': {
      if (!romsRoot) throw new Error('A ROM root is required to wire MAME.')
      const biosDir = biosSubfolder(biosRoot, 'MAME')
      const romsDir = ensureDirectory(path.join(romsRoot, 'mame'))
      const iniPath = path.join(emulator.installDir, 'mame.ini')

      // MAME has no separate BIOS directory: arcade BIOS sets are searched in the same rompath
      // list, so both folders are appended to whatever the user already configured.
      const existing = configFile.getRawLineValue(iniPath, 'rompath') ?? ''
      const paths = existing
        .split(';')
        .map((entry) => entry.trim())
        .filter(Boolean)

      for (const required of [romsDir, biosDir]) {
        if (!paths.some((entry) => entry.toLowerCase() === required.toLowerCase())) paths.push(required)
      }

      return [configFile.setRawLineValue(iniPath, 'rompath', paths.join(';'))]
    }

    case 'dolphin':
      // Dolphin needs no BIOS/firmware for normal operation.
      return []

    default:
      return []
  }
}

/** The pad NetStar Shell has open, as its feed publishes it, so a wiring pass started anywhere knows it. */
function connectedPad(appDataDir) {
  try {
    const file = path.join(appDataDir || defaultAppDataDirectory(), 'netstar-shell', 'pad-feed.json')
    const pad = JSON.parse(fs.readFileSync(file, 'utf8')).pad
    return {
      name: String((pad && pad.name) || ''),
      guid: String((pad && pad.guid) || '').toLowerCase(),
    }
  } catch {
    return { name: '', guid: '' }
  }
}

// RetroArch's own retroarch.cfg stays the user's, so NetStar Shell's living-room settings are a second
// file the launch points at with --appendconfig. Nothing on screen but the game — no OSD, no
// notifications, no way into the menu from a stray shoulder press — and the Guide button back to
// NetStar Shell's card to quit, since a pad in a living room has no Escape key. RetroArch writes its
// config on exit, so this file has to be the one it is told about, never the one it saves to.
//
// The port 1 block below has been broken and repaired four times, always by a tidying change: a
// fixed index, the binds dropped, autodetection left on. It is load bearing, not a leftover. Do not
// re-order it, keep the XInput driver selected (the bridge's pad is the only pad that driver sees),
// write the bridge pad's XInput slot as the index (electron/gamepad.js reads it at launch), and do
// not let autodetection back on. test/retroarch-kiosk.test.js fails if any of that happens, and
// says which line broke.
const RETROARCH_KIOSK_FILE = 'netstar-retroarch.cfg'
// The kiosk text, with port 1 asking for the pad at `padIndex`. The caller works the index out from
// the pads NetStar Shell can see at that moment; it is never an XInput slot number, which is a different
// count from the one RetroArch uses.
function retroArchKiosk(padIndex) {
  const index = Number.isInteger(padIndex) && padIndex >= 0 ? padIndex : 0
  return [
  '# Written by NetStar Shell and loaded with --appendconfig, so RetroArch\'s own retroarch.cfg is left',
  '# alone. NetStar Shell rewrites this file whenever it changes, so edits here are temporary.',
  '',
  '# An appended config is merged into the emulator\'s own on exit, which would make these settings',
  '# permanent and quietly rewrite the retroarch.cfg this file exists to leave alone.',
  'config_save_on_exit = "false"',
  '',
  '# Nothing on screen but the game.',
  'video_font_enable = "false"',
  'statistics_show = "false"',
  'fps_show = "false"',
  '',
  '# No notification banners.',
  'notification_show_autoconfig = "false"',
  'notification_show_autoconfig_fails = "false"',
  'notification_show_cheats_applied = "false"',
  'notification_show_config_override_load = "false"',
  'notification_show_disk_control = "false"',
  'notification_show_fast_forward = "false"',
  'notification_show_netplay_extra = "false"',
  'notification_show_patch_applied = "false"',
  'notification_show_refresh_rate = "false"',
  'notification_show_remap_load = "false"',
  'notification_show_save_state = "false"',
  'notification_show_screenshot = "false"',
  'notification_show_screenshot_duration = "0"',
  'notification_show_screenshot_flash = "0"',
  'notification_show_set_initial_disk = "false"',
  'notification_show_when_menu_is_alive = "false"',
  '',
  '# The menu stays shut: no key, no button, no pad combo opens it.',
  'input_menu_toggle = "nul"',
  'input_menu_toggle_axis = "nul"',
  'input_menu_toggle_btn = "nul"',
  'input_menu_toggle_mbtn = "nul"',
  'input_menu_toggle_gamepad_combo = "0"',
  'desktop_menu_enable = "false"',
  'input_overlay_enable = "false"',
  '',
  '# RetroArch on Windows defaults to its dinput driver, which does not see the bridge\'s pad and',
  '# misses a Bluetooth DualSense; the xinput driver reads only XInput pads, which is the bridge\'s',
  '# pad alone, and numbers them by XInput slot. The launch hands over that slot, so port 1 gets the',
  '# bridge\'s pad whatever controllers are connected, and autodetection stays off so nothing takes',
  '# port 1 back. The numbers are RetroArch\'s own Xbox 360 profile in autoconfig/xinput; they',
  '# match the bridge\'s pad, which sends Xbox 360 values.',
  'input_joypad_driver = "xinput"',
  'input_autodetect_enable = "false"',
  `input_player1_joypad_index = "${index}"`,
  'input_player1_a_btn = "1"',
  'input_player1_b_btn = "0"',
  'input_player1_x_btn = "3"',
  'input_player1_y_btn = "2"',
  'input_player1_l_btn = "4"',
  'input_player1_r_btn = "5"',
  'input_player1_l2_axis = "+4"',
  'input_player1_r2_axis = "+5"',
  'input_player1_l3_btn = "8"',
  'input_player1_r3_btn = "9"',
  'input_player1_start_btn = "6"',
  'input_player1_select_btn = "7"',
  'input_player1_up_btn = "h0up"',
  'input_player1_down_btn = "h0down"',
  'input_player1_left_btn = "h0left"',
  'input_player1_right_btn = "h0right"',
  'input_player1_l_x_plus_axis = "+0"',
  'input_player1_l_x_minus_axis = "-0"',
  'input_player1_l_y_plus_axis = "-1"',
  'input_player1_l_y_minus_axis = "+1"',
  'input_player1_r_x_plus_axis = "+2"',
  'input_player1_r_x_minus_axis = "-2"',
  'input_player1_r_y_plus_axis = "-3"',
  'input_player1_r_y_minus_axis = "+3"',
  '',
  '# Saving and loading are the launcher panel\'s rows: it hides, then sends one of these two keys to the',
  '# game itself. No pad button is bound to either, so a resting thumb cannot overwrite a save, and a',
  '# keyboard keeps F2 and F4 for anyone at a desk.',
  'input_save_state = "f2"',
  'input_save_state_axis = "nul"',
  'input_save_state_btn = "nul"',
  'input_save_state_mbtn = "nul"',
  'input_load_state = "f4"',
  'input_load_state_axis = "nul"',
  'input_load_state_btn = "nul"',
  'input_load_state_mbtn = "nul"',
  '',
  '# Hotkeys a couch press could reach by accident: state slots, speed, shaders, cheats, the pointer',
  '# over the game. All unbound, keys and pad buttons alike.',
  ...[
    'input_state_slot_increase',
    'input_state_slot_decrease',
    'input_hold_fast_forward',
    'input_toggle_fast_forward',
    'input_rewind',
    'input_shader_next',
    'input_shader_prev',
    'input_cheat_toggle',
    'input_cheat_index_plus',
    'input_cheat_index_minus',
    'input_screenshot',
    'input_audio_mute',
    'input_volume_up',
    'input_volume_down',
    'input_ai_service',
    'input_game_focus_toggle',
  ].flatMap((key) => [`${key} = "nul"`, `${key}_btn = "nul"`]),
  '',
  '# Leaving is the launcher\'s: Guide opens NetStar Shell\'s card, and its first row closes this',
  '# emulator the way Alt+F4 would. RetroArch must not quit on a pad button as well, or the card',
  '# would open over a game that is already going away. Escape keeps working for a keyboard.',
  'quit_press_twice = "false"',
  'input_enable_hotkey = "nul"',
  'input_enable_hotkey_btn = "nul"',
  'input_exit_emulator = "escape"',
  'input_exit_emulator_axis = "nul"',
  'input_exit_emulator_btn = "nul"',
  'input_exit_emulator_mbtn = "nul"',
  '',
  ].join('\n')
}

/**
 * The kiosk file beside a RetroArch exe, written every pass so an old copy cannot outlive the
 * settings it was written for - including the port 1 index, which a launch works out from the pads
 * NetStar Shell can see and rewrites before it starts the emulator. One controller is the case left out
 * of the argument; a caller that has counted them passes the count.
 */
function writeRetroArchKiosk(emulator, padIndex) {
  if (!emulator || emulator.id !== 'retroarch' || !emulator.installDir) return []
  const text = retroArchKiosk(padIndex)
  return writeOnce(
    path.join(emulator.installDir, RETROARCH_KIOSK_FILE),
    text,
    (existing) => existing === text,
  )
}

/**
 * A flat "key = value" setting is moved only while it holds one of the values being corrected:
 * one an emulator ships with, never a choice someone made for themselves.
 */
function replaceFlatSetting(file, key, wanted, corrected) {
  const current = String(configFile.getFlatValue(file, key) || '').toLowerCase()
  return corrected.includes(current) ? [configFile.setFlatValue(file, key, wanted)] : []
}

/**
 * Writes a file NetStar Shell owns once: keeps(text) says whether what is already there is someone's own
 * configuration, and no text at all means there is nothing to write.
 */
function writeOnce(file, text, keeps) {
  if (!text) return []
  const existing = configFile.readText(file)
  if (existing !== null && keeps(existing)) return []
  ensureDirectory(path.dirname(file))
  fs.writeFileSync(file, text)
  return [{ changed: true, file }]
}

/**
 * The controller side of wiring. An emulator in front reads the pad itself, and NetStar Shell stands its
 * own virtual pad down for it there, so a driver that cannot see the connected controller leaves it
 * with nothing at all. Each emulator has one small fix, and each of those leaves alone anything
 * somebody already chose.
 */
function wireInput(emulator, options = {}) {
  // What a caller hands over wins, and the feed fills in whatever it did not: a pass that names the pad
  // without its GUID still gets the GUID, rather than leaving Cemu without a controller.
  const feed = connectedPad(options.appDataDir)
  const pad = {
    name: String(options.padName || feed.name),
    guid: String(options.padGuid || feed.guid).toLowerCase(),
  }
  const documentsDir = options.documentsDir || defaultDocumentsDirectory()

  switch (emulator.id) {
    // RetroArch is wired to XInput, which here means NetStar Shell's virtual Xbox pad: one pad for every
    // controller the launcher knows, Xbox labels in every game, and the real controller left to
    // NetStar Shell — SDL would open the DualSense itself and paint its own player colour over the lights
    // chosen for it. Keeping that pad plugged in is main.js's half of the same decision.
    case 'retroarch':
      return replaceFlatSetting(
        path.join(emulator.installDir, 'retroarch.cfg'),
        'input_joypad_driver',
        'xinput',
        ['', 'dinput', 'sdl2'],
      )

    // A fresh mame.ini has gamepads switched off, and its Windows provider already reads a DualSense.
    case 'mame': {
      const iniPath = path.join(emulator.installDir, 'mame.ini')
      if (String(configFile.getRawLineValue(iniPath, 'joystick') || '').trim() === '1') return []
      return [configFile.setRawLineValue(iniPath, 'joystick', '1')]
    }

    // "any" already builds SDL in Xenia; an explicit XInput is the value that cannot see the pad.
    case 'xenia':
      return replaceFlatSetting(xeniaConfigFile(emulator, documentsDir), 'hid', 'sdl', ['xinput'])

    // A fresh RPCS3 leaves player 1 on Null, which is no pad at all.
    case 'rpcs3': {
      const profile = rpcs3PadProfile(pad.name)
      const file = path.join(
        rpcs3ConfigDirectory(emulator, options.appDataDir),
        'input_configs',
        'global',
        'Default.yml',
      )
      return writeOnce(file, profile && profile.text, (text) => /^\s*Handler\s*:/m.test(text))
    }

    // Cemu names the controller by its SDL GUID, so only a pad that is here can be named in it.
    case 'cemu': {
      const file = path.join(
        cemuConfigDirectory(emulator, options.appDataDir),
        'controllerProfiles',
        'controller0.xml',
      )
      const text = /^[0-9a-f]{32}$/.test(pad.guid) ? cemuControllerProfile(pad.guid, pad.name) : ''
      return writeOnce(file, text, (existing) => {
        const api = ((existing.match(/<api>\s*([^<]*?)\s*<\/api>/i) || [])[1] || '').trim()
        return !/^xinput$/i.test(api)
      })
    }

    default:
      return []
  }
}

/**
 * RetroAchievements credentials for every emulator that reads them from a config file.
 *
 * RetroArch's cheevos_username/cheevos_token are flagged sensitive by current builds and may be
 * stripped when RetroArch next saves its own config, so that one is best-effort and documented
 * rather than promised; Dolphin and PCSX2 keep them.
 */
function applyAchievements({ username, token, emulators = [], documentsDir = defaultDocumentsDirectory(), appDataDir = defaultAppDataDirectory() } = {}) {
  if (typeof username !== 'string' || username.length === 0) throw new Error('A RetroAchievements username is required.')
  if (typeof token !== 'string' || token.length === 0) throw new Error('A RetroAchievements token is required.')

  const results = []

  for (const emulator of emulators) {
    try {
      if (emulator.id === 'retroarch') {
        const cfg = path.join(emulator.installDir, 'retroarch.cfg')
        results.push({
          emulatorId: emulator.id,
          changes: [
            configFile.setFlatValue(cfg, 'cheevos_enable', 'true'),
            configFile.setFlatValue(cfg, 'cheevos_username', username),
            configFile.setFlatValue(cfg, 'cheevos_token', token),
          ],
        })
      } else if (emulator.id === 'dolphin') {
        const configDir = ensureDirectory(dolphinConfigDirectory(emulator, documentsDir, appDataDir))
        const ini = path.join(configDir, 'RetroAchievements.ini')
        results.push({
          emulatorId: emulator.id,
          changes: [
            configFile.setIniValue(ini, 'Achievements', 'Enabled', 'True'),
            configFile.setIniValue(ini, 'Achievements', 'Username', username),
            configFile.setIniValue(ini, 'Achievements', 'ApiToken', token),
          ],
        })
      } else if (emulator.id === 'pcsx2') {
        // PCSX2 splits these on purpose: the token belongs in secrets.ini, not PCSX2.ini.
        const inisDir = ensureDirectory(pcsx2InisDirectory(emulator, documentsDir))
        results.push({
          emulatorId: emulator.id,
          changes: [
            configFile.setIniValue(path.join(inisDir, 'PCSX2.ini'), 'Achievements', 'Username', username),
            configFile.setIniValue(path.join(inisDir, 'secrets.ini'), 'Achievements', 'Token', token),
          ],
        })
      }
    } catch (error) {
      results.push({ emulatorId: emulator.id, error: error.message, changes: [] })
    }
  }

  return results
}

/** One pass over every emulator: BIOS folders, then (when asked) RetroAchievements. */
function wireAll({ biosRoot, romsRoot, emulators = [], achievements = null, documentsDir, appDataDir, padName, padGuid } = {}) {
  const results = emulators.map((emulator) => {
    try {
      const options = { biosRoot, romsRoot, documentsDir, appDataDir, padName, padGuid }
      return {
        emulatorId: emulator.id,
        changes: [...wireBios(emulator, options), ...wireInput(emulator, options)],
      }
    } catch (error) {
      return { emulatorId: emulator.id, error: error.message, changes: [] }
    }
  })

  if (achievements && achievements.username && achievements.token) {
    results.push(
      ...applyAchievements({
        username: achievements.username,
        token: achievements.token,
        emulators: emulators.filter((emulator) => emulator.achievements !== false),
        documentsDir,
        appDataDir,
      }),
    )
  }

  return results
}

/** Every platform slug, with the folder it belongs in under a ROM root. */
function romFolders(romsRoot) {
  return platforms.all().map((platform) => ({
    slug: platform.slug,
    name: platform.name,
    folder: platforms.romFolder(romsRoot, platform.slug),
  }))
}

module.exports = {
  EMULATORS,
  KNOWN_LAUNCH_TEMPLATES,
  launchTemplate,
  detectEmulators,
  capabilityFor,
  wireBios,
  wireInput,
  RETROARCH_KIOSK_FILE,
  writeRetroArchKiosk,
  connectedPad,
  applyAchievements,
  wireAll,
  romFolders,
  steamRoots,
  defaultDocumentsDirectory,
  defaultAppDataDirectory,
}
