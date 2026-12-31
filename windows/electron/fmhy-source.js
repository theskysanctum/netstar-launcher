'use strict'

// The FMHY shelves, read from the wiki's own markdown. This module does the reading and the parsing
// and nothing else, so the harvest that is checked into the repo (scripts/fmhy-harvest.js) and the
// refresh NetStar Launcher runs for itself (electron/fmhy-live.js) take the list the same way. FMHY moves its
// sections and its sites; one parser means the two can never disagree about what the wiki lists.
//
// Only the sections that point at a site to watch, listen to or read are taken. FMHY's tools, clients,
// downloaders, torrent indexers, Telegram and Discord channels, apps and store pages are not: these
// shelves want destinations, not utilities. Its NSFW page is not read either.

const SOURCE = 'https://raw.githubusercontent.com/fmhy/edit/main/docs/'
// Below this the harvest is treated as broken rather than thin: FMHY has never listed this few.
const MINIMUM = 500
const ORDER = ['video', 'music', 'books']

// The wiki pages read, and on each, the sections whose entries are sites rather than tools. Heading
// names are matched without the ▷ marker FMHY puts in front of them.
const PAGES = {
  video: {
    kind: 'video',
    sections: [
      'Stream Aggregators',
      'P-Stream Forks',
      'Dedicated-Server',
      'Multi-Server',
      'Stream Lounges',
      'Free w/ Ads',
      'Video Streaming',
      'Anime Streaming',
      'Cartoon Streaming',
      'TV Streaming',
      'Drama Streaming',
      'Classics / Public Domain',
      'Film Archives',
      'Live TV',
      'Live Sports',
      'Sports Replays',
    ],
  },
  audio: {
    kind: 'music',
    sections: [
      'Streaming Sites',
      'Genre Specific Streaming',
      'Concerts / Live Performances',
      'DJ Mixes / Livesets',
      'Podcast Streaming',
      'Ambient / Relaxation',
      'Internet Radio',
      'Radio Directories',
      'Genre Specific Radio',
      'Lofi Radio',
      'Royalty Free Music',
      'Media Soundtracks',
      'Game Soundtracks',
      'Download Sites',
      'Genre Specific Ripping',
    ],
  },
  reading: {
    kind: 'books',
    sections: [
      'Public Domain',
      'PDF Search',
      'Calibre Libraries',
      'Light Novels',
      'Fanfiction / Stories',
      'Newspapers',
      'Downloading',
      'Streaming',
      'Comics',
      'Manga',
      'Magazines',
      'Textbooks',
      'STEM Resources',
      'History Books',
      'Quotes / Poetry',
      'Programming Books',
      'Academic Papers',
      'Manuals',
      'Declassified / Leaked Documents',
    ],
  },
}

// Hosts that are a conversation, a repository or a reference rather than a site with a shelf.
const BLOCKED_HOSTS = new Set([
  'reddit.com',
  'github.com',
  'gitlab.com',
  'discord.gg',
  'discord.com',
  't.me',
  'telegram.dog',
  'telegram.me',
  'wikipedia.org',
  'archive.ph',
  'archive.is',
  'rentry.co',
  'rentry.org',
  'pastebin.com',
  'greasyfork.org',
  'chrome.google.com',
  'addons.mozilla.org',
  'apps.apple.com',
  'play.google.com',
  'f-droid.org',
  'sourceforge.net',
  'youtube.com',
  'youtu.be',
  'twitch.tv',
  'fmhy.net',
  'fmhy.pages.dev',
  'twitter.com',
  'x.com',
  'instagram.com',
  'facebook.com',
  'patreon.com',
  'ko-fi.com',
])

// A document, a notebook or a spreadsheet is not a site to put on a shelf.
const NOT_A_SITE = /(^|\.)(google\.com|googleusercontent\.com|notion\.site|notion\.so|airtable\.com|trello\.com|forms\.gle|bit\.ly|tinyurl\.com)$/
// Nothing in this category is going on the shelf, whatever page it came from.
const REFUSED = /(loli|shota|child|underage|preteen)/i
// Link text that is a note about the entry rather than the entry itself.
const NOT_A_NAME = /^(discord|telegram|subreddit|status|github|gitlab|mirrors?|guide|wiki|note|feedback)$/i

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^(www\d*|m|mobile|old|new)\./i, '').toLowerCase()
  } catch {
    return ''
  }
}

// Angle markers, bold, stars and the word joiners the wiki uses instead of trailing spaces.
function clean(text) {
  return text
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/\*\*|__/g, '')
    .replace(/[⭐🌟🔥]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanHeading(text) {
  return clean(text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'))
    .replace(/^[▷►◄▶\s]+/, '')
    .trim()
}

// A host or a section name as an id: lower case, runs of anything else as one dash. A section's slug
// is the type its rows carry, so the launcher's sort table can match it.
function slug(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

async function readPage(page) {
  const response = await fetch(SOURCE + page + '.md', { headers: { 'user-agent': 'NetStar Launcher FMHY harvest' } })
  if (!response.ok) throw new Error(page + '.md: HTTP ' + response.status)
  return response.text()
}

// Every entry in the chosen sections of one page, in the order the wiki lists it.
function sectionRows(page, text, config) {
  const wanted = new Set(config.sections)
  const rows = []
  let section = ''
  for (const line of text.split('\n')) {
    // A heading opened by one '#' starts a different page; only '##' sections are read.
    const heading = line.match(/^##\s+(.+)$/)
    if (heading) {
      const name = cleanHeading(heading[1])
      section = wanted.has(name) ? name : ''
      continue
    }
    if (!section || !line.startsWith('*')) continue
    const link = line.match(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/)
    if (!link) continue
    const name = clean(link[1])
    const url = link[2]
    const host = hostOf(url)
    if (!host || BLOCKED_HOSTS.has(host) || NOT_A_SITE.test(host)) continue
    if (!name || NOT_A_NAME.test(name) || /^\d+$/.test(name)) continue
    // The star sits before the link, and marks the wiki's own recommendation.
    const starred = /[⭐🌟]/.test(line.slice(0, line.indexOf('[')))
    const notes = line.slice(line.indexOf('](') + 2)
    const tier = /\b(paid|premium|subscription|paywall)\b/i.test(notes) ? 'freemium' : 'free'
    // The section is the site's place inside its kind, and the sort the launcher draws it under.
    rows.push({ page, kind: config.kind, section, type: slug(section), name, url, host, starred, tier })
  }
  return rows
}

// One row per host: the first mention wins, a later starred mention promotes it.
function perHost(rows) {
  const byHost = new Map()
  for (const row of rows) {
    const seen = byHost.get(row.host)
    if (!seen) byHost.set(row.host, row)
    else if (row.starred && !seen.starred) seen.starred = true
  }
  return [...byHost.values()]
}

// The ids the launcher uses: fmhy- and the host, numbered where two hosts come out the same. A host
// keeps its id whatever section it is filed under, so a tile keeps its place from one harvest to the
// next.
function withIds(rows) {
  const ids = new Set()
  const out = []
  let refused = 0
  for (const row of rows) {
    if (REFUSED.test(row.name) || REFUSED.test(row.host)) {
      refused += 1
      continue
    }
    let id = 'fmhy-' + slug(row.host)
    let n = 2
    while (ids.has(id)) id = 'fmhy-' + slug(row.host) + '-' + n++
    ids.add(id)
    out.push({
      id,
      name: row.name,
      url: row.url,
      kind: row.kind,
      type: row.type,
      tier: row.tier,
      host: row.host,
      section: row.section,
    })
  }
  return { rows: out, refused }
}

// The sections the rows came from, in the order the wiki lists them: the sorts each kind is split by,
// label and all. A section with no rows left is not listed, so no empty sort is drawn.
function sortsOf(rows) {
  const sorts = {}
  for (const kind of ORDER) {
    const seen = new Map()
    for (const row of rows) {
      if (row.kind !== kind || !row.section || seen.has(row.type)) continue
      seen.set(row.type, row.section)
    }
    if (seen.size) sorts[kind] = [...seen].map(([type, label]) => ({ type, label }))
  }
  return sorts
}

// Every row the wiki holds right now, pages read one after the other so a slow page does not hold
// three requests open. A page that fails throws: the caller keeps the list it already has.
async function harvestAll() {
  const rows = []
  for (const [page, config] of Object.entries(PAGES)) {
    rows.push(...sectionRows(page, await readPage(page), config))
  }
  const { rows: withIdsRows, refused } = withIds(perHost(rows))
  return { rows: withIdsRows, sorts: sortsOf(withIdsRows), refused }
}

module.exports = {
  PAGES,
  MINIMUM,
  ORDER,
  harvestAll,
  sectionRows,
  perHost,
  withIds,
  sortsOf,
  hostOf,
  slug,
  clean,
  cleanHeading,
}
