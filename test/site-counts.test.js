'use strict'

// The Hubs numbers on the site and in the README are copies of the lists in electron/. This test is
// what keeps the copies honest: a harvest that adds or drops rows makes it fail until `npm run counts`
// has been run, so an old number cannot reach the site unnoticed.

const test = require('node:test')
const assert = require('node:assert')

const { counts, shown } = require('../scripts/site-counts')

test('the Hubs numbers on the pages match the lists', () => {
  const numbers = counts()
  assert.ok(numbers.total > 1000, `only ${numbers.total} sites counted`)
  const stale = shown(numbers).filter((one) => !one.ok)
  assert.deepEqual(
    stale.map((one) => `${one.file}: says ${one.said || 'nothing'}, lists hold ${one.wanted}`),
    [],
    'run npm run counts',
  )
})
