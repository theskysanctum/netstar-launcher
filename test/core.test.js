'use strict'

const assert = require('node:assert/strict')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const cursorFormat = require('../electron/cursor-format')
const pinHash = require('../electron/pin-hash')
const store = require('../electron/store-file')

function anih(buffer) {
  const at = buffer.indexOf('anih')
  assert.notEqual(at, -1, 'the animated cursor has an anih chunk')
  return at + 8
}

test('the cursor is a valid animated cursor at each size', () => {
  for (const size of cursorFormat.SIZES) {
    const file = cursorFormat.build('#38bdf8', 'dot', { size, motion: 'spin' })
    assert.equal(file.subarray(0, 4).toString('ascii'), 'RIFF')
    assert.equal(file.subarray(8, 12).toString('ascii'), 'ACON')
    assert.equal(file.readUInt32LE(4) + 8, file.length, 'the RIFF size covers the whole file')
    const header = anih(file)
    assert.equal(file.readUInt32LE(header + 4), cursorFormat.FRAMES)
    assert.equal(file.readUInt32LE(header + 8), cursorFormat.FRAMES)
  }
  assert.ok(
    cursorFormat.build('#38bdf8', 'dot', { size: 64 }).length >
      cursorFormat.build('#38bdf8', 'dot', { size: 32 }).length,
  )
})

test('cursor size falls back to 32 and motion changes the rate and the frames', () => {
  const normal = cursorFormat.build('#ffffff', 'dot', { size: 999, motion: 'spin' })
  const still = cursorFormat.build('#ffffff', 'dot', { size: 32, motion: 'still' })
  const slow = cursorFormat.build('#ffffff', 'dot', { size: 32, motion: 'slow' })
  assert.equal(normal.length, cursorFormat.build('#ffffff', 'dot', { size: 32 }).length)
  assert.equal(normal.readUInt32LE(anih(normal) + 28), 5)
  assert.equal(slow.readUInt32LE(anih(slow) + 28), 9)
  assert.notDeepEqual(normal, still, 'a still ring is not the same bytes as a turning one')
})

test('a PIN is 4 to 8 digits and only its salted hash is compared', () => {
  assert.equal(pinHash.validPin('1234'), true)
  assert.equal(pinHash.validPin('12345678'), true)
  assert.equal(pinHash.validPin('123'), false)
  assert.equal(pinHash.validPin('123456789'), false)
  assert.equal(pinHash.validPin('12a4'), false)

  const salt = pinHash.newSalt()
  const saved = { pinSet: true, salt, hash: pinHash.hashPin('2468', salt) }
  assert.equal(pinHash.matches(saved, '2468'), true)
  assert.equal(pinHash.matches(saved, '1357'), false)
  assert.equal(pinHash.matches({ pinSet: false }, 'anything'), true)
  assert.notEqual(pinHash.newSalt(), salt)
})

test('the JSON store writes atomically and falls back to the last good copy', async () => {
  const folder = await fsp.mkdtemp(path.join(os.tmpdir(), 'netstar-test-'))
  const file = path.join(folder, 'settings.json')
  try {
    await store.writeJson(file, { first: true })
    assert.deepEqual(await store.readJson(file), { first: true })
    assert.equal(await store.readJson(path.join(folder, 'missing.json'), 'fallback'), 'fallback')

    await store.writeJson(file, { second: true })
    assert.deepEqual(await store.readJson(file), { second: true })
    assert.deepEqual(await store.readJson(store.backupPath(file)), { first: true })

    // A half-written main file is what the backup is for: the old value still comes back.
    await fsp.writeFile(file, '{"second":', 'utf8')
    assert.deepEqual(await store.readJson(file), { first: true })
    assert.deepEqual(store.readJsonSync(file), { first: true })
  } finally {
    await fsp.rm(folder, { recursive: true, force: true })
  }
})
