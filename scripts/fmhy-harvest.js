'use strict'

// The Entertainment shelves carry the free sites catalogued by FMHY (https://fmhy.net/), and this
// rebuilds that list from the wiki's own markdown. electron/fmhy-sites.js is the output, checked in
// so a launcher build never touches the network and the list can be read in a diff. The reading and
// parsing live in electron/fmhy-source.js, which NetStar Shell also runs by itself to keep the shelves
// current between builds (electron/fmhy-live.js).
//
//   node scripts/fmhy-harvest.js            rewrite electron/fmhy-sites.js, saying what changed
//   node scripts/fmhy-harvest.js --dry-run  fetch and report, write nothing
//
// A page that fails to arrive, or a harvest that comes back far too small, is an error rather than a
// rewrite, so a bad afternoon upstream cannot empty the shelf.

const fs = require('node:fs')
const path = require('node:path')
const { harvestAll, MINIMUM, ORDER, sortsOf, hostOf } = require('../electron/fmhy-source')
const siteCounts = require('./site-counts')

const root = path.join(__dirname, '..')
const target = path.join(root, 'electron', 'fmhy-sites.js')
const dryRun = process.argv.includes('--dry-run')

function stringLiteral(value) {
  return "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"
}

// Every address NetStar Shell already ships by hand. The FMHY file itself is not read, so a rerun compares
// against the same list every time.
function shippedHosts() {
  const hosts = new Set()
  for (const file of ['apps.js', 'xrated-sites.js']) {
    const text = fs.readFileSync(path.join(root, 'electron', file), 'utf8')
    for (const match of text.matchAll(/url: '(https?:\/\/[^']+)'/g)) {
      const host = hostOf(match[1])
      if (host) hosts.add(host)
    }
  }
  return hosts
}

function moduleText(rows) {
  const label = { video: 'Video', music: 'Music', books: 'Books' }
  const blocks = []
  for (const kind of ORDER) {
    const group = rows.filter((row) => row.kind === kind)
    if (!group.length) continue
    const bySection = new Map()
    for (const row of group) {
      if (!bySection.has(row.section)) bySection.set(row.section, [])
      bySection.get(row.section).push(row)
    }
    const lines = ['  // ' + label[kind] + ' — ' + group.length + ', from ' + [...new Set(group.map((row) => row.page))].join(' and ') + '.md']
    for (const [section, list] of bySection) {
      lines.push('  // ' + section + ' — ' + list.length)
      for (const row of list) {
        lines.push(
          '  { id: ' +
            stringLiteral(row.id) +
            ', name: ' +
            stringLiteral(row.name) +
            ', url: ' +
            stringLiteral(row.url) +
            ', kind: ' +
            stringLiteral(row.kind) +
            ', type: ' +
            stringLiteral(row.type) +
            ', tier: ' +
            stringLiteral(row.tier) +
            ' },',
        )
      }
    }
    blocks.push(lines.join('\n'))
  }
  const perKind = ORDER.map((kind) => label[kind] + ' ' + rows.filter((row) => row.kind === kind).length).join(', ')
  const sorts = sortsOf(rows)
  const sortLines = []
  for (const kind of ORDER) {
    if (!sorts[kind]) continue
    sortLines.push('    ' + kind + ': [')
    for (const entry of sorts[kind]) {
      sortLines.push('      { type: ' + stringLiteral(entry.type) + ', label: ' + stringLiteral(entry.label) + ' },')
    }
    sortLines.push('    ],')
  }
  return [
    "'use strict'",
    '',
    '// The rest of the Entertainment shelves, taken from FMHY (https://fmhy.net/): its streaming, live TV,',
    '// radio, music and reading pages. Only the sections that point at a site to watch, listen to or read',
    "// were taken; FMHY's tools, clients, torrent indexers, Telegram channels and NSFW page were left out.",
    '// One row per host, no host NetStar Shell already ships, and every row is free or freemium as FMHY lists',
    '// it: a site its notes call paid or subscription is marked freemium.',
    '//',
    '// Every id is prefixed fmhy- so these can be told apart from the shipped few, and nothing here is',
    '// fetched at build time: the list is the harvest, checked into the repo. NetStar Shell refreshes its own',
    '// copy from the same pages at start (electron/fmhy-live.js), so this file is the floor, not the only',
    '// list the launcher can show.',
    '//',
    '// Regenerate with npm run fmhy (scripts/fmhy-harvest.js). Edits made here by hand are lost to it.',
    '//',
    '// ' + rows.length + ' sites: ' + perKind + '.',
    '',
    'const sites = [',
    ...blocks,
    ']',
    '',
    '// The FMHY sections those rows came from, in the order the wiki lists them: the sorts each kind is',
    '// split by, label and all. A section with no rows left is not listed, so no empty sort is drawn.',
    'const sorts = {',
    ...sortLines,
    '}',
    '',
    'module.exports = { sites, sorts }',
    '',
  ].join('\n')
}

function previousRows() {
  if (!fs.existsSync(target)) return []
  try {
    const previous = require(target)
    delete require.cache[require.resolve(target)]
    // Older harvests exported the rows on their own.
    return Array.isArray(previous) ? previous : previous.sites || []
  } catch {
    return []
  }
}

async function main() {
  const { rows, refused } = await harvestAll()
  const shipped = shippedHosts()
  const added = []
  let shippedOut = 0
  for (const row of rows) {
    if (shipped.has(row.host)) {
      shippedOut += 1
      continue
    }
    added.push(row)
  }

  if (added.length < MINIMUM) {
    throw new Error('only ' + added.length + ' sites came back; refusing to rewrite the list')
  }

  const before = new Map(previousRows().map((row) => [row.id, row]))
  const after = new Map(added.map((row) => [row.id, row]))
  const fresh = [...after.values()].filter((row) => !before.has(row.id))
  const gone = [...before.values()].filter((row) => !after.has(row.id))

  const kinds = added.reduce((counts, row) => {
    counts[row.kind] = (counts[row.kind] || 0) + 1
    return counts
  }, {})
  console.log('harvested ' + added.length + ' sites from FMHY: ' + JSON.stringify(kinds))
  console.log('left out: ' + shippedOut + ' hosts NetStar Shell already ships, ' + refused + ' refused')
  console.log('new since the file: ' + fresh.length + (fresh.length ? ' (' + fresh.slice(0, 5).map((row) => row.name).join(', ') + ')' : ''))
  console.log('gone since the file: ' + gone.length + (gone.length ? ' (' + gone.slice(0, 5).map((row) => row.name).join(', ') + ')' : ''))

  if (dryRun) {
    console.log('dry run: electron/fmhy-sites.js not written.')
    return
  }
  fs.writeFileSync(target, moduleText(added))
  console.log('wrote ' + path.relative(root, target))
  // A new list changes the figures the README and the site print, so they are put in step here rather
  // than left for someone to remember.
  siteCounts.write(siteCounts.counts())
  console.log('docs/index.html and README.md now say the new figures.')
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
