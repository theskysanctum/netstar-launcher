'use strict'

// Per-profile saves: standalone save folders become links to the active profile, old saves move
// into the first profile, and RetroArch's kiosk file gets the profile's save folders.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const saves = require('../electron/profile-saves')

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'netshell-saves-'))
  return {
    root,
    base: path.join(root, 'base'),
    docs: path.join(root, 'Documents'),
  }
}

function put(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

function lstat(target) {
  try {
    return fs.lstatSync(target)
  } catch {
    return null
  }
}

test('a real save folder moves into the active profile and becomes a link', () => {
  const { base, docs } = tempRoot()
  const card = path.join(docs, 'PCSX2', 'memcards', 'card.ps2')
  put(card, 'old save')

  const switched = saves.switchSaves({ base, profileId: 'default', documentsDir: docs })

  assert.ok(switched.length >= 1)
  const target = path.join(docs, 'PCSX2', 'memcards')
  assert.ok(lstat(target).isSymbolicLink())
  assert.ok(!lstat(path.join(docs, 'PCSX2', 'memcards.bak')))
  assert.equal(fs.readFileSync(path.join(base, 'profiles', 'default', 'saves', 'PCSX2', 'memcards', 'card.ps2'), 'utf8'), 'old save')
  assert.equal(fs.readFileSync(card, 'utf8'), 'old save')
})

test('switching profile repoints the link and keeps each profile saves apart', () => {
  const { base, docs } = tempRoot()
  put(path.join(docs, 'DuckStation', 'memcards', 'card1.mcd'), 'player one')
  saves.switchSaves({ base, profileId: 'default', documentsDir: docs })
  const target = path.join(docs, 'DuckStation', 'memcards')

  saves.switchSaves({ base, profileId: 'sam', documentsDir: docs })
  assert.ok(lstat(target).isSymbolicLink())
  assert.deepEqual(fs.readdirSync(target), [])
  put(path.join(docs, 'DuckStation', 'memcards', 'card2.mcd'), 'sam save')
  assert.equal(fs.readFileSync(path.join(base, 'profiles', 'sam', 'saves', 'DuckStation', 'memcards', 'card2.mcd'), 'utf8'), 'sam save')

  // Starting the same profile again leaves the link alone.
  const again = saves.switchSaves({ base, profileId: 'sam', documentsDir: docs })
  assert.equal(again.length, 0)

  saves.switchSaves({ base, profileId: 'default', documentsDir: docs })
  assert.equal(fs.readFileSync(path.join(target, 'card1.mcd'), 'utf8'), 'player one')
  assert.ok(!fs.existsSync(path.join(target, 'card2.mcd')))
})

test('an emulator that is not set up on this PC is left alone', () => {
  const { base, docs } = tempRoot()
  fs.mkdirSync(docs, { recursive: true })
  const switched = saves.switchSaves({ base, profileId: 'default', documentsDir: docs })
  assert.deepEqual(switched, [])
  assert.deepEqual(fs.readdirSync(docs), [])
})

test('a missing folder is created as an empty link under an emulator that exists', () => {
  const { base, docs } = tempRoot()
  fs.mkdirSync(path.join(docs, 'PCSX2'), { recursive: true })
  saves.switchSaves({ base, profileId: 'default', documentsDir: docs })
  const target = path.join(docs, 'PCSX2', 'sstates')
  assert.ok(lstat(target).isSymbolicLink())
  assert.ok(fs.statSync(target).isDirectory())
  assert.deepEqual(fs.readdirSync(target), [])
})

test('RetroArch kiosk file gets the profile save and state folders once', () => {
  const { base, root } = tempRoot()
  const installDir = path.join(root, 'RetroArch-Win64')
  const kiosk = path.join(installDir, 'netshell-retroarch.cfg')
  put(kiosk, '# kiosk\nvideo_fullscreen = "true"\n')
  const savesRoot = path.join(base, 'profiles', 'default', 'saves')

  assert.equal(saves.attachRetroArch({ emulator: { installDir }, savesRoot }), true)
  const first = fs.readFileSync(kiosk, 'utf8')
  assert.match(first, /video_fullscreen = "true"/)
  assert.match(first, /savefile_directory = ".*profiles\/default\/saves\/retroarch"/)
  assert.match(first, /savestate_directory = ".*profiles\/default\/saves\/retroarch\/states"/)
  assert.ok(fs.statSync(path.join(savesRoot, 'retroarch')).isDirectory())
  assert.ok(fs.statSync(path.join(savesRoot, 'retroarch', 'states')).isDirectory())

  // A second call does not add the block twice.
  assert.equal(saves.attachRetroArch({ emulator: { installDir }, savesRoot }), true)
  const second = fs.readFileSync(kiosk, 'utf8')
  assert.equal(second.split(saves.RETROARCH_MARKER).length - 1, 1)

  // A different profile replaces the two lines instead of stacking them.
  const other = path.join(base, 'profiles', 'sam', 'saves')
  saves.attachRetroArch({ emulator: { installDir }, savesRoot: other })
  const third = fs.readFileSync(kiosk, 'utf8')
  assert.equal(third.split(saves.RETROARCH_MARKER).length - 1, 1)
  assert.match(third, /profiles\/sam\/saves\/retroarch/)
})

test('RetroArch without a kiosk file is a quiet no-op', () => {
  const { base, root } = tempRoot()
  const installDir = path.join(root, 'RetroArch')
  fs.mkdirSync(installDir, { recursive: true })
  assert.equal(saves.attachRetroArch({ emulator: { installDir }, savesRoot: path.join(base, 'saves') }), false)
  assert.equal(saves.attachRetroArch({ emulator: null, savesRoot: base }), false)
})
