'use strict'

// The sites in r/Piracy's megathread (https://rentry.co/5sahc), rebuilt from the pages it links to.
// electron/megathread-sites.js is the output, checked in so a launcher build never touches the network
// and the list can be read in a diff.
//
//   node scripts/megathread-harvest.js            rewrite electron/megathread-sites.js
//   node scripts/megathread-harvest.js --dry-run  fetch and report, write nothing
//
// Only the pages that hold sites to watch, read or listen to are read: anime, movies and TV, books and
// music. Each of those pages files its sites under headings, and the headings are mapped below onto the
// sorts the FMHY harvest already gives the same shelf, so these tiles sit beside FMHY's rather than in
// Other. The megathread's other pages are not: games, mobile, software and tools are programs and
// downloads rather than a shelf, all-purpose is a pile of general indexes, and the emulators page was
// empty behind a content warning when this was written.
//
// Within a page, the sections that point at a site are the ones read. Its applications, its safety
// tools, its trackers and its guides are left out: these shelves want destinations, not programs,
// clients or lists about destinations.

const fs = require('node:fs')
const path = require('node:path')
const siteCounts = require('./site-counts')

const root = path.join(__dirname, '..')
const target = path.join(root, 'electron', 'megathread-sites.js')
const dryRun = process.argv.includes('--dry-run')
// Below this the harvest is treated as broken rather than thin: the megathread has never listed this few.
const MINIMUM = 90

const PAGES = ['anime', 'movies-and-tv', 'books', 'music']

// The sections read, by page and the id the page's own heading carries, with the sort each one's sites
// belong to. The sort is the type the FMHY harvest gives the same shelf.
const SECTIONS = {
  anime: {
    'streaming-sites': { kind: 'video', type: 'anime-streaming' },
    'direct-downloads': { kind: 'video', type: 'anime-streaming' },
    'torrent-sites': { kind: 'video', type: 'anime-streaming' },
  },
  'movies-and-tv': {
    'streaming-sites': { kind: 'video', type: 'stream-aggregators' },
    'direct-downloads': { kind: 'video', type: 'video-streaming' },
    'torrent-sites': { kind: 'video', type: 'video-streaming' },
    'live-tv-sports': { kind: 'video', type: 'live-tv' },
    'east-south-asian-drama': { kind: 'video', type: 'drama-streaming' },
  },
  books: {
    'browser-reading': { kind: 'books', type: 'light-novels' },
    'direct-downloads': { kind: 'books', type: 'downloading' },
    manga: { kind: 'books', type: 'manga' },
    'search-engines': { kind: 'books', type: 'pdf-search' },
    streaming: { kind: 'books', type: 'streaming' },
    'torrent-sites': { kind: 'books', type: 'downloading' },
  },
  music: {
    'browser-downloaders': { kind: 'music', type: 'download-sites' },
    'direct-downloads': { kind: 'music', type: 'download-sites' },
    streaming: { kind: 'music', type: 'streaming-sites' },
  },
}

// Addresses that are a program's home or a page about sites rather than a site: a repository is
// something to install, and the rest host no catalogue of their own.
const NOT_A_SITE = new Set([
  'github.com',
  'gitlab.com',
  'codeberg.org',
  'sourceforge.net',
  'bitbucket.org',
  'npmjs.com',
  'rentry.co',
  'rentry.org',
  'reddit.com',
  'discord.com',
  'discord.gg',
  't.me',
])

function stringLiteral(value) {
  return "'" + String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"
}

function decode(text) {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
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

function tidyUrl(raw) {
  try {
    const url = new URL(raw)
    url.hash = ''
    url.pathname = url.pathname.replace(/\/{2,}/g, '/')
    return url.href
  } catch {
    return ''
  }
}

// Every address NetStar Shell already ships: a site listed twice is one tile.
function shippedHosts() {
  const hosts = new Set()
  for (const file of ['apps.js', 'xrated-sites.js', 'fmhy-sites.js', 'index-sites.js']) {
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

/**
 * A page's sections, in the order it lists them: each heading with the sites under it, before the next
 * heading. A site is a sub-heading, and its address the first one that sub-heading links to — later
 * links on it are the site's alternate addresses.
 */
function readSections(html) {
  const start = html.indexOf('class="entry-text')
  const body = html.slice(start >= 0 ? start : 0)
  const headings = [...body.matchAll(/<h([12])([^>]*)>([\s\S]*?)<\/h\1>/g)]
  const sections = []
  const seen = new Set()
  for (let index = 0; index < headings.length; index += 1) {
    const id = (/id="([^"]+)"/.exec(headings[index][2]) || [])[1] || ''
    const from = headings[index].index + headings[index][0].length
    const to = index + 1 < headings.length ? headings[index + 1].index : body.length
    const chunk = body.slice(from, to)
    if (!id) continue
    if (seen.has(id)) continue
    seen.add(id)
    const entries = []
    for (const entry of chunk.matchAll(/<h3([^>]*)>([\s\S]*?)<\/h3>/g)) {
      const text = decode(entry[2])
      const link = /<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(entry[2])
      entries.push({
        text,
        url: link ? link[1] : '',
        name: link ? decode(link[2]) : '',
      })
    }
    sections.push({ id, entries })
  }
  return sections
}

async function page(name) {
  const response = await fetch('https://rentry.org/megathread-' + name, {
    headers: { 'user-agent': 'NetStar Shell megathread harvest (+https://github.com/theskysanctum/netstar-launcher)' },
  })
  if (!response.ok) throw new Error('megathread-' + name + ' came back ' + response.status)
  return response.text()
}

function moduleText(rows) {
  const order = ['video', 'music', 'books']
  const label = { video: 'Video', music: 'Music', books: 'Books' }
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
    '// The sites in r/Piracy\'s megathread (https://rentry.co/5sahc), taken from the pages it links to.',
    '// The megathread is a community list, kept by the subreddit\'s moderators and edited as sites come',
    '// and go; it hosts nothing itself.',
    '//',
    '// Only its anime, movies and TV, books and music pages were read, and on each only the sections that',
    '// point at a site. The sort is the type the FMHY harvest gives the same shelf, so these tiles sit',
    '// beside FMHY rows rather than in Other. Every row is free: the megathread lists sites that are',
    '// watched, read or downloaded without paying.',
    '//',
    '// Every id is prefixed mt- so these can be told apart from the shipped few, and nothing here is',
    '// fetched at build time: the list is the harvest, checked into the repo.',
    '//',
    '// Regenerate with npm run megathread (scripts/megathread-harvest.js). Edits made here by hand are',
    '// lost to it.',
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
  const shipped = shippedHosts()
  const rows = []
  const hosts = new Set()
  const ids = new Set()
  const found = new Set()
  let shippedOut = 0
  let notASiteOut = 0
  let nsfwOut = 0
  let noUrlOut = 0

  for (const name of PAGES) {
    const sections = readSections(await page(name))
    const wanted = SECTIONS[name] || {}
    for (const section of sections) {
      const sort = wanted[section.id]
      if (!sort) continue
      found.add(name + '#' + section.id)
      for (const entry of section.entries) {
        if (!entry.url) {
          noUrlOut += 1
          continue
        }
        // Adult-only sites stay off the open shelves: Adult has a section of its own, behind the PIN.
        if (/\bnsfw\b|🌸|🔞/i.test(entry.text)) {
          nsfwOut += 1
          continue
        }
        const url = tidyUrl(entry.url)
        const host = hostOf(url)
        if (!url || !host || NOT_A_SITE.has(host) || host.endsWith('.github.io')) {
          notASiteOut += 1
          continue
        }
        if (shipped.has(host) || hosts.has(host)) {
          shippedOut += 1
          continue
        }
        hosts.add(host)
        let id = 'mt-' + slug(host)
        let n = 2
        while (ids.has(id)) id = 'mt-' + slug(host) + '-' + n++
        ids.add(id)
        rows.push({
          id,
          name: entry.name || entry.text || host,
          url,
          kind: sort.kind,
          type: sort.type,
          tier: 'free',
        })
      }
    }
  }

  if (rows.length < MINIMUM) {
    throw new Error('only ' + rows.length + ' sites came back; refusing to rewrite the list')
  }

  // A section the page has renamed or dropped takes its sites with it. Say so, rather than letting the
  // shelf quietly lose a sort.
  const missing = []
  for (const name of Object.keys(SECTIONS)) {
    for (const id of Object.keys(SECTIONS[name])) {
      if (!found.has(name + '#' + id)) missing.push(name + '#' + id)
    }
  }

  const kinds = rows.reduce((counts, row) => {
    counts[row.kind] = (counts[row.kind] || 0) + 1
    return counts
  }, {})
  const before = new Map(previousRows().map((row) => [row.id, row]))
  const after = new Map(rows.map((row) => [row.id, row]))
  const fresh = [...after.values()].filter((row) => !before.has(row.id))
  const gone = [...before.values()].filter((row) => !after.has(row.id))
  console.log('harvested ' + rows.length + ' sites from the megathread: ' + JSON.stringify(kinds))
  console.log(
    'left out: ' +
      shippedOut +
      ' hosts NetStar Shell already ships, ' +
      nsfwOut +
      ' adult-only, ' +
      notASiteOut +
      ' programs or guides, ' +
      noUrlOut +
      ' with no address',
  )
  console.log('new since the file: ' + fresh.length + (fresh.length ? ' (' + fresh.slice(0, 5).map((row) => row.name).join(', ') + ')' : ''))
  console.log('gone since the file: ' + gone.length + (gone.length ? ' (' + gone.slice(0, 5).map((row) => row.name).join(', ') + ')' : ''))
  if (missing.length) console.log('sections not found, their sites are gone with them: ' + missing.join(', '))

  if (dryRun) {
    console.log('dry run: electron/megathread-sites.js not written.')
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
