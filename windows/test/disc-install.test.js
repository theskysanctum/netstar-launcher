'use strict'

const assert = require('node:assert/strict')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const format = require('../electron/disc-format')
const installer = require('../electron/disc-install')

async function workspace(t) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'netstar-disc-install-'))
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const disc = path.join(root, 'disc')
  const roms = path.join(root, 'roms')
  await fsp.mkdir(disc, { recursive: true })
  await fsp.mkdir(roms, { recursive: true })
  return { root, disc, roms }
}

async function makeSet(disc, name, emu, files) {
  const folder = path.join(disc, name)
  await fsp.mkdir(folder, { recursive: true })
  await fsp.writeFile(path.join(folder, 'root'), 'disc\n')
  await fsp.writeFile(path.join(folder, 'emu'), `${emu}\n`)
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(folder, ...relative.split('/'))
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, content)
  }
  return folder
}

function setResolver(disc) {
  return (item) => format.resolveEntry(item, { mount: disc, driveLabel: '' })
}

async function exists(file) {
  try {
    await fsp.access(file)
    return true
  } catch {
    return false
  }
}

test('install copies a cue game with its tracks into a folder and a single file into the platform folder', async (t) => {
  const { root, disc, roms } = await workspace(t)
  const cue = [
    'FILE "Beta (Track 1).bin" BINARY',
    '  TRACK 01 MODE2/2352',
    '    INDEX 01 00:00:00',
    'FILE "Beta (Track 2).bin" BINARY',
    '  TRACK 02 AUDIO',
    '    INDEX 01 00:00:00',
    '',
  ].join('\r\n')
  const folder = await makeSet(disc, 'Set', 'psx', {
    'Alpha.iso': 'alpha v1',
    'Beta.cue': cue,
    'Beta (Track 1).bin': 'track one v1',
    'Beta (Track 2).bin': 'track two v1',
  })
  const resolve = setResolver(disc)
  const alpha = { folder, file: 'Alpha.iso', plain: false }
  const beta = { folder, file: 'Beta.cue', plain: false }

  const first = await installer.install({ games: [beta, alpha], existing: 'ask' }, { romsRoot: roms, resolve })
  assert.equal(first.ok, true)
  assert.deepEqual(first.installed.slice().sort(), ['Alpha', 'Beta'])
  assert.equal(await fsp.readFile(path.join(roms, 'psx', 'Alpha.iso'), 'utf8'), 'alpha v1')
  assert.equal(await fsp.readFile(path.join(roms, 'psx', 'Beta', 'Beta.cue'), 'utf8'), cue)
  assert.equal(await fsp.readFile(path.join(roms, 'psx', 'Beta', 'Beta (Track 1).bin'), 'utf8'), 'track one v1')
  assert.equal(await fsp.readFile(path.join(roms, 'psx', 'Beta', 'Beta (Track 2).bin'), 'utf8'), 'track two v1')
  assert.equal(await exists(path.join(roms, 'psx', 'Alpha')), false, 'a single-file game is not put in its own folder')

  const again = await installer.install({ games: [beta], existing: 'ask' }, { romsRoot: roms, resolve })
  assert.equal(again.ok, false)
  assert.equal(again.needsDecision, true)
  assert.deepEqual(again.conflicts, [{ name: 'Beta', platform: 'Sony PlayStation 1' }])
  assert.equal(await fsp.readFile(path.join(roms, 'psx', 'Beta', 'Beta (Track 1).bin'), 'utf8'), 'track one v1')

  const kept = await installer.install({ games: [beta], existing: 'skip' }, { romsRoot: roms, resolve })
  assert.equal(kept.ok, true)
  assert.deepEqual(kept.installed, [])
  assert.deepEqual(kept.skipped, ['Beta'])

  await fsp.writeFile(path.join(folder, 'Beta (Track 1).bin'), 'track one v2')
  const replaced = await installer.install({ games: [beta], existing: 'replace' }, { romsRoot: roms, resolve })
  assert.equal(replaced.ok, true)
  assert.deepEqual(replaced.installed, ['Beta'])
  assert.equal(await fsp.readFile(path.join(roms, 'psx', 'Beta', 'Beta (Track 1).bin'), 'utf8'), 'track one v2')
})

test('a batch asks about existing games before copying, and skip installs the rest', async (t) => {
  const { disc, roms } = await workspace(t)
  const folder = await makeSet(disc, 'Set', 'psx', {
    'Alpha.iso': 'alpha',
    'Beta.iso': 'beta',
  })
  const resolve = setResolver(disc)
  const alpha = { folder, file: 'Alpha.iso', plain: false }
  const beta = { folder, file: 'Beta.iso', plain: false }

  const initial = await installer.install({ games: [alpha], existing: 'ask' }, { romsRoot: roms, resolve })
  assert.equal(initial.ok, true)

  const asked = await installer.install({ games: [alpha, beta], existing: 'ask' }, { romsRoot: roms, resolve })
  assert.equal(asked.ok, false)
  assert.equal(asked.needsDecision, true)
  assert.deepEqual(asked.conflicts, [{ name: 'Alpha', platform: 'Sony PlayStation 1' }])
  assert.equal(await exists(path.join(roms, 'psx', 'Beta.iso')), false, 'nothing is copied before the question is answered')

  const skipped = await installer.install({ games: [alpha, beta], existing: 'skip' }, { romsRoot: roms, resolve })
  assert.equal(skipped.ok, true)
  assert.deepEqual(skipped.installed, ['Beta'])
  assert.deepEqual(skipped.skipped, ['Alpha'])
  assert.equal(await fsp.readFile(path.join(roms, 'psx', 'Beta.iso'), 'utf8'), 'beta')

  const replaced = await installer.install({ games: [alpha, beta], existing: 'replace' }, { romsRoot: roms, resolve })
  assert.equal(replaced.ok, true)
  assert.deepEqual(replaced.installed.slice().sort(), ['Alpha', 'Beta'])
  assert.deepEqual(replaced.skipped, [])
})

test('gdi and m3u games copy every track, keeping subfolders, and bad tracks are refused', async (t) => {
  const { root, disc, roms } = await workspace(t)
  const dreamcast = await makeSet(disc, 'Dreamcast Set', 'dreamcast', {
    'Game.gdi': [
      '3',
      '1 0 4 2352 "Game (Track 1).bin" 0',
      '2 45000 0 2352 Game (Track 2).bin 0',
      '3 100000 4 2352 track03.bin 0',
      '',
    ].join('\n'),
    'Game (Track 1).bin': 'gdi one',
    'Game (Track 2).bin': 'gdi two',
    'track03.bin': 'gdi three',
  })
  const psx = await makeSet(disc, 'Psx Set', 'psx', {
    'Collection.m3u': '# playlist\nGame One.cue\nsub/Game Two.cue\n',
    'Game One.cue': 'FILE "Game One (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n',
    'Game One (Track 1).bin': 'one',
    'sub/Game Two.cue': 'FILE "Game Two.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n',
    'sub/Game Two.bin': 'two',
    'Broken.cue': 'FILE "missing.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n',
    'Escape.cue': 'FILE "../outside.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n',
  })
  await fsp.writeFile(path.join(root, 'outside.bin'), 'outside')
  const resolve = setResolver(disc)

  const gdi = { folder: dreamcast, file: 'Game.gdi', plain: false }
  const result = await installer.install({ games: [gdi], existing: 'ask' }, { romsRoot: roms, resolve })
  assert.equal(result.ok, true)
  assert.deepEqual(result.installed, ['Game'])
  for (const name of ['Game.gdi', 'Game (Track 1).bin', 'Game (Track 2).bin', 'track03.bin']) {
    assert.equal(await exists(path.join(roms, 'dreamcast', 'Game', name)), true, `${name} is copied`)
  }

  const playlist = { folder: psx, file: 'Collection.m3u', plain: false }
  const listed = await installer.install({ games: [playlist], existing: 'ask' }, { romsRoot: roms, resolve })
  assert.equal(listed.ok, true)
  assert.deepEqual(listed.installed, ['Collection'])
  assert.equal(await fsp.readFile(path.join(roms, 'psx', 'Collection', 'sub', 'Game Two.bin'), 'utf8'), 'two')
  assert.equal(await exists(path.join(roms, 'psx', 'Collection', 'Game One (Track 1).bin')), true)

  const broken = await installer.install(
    { games: [{ folder: psx, file: 'Broken.cue', plain: false }], existing: 'ask' },
    { romsRoot: roms, resolve },
  )
  assert.equal(broken.ok, false)
  assert.match(broken.error, /missing\.bin is missing/)

  const escape = await installer.install(
    { games: [{ folder: psx, file: 'Escape.cue', plain: false }], existing: 'ask' },
    { romsRoot: roms, resolve },
  )
  assert.equal(escape.ok, false)
  assert.match(escape.error, /points outside/)
  assert.equal(await exists(path.join(roms, 'psx', 'Escape')), false)
})

test('a game already sitting at its install path is refused instead of overwriting itself', async (t) => {
  const { roms } = await workspace(t)
  const folder = path.join(roms, 'psx')
  await fsp.mkdir(folder, { recursive: true })
  await fsp.writeFile(path.join(folder, 'Alpha.chd'), 'keep me')
  const resolve = () => format.resolvePlainGame(folder, 'Alpha.chd', { mount: roms })

  const result = await installer.install(
    { games: [{ folder, file: 'Alpha.chd', plain: true }], existing: 'replace' },
    { romsRoot: roms, resolve },
  )
  assert.equal(result.ok, false)
  assert.match(result.error, /already in your games folder/)
  assert.equal(await fsp.readFile(path.join(folder, 'Alpha.chd'), 'utf8'), 'keep me')
})
