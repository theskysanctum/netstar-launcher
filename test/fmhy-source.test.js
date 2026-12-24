'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')

const fmhy = require('../electron/fmhy-source')

// A page shaped like the wiki's own: a wanted section, one that is not read, a blocked host, a starred
// entry and a paid one.
const PAGE = [
  '# Video',
  '',
  '## ▷ Stream Aggregators',
  '',
  '* ⭐ **[One](https://one.example/)** - Great',
  '* [Discord](https://discord.gg/abc)',
  '* [Two](https://two.example/) - paid only',
  '* [One again](https://www.one.example/)',
  '',
  '## Tools',
  '',
  '* [Tool](https://tool.example/)',
  '',
  '## Live TV',
  '',
  '* [Three](https://three.example/watch)',
].join('\n')

function rows() {
  return fmhy.sectionRows('video', PAGE, fmhy.PAGES.video)
}

test('the wiki is read as the sites on its shelves, and no others', () => {
  const read = rows()
  assert.deepEqual(
    read.map((row) => row.name),
    ['One', 'Two', 'One again', 'Three'],
    'only the wanted sections are read, and a blocked host is not a site',
  )
  assert.equal(read[0].tier, 'free')
  assert.equal(read[1].tier, 'freemium', 'a paid entry is kept, marked as the freemium it is')
  assert.equal(read[0].type, 'stream-aggregators', 'the section is the sort the row carries')
  assert.equal(read[0].starred, true)
})

test('one row per host, under the ids the launcher keeps', () => {
  const { rows: withIds } = fmhy.withIds(fmhy.perHost(rows()))
  assert.deepEqual(
    withIds.map((row) => row.id),
    ['fmhy-one-example', 'fmhy-two-example', 'fmhy-three-example'],
    'the first mention of a host wins, and its id is its host',
  )
  assert.equal(withIds[0].starred, undefined, 'nothing a tile does not use travels with the row')
})

test('the sections travel as the sorts, in the wiki order', () => {
  const list = fmhy.withIds(fmhy.perHost(rows())).rows
  assert.deepEqual(fmhy.sortsOf(list), {
    video: [
      { type: 'stream-aggregators', label: 'Stream Aggregators' },
      { type: 'live-tv', label: 'Live TV' },
    ],
  })
})
