'use strict'

// The pointer is taken off the screen while the guide card is up, and put back when it goes. Both are
// answered by the window helper a moment later, and the card can be closed again in between — these
// are the orders that used to leave the pointer off the screen with nothing open.

const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const os = require('node:os')
const path = require('node:path')
const { after, test } = require('node:test')

const CURSOR = require.resolve(path.join(__dirname, '..', 'electron', 'cursor.js'))
const ANSWER_MS = 15

// A window helper that answers like the real one, only a moment later, and that remembers which
// pointer each request asked for.
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'netstar-cursor-'))
const swaps = []
let failNext = false

const helper = {
  systemCursor(files) {
    const swap =
      files === null ? 'restore' : files.every((file) => file.includes('blank')) ? 'blank' : 'dot'
    swaps.push(swap)
    const fail = failNext
    failNext = false
    return new Promise((resolve) => setTimeout(() => resolve({ ok: !fail }), ANSWER_MS))
  },
}

// cursor.js reads the user data folder from Electron and asks ./windows for the helper; both are
// stubbed here, so the module runs for real against a helper the test controls.
const realLoad = Module._load
Module._load = function (request) {
  if (request === 'electron') return { app: { getPath: () => userData } }
  if (request === './windows') return helper
  return realLoad.apply(this, arguments)
}

after(() => {
  Module._load = realLoad
  fs.rmSync(userData, { recursive: true, force: true })
})

// Every case starts from a module that has never hidden anything.
function cursor() {
  delete require.cache[CURSOR]
  swaps.length = 0
  failNext = false
  return require(CURSOR)
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('a card closed in the same tick as it opened leaves the pointer alone', async () => {
  const pointer = cursor()
  await Promise.all([pointer.hide(), pointer.show()])
  assert.deepEqual(swaps, [], 'the blank never reached the helper, so nothing was swapped')
  assert.equal(pointer.status().hidden, false)
})

test('a card closed while the blank is in flight puts the pointer back', async () => {
  const pointer = cursor()
  const opening = pointer.hide()
  await wait(5) // the blank is with the helper now
  const closing = pointer.show()
  await Promise.all([opening, closing])
  assert.deepEqual(swaps, ['blank', 'restore'], 'the half-finished hide undoes itself')
  assert.equal(pointer.status().hidden, false, 'the pointer is not left off the screen')
})

test('a card closed mid-hide brings the accent dot back, not the system pointer', async () => {
  const pointer = cursor()
  await pointer.apply('#38bdf8', { size: 32, motion: 'spin', shapes: 'arrow' })
  swaps.length = 0
  const opening = pointer.hide()
  await wait(5)
  const closing = pointer.show()
  await Promise.all([opening, closing])
  assert.deepEqual(swaps, ['blank', 'dot'], 'the dot is what comes back, in the chosen size')
  assert.equal(pointer.status().hidden, false)
})

test('an ordinary open then close hides the pointer and restores it', async () => {
  const pointer = cursor()
  await pointer.apply('#38bdf8', { size: 32, motion: 'spin', shapes: 'arrow' })
  swaps.length = 0
  await pointer.hide()
  assert.equal(pointer.status().hidden, true, 'the card being up is reported as hidden')
  await pointer.show()
  assert.deepEqual(swaps, ['blank', 'dot'])
  assert.equal(pointer.status().hidden, false)
})

test('a card reopened before the close lands stays hidden, then restores', async () => {
  const pointer = cursor()
  await pointer.apply('#38bdf8', { size: 32, motion: 'spin', shapes: 'arrow' })
  await pointer.hide()
  swaps.length = 0
  const closing = pointer.show()
  const reopened = pointer.hide()
  await Promise.all([closing, reopened])
  assert.deepEqual(swaps, ['blank'], 'the card being up has the last word')
  assert.equal(pointer.status().hidden, true)

  await pointer.show()
  assert.deepEqual(swaps, ['blank', 'dot'], 'closing after the reopen restores the dot')
  assert.equal(pointer.status().hidden, false)
})

test('a hide whose answer was lost still puts the pointer back on close', async () => {
  const pointer = cursor()
  failNext = true
  const result = await pointer.hide()
  assert.equal(result.ok, false, 'the helper said it could not hide the pointer')
  assert.equal(pointer.status().hidden, true, 'the blank may have landed, so it counts as hidden')
  await pointer.show()
  assert.deepEqual(swaps, ['blank', 'restore'], 'closing hands the pointer back anyway')
  assert.equal(pointer.status().hidden, false)
})

test('a display change while the card is up does not bring the dot back', async () => {
  const pointer = cursor()
  await pointer.apply('#38bdf8', { size: 32, motion: 'spin', shapes: 'arrow' })
  await pointer.hide()
  swaps.length = 0
  assert.deepEqual(await pointer.reapply(), { ok: true }, 'there is nothing to redraw while hidden')
  assert.deepEqual(swaps, [], 'the dot is not put back under an open card')

  await pointer.show()
  assert.deepEqual(swaps, ['dot'], 'the dot returns with the card, in the chosen size')
})
