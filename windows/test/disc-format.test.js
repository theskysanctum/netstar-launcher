'use strict'

const assert = require('node:assert/strict')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const format = require('../electron/disc-format')

async function makeSet(root, name, emu, files) {
  const folder = path.join(root, name)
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

test('a set lists multi-file games once and hides their track files', async (t) => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'netstar-disc-format-'))
  t.after(() => fsp.rm(root, { recursive: true, force: true }))

  const dreamcast = await makeSet(root, 'Dreamcast Set', 'dreamcast', {
    'Game.gdi': [
      '2',
      '1 0 4 2352 "Game (Track 1).bin" 0',
      '2 40000 0 2352 Game (Track 2).bin 0',
      '',
    ].join('\n'),
    'Game (Track 1).bin': 'track one',
    'Game (Track 2).bin': 'track two',
    'Game.jpg': 'box art',
    'Homebrew.gdi': '1\n1 0 4 2352 "Homebrew.bin" 0\n',
    'Homebrew.bin': 'homebrew',
    'Homebrew.jpeg': 'box art',
  })

  const psx = await makeSet(root, 'PSX Set', 'psx', {
    'Collection.m3u': '# playlist\nGame One.cue\nGame Two.cue\n',
    'Game One.cue': 'FILE "Game One (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n',
    'Game One (Track 1).bin': 'one',
    'Game Two.cue': 'FILE "Game Two.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n',
    'Game Two.bin': 'two',
    'Collection.png': 'box art',
    'Homebrew.bin': 'homebrew',
  })

  const dreamcastSet = format.resolveSet(dreamcast)
  assert.deepEqual(
    dreamcastSet.games.map((game) => game.name),
    ['Game', 'Homebrew'],
  )
  assert.deepEqual(dreamcastSet.problems, [])

  const psxSet = format.resolveSet(psx)
  assert.deepEqual(
    psxSet.games.map((game) => game.name),
    ['Collection', 'Homebrew'],
  )
  assert.deepEqual(psxSet.problems, [])
})
