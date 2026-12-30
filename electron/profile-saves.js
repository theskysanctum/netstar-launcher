'use strict'

// Per-profile game saves.
//
// RetroArch reads its save file and save state folders from the kiosk append config the launch
// already loads, so each profile keeps its own by adding two lines there. Standalone emulators
// write into fixed folders under Documents; those folders become directory links to the active
// profile's copy, so switching profile switches memory cards and save states with no copy step.
// The first time a save folder is seen, its files move into the active profile before the link is
// made, so nobody loses saves that were there before profiles existed.
//
// Saves written beside the ROM (melonDS and the like) stay shared: they belong to the game file,
// not to a save folder. Nothing here needs Electron; the tests pass temporary folders.

const fs = require('node:fs')
const path = require('node:path')

// The standalone emulators whose save folders sit under Documents, with the folder names they
// use there. An emulator that is not installed has no parent folder, so its paths are left alone.
const DOCUMENT_SAVES = [
  ['PCSX2', 'memcards'],
  ['PCSX2', 'sstates'],
  ['DuckStation', 'memcards'],
  ['DuckStation', 'savestates'],
  ['Dolphin Emulator', 'GC'],
  ['Dolphin Emulator', 'StateSaves'],
  ['PPSSPP', 'PSP', 'SAVEDATA'],
  ['PPSSPP', 'PSP', 'PPSSPP_STATE'],
]

const RETROARCH_MARKER = '# NetShell profile saves:'

function lstat(target) {
  try {
    return fs.lstatSync(target)
  } catch {
    return null
  }
}

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory()
  } catch {
    return false
  }
}

function samePath(left, right) {
  const a = path.resolve(left)
  const b = path.resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/** A directory link: a junction on Windows (no administrator rights needed), a symlink elsewhere. */
function linkDir(target, link) {
  fs.symlinkSync(path.resolve(target), link, process.platform === 'win32' ? 'junction' : 'dir')
}

function unlinkDir(link) {
  try {
    fs.unlinkSync(link)
  } catch {
    fs.rmdirSync(link)
  }
}

/** Move everything from one folder into another, merging folders that already exist there. */
function moveContents(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const dest = path.join(to, entry.name)
    const existing = lstat(dest)
    if (existing && existing.isDirectory() && entry.isDirectory()) {
      moveContents(source, dest)
      fs.rmdirSync(source)
      continue
    }
    if (existing) fs.rmSync(dest, { recursive: true, force: true })
    try {
      fs.renameSync(source, dest)
    } catch {
      fs.cpSync(source, dest, { recursive: true })
      fs.rmSync(source, { recursive: true, force: true })
    }
  }
}

/**
 * Point every known standalone save folder at this profile's copy. Safe to call on every start:
 * a folder already linked to this profile is left alone.
 */
function switchSaves({ base, profileId, documentsDir } = {}) {
  if (!base || !profileId || !documentsDir) return []
  const switched = []
  for (const parts of DOCUMENT_SAVES) {
    const target = path.join(documentsDir, ...parts)
    // Only touch an emulator that is set up on this PC: its folder under Documents exists.
    if (!isDir(path.dirname(target))) continue
    const profileTarget = path.join(base, 'profiles', profileId, 'saves', ...parts)
    fs.mkdirSync(profileTarget, { recursive: true })
    const current = lstat(target)
    if (current && current.isSymbolicLink()) {
      let linked = ''
      try {
        linked = fs.readlinkSync(target)
      } catch {
        linked = ''
      }
      if (linked && samePath(path.resolve(path.dirname(target), linked), profileTarget)) continue
      unlinkDir(target)
      linkDir(profileTarget, target)
      switched.push(target)
      continue
    }
    if (current && current.isDirectory()) {
      // Real save files from before profiles (or from an emulator that ran before the link): move
      // them into this profile, then replace the folder with a link to the profile's copy.
      moveContents(target, profileTarget)
      fs.rmdirSync(target)
      linkDir(profileTarget, target)
      switched.push(target)
      continue
    }
    if (!current) {
      linkDir(profileTarget, target)
      switched.push(target)
    }
  }
  return switched
}

/** Forward slashes, which RetroArch's config reads on every system. */
function cfgPath(folder) {
  return path.resolve(folder).replace(/\\/g, '/')
}

/**
 * Add this profile's save folders to the kiosk append config of a RetroArch install. The core
 * writes the kiosk file before each launch, so this runs just after and adds the two lines back.
 */
function attachRetroArch({ emulator, savesRoot } = {}) {
  if (!emulator || !emulator.installDir || !savesRoot) return false
  const kiosk = path.join(emulator.installDir, 'netshell-retroarch.cfg')
  let text = ''
  try {
    text = fs.readFileSync(kiosk, 'utf8')
  } catch {
    return false
  }
  const saveDir = path.join(savesRoot, 'retroarch')
  const stateDir = path.join(saveDir, 'states')
  fs.mkdirSync(saveDir, { recursive: true })
  fs.mkdirSync(stateDir, { recursive: true })
  const marker = text.indexOf(RETROARCH_MARKER)
  const head = (marker === -1 ? text : text.slice(0, marker)).replace(/\s+$/, '')
  const block = [
    RETROARCH_MARKER,
    '# this profile keeps its own save files and save states.',
    `savefile_directory = "${cfgPath(saveDir)}"`,
    `savestate_directory = "${cfgPath(stateDir)}"`,
    '',
  ].join('\n')
  const next = `${head}\n${block}`
  if (next === text) return true
  fs.writeFileSync(kiosk, next)
  return true
}

module.exports = { DOCUMENT_SAVES, RETROARCH_MARKER, switchSaves, attachRetroArch }
