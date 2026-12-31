'use strict'

// The anime, manga and novel sites indexed by The Index (https://theindex.moe/), rebuilt from its
// own API. electron/index-sites.js is the output, checked in so a launcher build never touches the
// network and the list can be read in a diff.
//
//   node scripts/index-harvest.js            rewrite electron/index-sites.js, saying what changed
//   node scripts/index-harvest.js --dry-run  fetch and report, write nothing
//
// The Index is Unlicense (public domain) and open source (github.com/Snaacky/theindex): its items are
// sites to watch, read or browse, never files.
//
// Only the collections that point at a site are taken. Its applications (Android, iOS, Windows, Linux),
// its BitTorrent trackers and its VPNs are not: these shelves want destinations, not programs,
// clients or subscriptions.

const fs = require('node:fs')
const path = require('node:path')
const siteCounts = require('./site-counts')

const root = path.join(__dirname, '..')
const target = path.join(root, 'electron', 'index-sites.js')
const api = 'https://theindex.moe/api/'
const dryRun = process.argv.includes('--dry-run')
// Below this the harvest is treated as broken rather than thin: The Index has never listed this few.
const MINIMUM = 150

// The collections read, and on each, the sort its sites belong to. The sort is the type the FMHY
// harvest gives the same shelf, so these rows sit beside FMHY's rather than in Other.
const COLLECTIONS = {
  'english-streaming-sites': { kind: 'video', type: 'anime-streaming' },
  'foreign-streaming-sites': { kind: 'video', type: 'anime-streaming' },
  'self-hosted-streaming-sites': { kind: 'video', type: 'anime-streaming' },
  ddl: { kind: 'video', type: 'anime-streaming' },
  'hentai-streaming': { kind: 'xrated', type: 'hentai' },
  'self-hosted-hentai-streaming-sites': { kind: 'xrated', type: 'hentai' },
  'image-boards': { kind: 'xrated', type: 'board' },
  'doujinshi-aggregators': { kind: 'xrated', type: 'doujin' },
  aggregators: { kind: 'books', type: 'manga' },
  'non-english-aggregators': { kind: 'books', type: 'manga' },
  scans: { kind: 'books', type: 'manga' },
  'non-english-scans': { kind: 'books', type: 'manga' },
  'light-novels': { kind: 'books', type: 'light-novels' },
  'visual-novels': { kind: 'books', type: 'light-novels' },
}

function stringLiteral(value) {
  return "'" + String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"
}

function hostOf(url) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '')
    return host || ''
  } catch {
    return ''
  }
}

function slug(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

async function get(resource) {
  const response = await fetch(api + resource)
  if (!response.ok) throw new Error(resource + ' came back ' + response.status)
  return response.json()
}

// Every address NetStar Shell already ships, including the FMHY rows: a site listed twice is one tile.
function shippedHosts() {
  const hosts = new Set()
  for (const file of ['apps.js', 'xrated-sites.js', 'fmhy-sites.js']) {
    const text = fs.readFileSync(path.join(root, 'electron', file), 'utf8')
    for (const match of text.matchAll(/url: '(https?:\/\/[^']+)'/g)) {
      const host = hostOf(match[1].replace(/\\'/g, "'"))
      if (host) hosts.add(host)
    }
  }
  return hosts
}

function previousRows() {
  if (!fs.existsSync(target)) return []
  try {
    const previous = require(target)
    delete require.cache[require.resolve(target)]
    return Array.isArray(previous) ? previous : previous.sites || []
  } catch {
    return []
  }
}

function moduleText(rows) {
  const order = ['video', 'books', 'xrated']
  const label = { video: 'Video', books: 'Books', xrated: 'Adult' }
  const lines = []
  for (const kind of order) {
    const group = rows.filter((row) => row.kind === kind)
    if (!group.length) continue
    const byType = new Map()
    for (const row of group) {
      if (!byType.has(row.type)) byType.set(row.type, [])
      byType.get(row.type).push(row)
    }
    lines.push('  // ' + label[kind] + ' — ' + group.length)
    for (const [type, list] of byType) {
      lines.push('  // ' + type + ' — ' + list.length)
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
  }
  const perKind = order.map((kind) => label[kind] + ' ' + rows.filter((row) => row.kind === kind).length).join(', ')
  return [
    "'use strict'",
    '',
    '// The anime, manga and novel sites indexed by The Index (https://theindex.moe/), taken from its',
    '// own API. Its items are sites to watch, read or browse; it hosts no files of its own. The Index is',
    '// Unlicense (public domain) and open source (github.com/Snaacky/theindex).',
    '//',
    '// Only the collections that point at a site were taken. Its applications (Android, iOS, Windows,',
    '// Linux), its BitTorrent trackers and its VPNs were left out: these shelves want destinations, not',
    '// programs, clients or subscriptions. The sort is the type the FMHY harvest gives the same shelf, so',
    '// these tiles sit beside FMHY rows rather than in Other. Every row is free: The Index lists sites',
    '// that are watched, read or browsed without an account.',
    '//',
    '// Every id is prefixed index- so these can be told apart from the shipped few, and nothing here is',
    '// fetched at build time: the list is the harvest, checked into the repo.',
    '//',
    '// Regenerate with npm run index (scripts/index-harvest.js). Edits made here by hand are lost to it.',
    '//',
    '// ' + rows.length + ' sites: ' + perKind + '.',
    '',
    'module.exports = [',
    ...lines,
    ']',
    '',
  ].join('\n')
}

async function main() {
  const [libraries, collections, items] = await Promise.all([get('libraries'), get('collections'), get('items')])
  const byCollection = new Map(collections.map((collection) => [collection._id, collection]))
  const byItem = new Map(items.map((item) => [item._id, item]))

  // Which sort an item belongs to, read through the libraries: a collection names its sites, and the
  // library names its collections.
  const sortOf = new Map()
  let collectionsRead = 0
  let collectionsSkipped = 0
  for (const library of libraries) {
    for (const id of library.collections) {
      const collection = byCollection.get(id)
      if (!collection) continue
      const sort = COLLECTIONS[collection.urlId]
      if (!sort) {
        collectionsSkipped += 1
        continue
      }
      collectionsRead += 1
      for (const itemId of collection.items) if (!sortOf.has(itemId)) sortOf.set(itemId, sort)
    }
  }

  const shipped = shippedHosts()
  const rows = []
  const hosts = new Set()
  const ids = new Set()
  let shippedOut = 0
  let unsortedOut = 0
  let noUrlOut = 0
  for (const [itemId, sort] of sortOf) {
    const item = byItem.get(itemId)
    if (!item || item.blacklist) continue
    const url = (item.urls || []).find((candidate) => /^https?:\/\//i.test(candidate))
    if (!url) {
      noUrlOut += 1
      continue
    }
    const host = hostOf(url)
    if (!host) {
      unsortedOut += 1
      continue
    }
    if (shipped.has(host) || hosts.has(host)) {
      shippedOut += 1
      continue
    }
    hosts.add(host)
    let id = 'index-' + slug(host)
    let n = 2
    while (ids.has(id)) id = 'index-' + slug(host) + '-' + n++
    ids.add(id)
    rows.push({
      id,
      name: String(item.name || host).trim(),
      url,
      kind: sort.kind,
      type: sort.type,
      tier: 'free',
      host,
    })
  }

  if (rows.length < MINIMUM) {
    throw new Error('only ' + rows.length + ' sites came back; refusing to rewrite the list')
  }

  const kinds = rows.reduce((counts, row) => {
    counts[row.kind] = (counts[row.kind] || 0) + 1
    return counts
  }, {})
  const before = new Map(previousRows().map((row) => [row.id, row]))
  const after = new Map(rows.map((row) => [row.id, row]))
  const fresh = [...after.values()].filter((row) => !before.has(row.id))
  const gone = [...before.values()].filter((row) => !after.has(row.id))
  console.log('harvested ' + rows.length + ' sites from The Index: ' + JSON.stringify(kinds))
  console.log('collections read: ' + collectionsRead + ', skipped: ' + collectionsSkipped + ' (apps, trackers, VPNs)')
  console.log('left out: ' + shippedOut + ' hosts NetStar Shell already ships, ' + noUrlOut + ' with no address, ' + unsortedOut + ' unreadable')
  console.log('new since the file: ' + fresh.length + (fresh.length ? ' (' + fresh.slice(0, 5).map((row) => row.name).join(', ') + ')' : ''))
  console.log('gone since the file: ' + gone.length + (gone.length ? ' (' + gone.slice(0, 5).map((row) => row.name).join(', ') + ')' : ''))

  if (dryRun) {
    console.log('dry run: electron/index-sites.js not written.')
    return
  }
  fs.writeFileSync(target, moduleText(rows))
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
