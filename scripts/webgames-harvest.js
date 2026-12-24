'use strict'

// The browser games catalogued by FMHY (https://fmhy.net/), rebuilt from its gaming page. FMHY files
// them by genre, and those genres are the Games tab's own categories, so each section becomes the
// category its sites are drawn under on the Web chip. electron/webgames-sites.js is the output,
// checked in so a launcher build never touches the network and the list can be read in a diff.
//
//   node scripts/webgames-harvest.js            rewrite electron/webgames-sites.js
//   node scripts/webgames-harvest.js --dry-run  fetch and report, write nothing
//
// The eighteen genre sections under "► Browser Games" are read, and so is the list above them: the
// one-off games that have no genre heading to file them under. Each of those is filed by hand in
// ONE_OFFS below, from the line FMHY gives it, so none of them is left to pile up in Other; a game
// that is not named there is counted out in the report instead of being filed by guess. FMHY's
// clients, tools and wikis are dropped where they link to a repository, a guide or a chat, and so are
// the "2", "3" and "Alt" shortcuts it puts beside a site.
//
// A harvest that comes back far too small is an error rather than a rewrite, so a bad afternoon
// upstream cannot empty the shelf.

const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const target = path.join(root, 'electron', 'webgames-sites.js')
const shippedFile = path.join(root, 'electron', 'gaming.js')
const source = 'https://raw.githubusercontent.com/fmhy/edit/main/docs/gaming.md'
const dryRun = process.argv.includes('--dry-run')
// Below this the harvest is treated as broken rather than thin: the page has never listed this few.
const MINIMUM = 250

// FMHY's section heading, and the Games tab category its sites are filed under. The categories are the
// ones electron/games.js and the Games strip already draw; a heading missing from here is reported
// rather than folded into Other.
const SECTIONS = {
  'Multi-Game Sites': 'arcade',
  'Indie Browser Games': 'arcade',
  'Unblocked Games': 'arcade',
  'Party / Multiplayer': 'tabletop',
  'Browser Minecraft': 'sandbox',
  'Text Adventures': 'adventure',
  Shooter: 'shooter',
  Platformer: 'platformer',
  'Racing / Driving': 'sports',
  Simulation: 'simulation',
  RPGs: 'rpg',
  Strategy: 'strategy',
  'Incremental / Idle': 'idle',
  'Trivia / Guessing': 'trivia',
  Rhythm: 'rhythm',
  Tetris: 'puzzle',
  'Pokémon': 'rpg',
  GeoGuessr: 'puzzle',
}

// The games listed above FMHY's first genre heading, which carry a description but no genre. Each is
// filed here by the sort of game it is, read off FMHY's own line for it: a crafting game is a puzzle,
// a Mario fangame is a platformer, a virtual pet is a life sim. The block that is a rentry paste or a
// repository is not here: those are dropped as pages rather than sites, before this map is asked.
const ONE_OFFS = {
  'allchemy.io': 'puzzle',
  'littlealchemy.com': 'puzzle',
  'littlealchemy2.com': 'puzzle',
  'neal.fun': 'puzzle',
  'worldsbiggestpacman.com': 'arcade',
  'marbleblast.vaniverse.io': 'arcade',
  'marbleblastultra.randomityguy.me': 'arcade',
  'foddy.net': 'physics',
  'smbgames.be': 'platformer',
  'smwgames.com': 'platformer',
  'levelsharesquare.com': 'platformer',
  'jellymar.io': 'platformer',
  'txori.com': 'fighting',
  'ctrhome.github.io': 'puzzle',
  'play.cplegacy.com': 'mmo',
  'cpjourney.net': 'mmo',
  'maddymakesgamesinc.itch.io': 'platformer',
  'snek-vunderkind.vercel.app': 'sports',
  'pinball.alula.me': 'arcade',
  'playanypage.com': 'casual',
  'kickassapp.com': 'casual',
  'googlesnakemods.com': 'arcade',
  'fluppy.pages.dev': 'arcade',
  'playsnake.org': 'arcade',
  'onemotion.com': 'arcade',
  'laingame.net': 'adventure',
  'woe-industries.itch.io': 'adventure',
  'dbohdan.github.io': 'retro',
  'hotfix.fun': 'arcade',
  'the-circle.app': 'arcade',
  'polkadotgame.com': 'arcade',
  'launchball.sciencemuseum.org.uk': 'puzzle',
  'sumikiri.vercel.app': 'hack-and-slash',
  'hyperspace-wizard.itch.io': 'arcade',
  'ehmorris.com': 'physics',
  'haldane4.denisbondare.com': 'horror',
  'dinoswords.gg': 'arcade',
  'rooms.xyz': 'creative',
  'crazycattle3d.github.io': 'battle-royale',
  'haxball.com': 'sports',
  'minigolfle.com': 'sports',
  'penfight.xyz': 'casual',
  'mexicantrain.online': 'tabletop',
  'across-multiverse.com': 'adventure',
  'messenger.abeto.co': 'adventure',
  'starshine-legacy.starstable.com': 'adventure',
  'neopets.com': 'life-sim',
  'tamanotchi.world': 'life-sim',
  'marapets.com': 'life-sim',
  'gaiaonline.com': 'life-sim',
  'edu-games.org': 'educational',
}

// The order the categories are written in, matching the strip: the arcades first, then play styles,
// then the slower ones.
const CATEGORY_ORDER = [
  'arcade',
  'action',
  'hack-and-slash',
  'adventure',
  'shooter',
  'battle-royale',
  'fighting',
  'platformer',
  'sports',
  'simulation',
  'strategy',
  'rpg',
  'mmo',
  'sandbox',
  'tabletop',
  'life-sim',
  'puzzle',
  'physics',
  'trivia',
  'rhythm',
  'idle',
  'creative',
  'retro',
  'educational',
  'casual',
  'other',
]

// Hosts that are a conversation, a repository, a shop or a reference rather than a game to open.
const BLOCKED_HOSTS = new Set([
  'reddit.com',
  'github.com',
  'gitlab.com',
  'discord.gg',
  'discord.com',
  't.me',
  'telegram.dog',
  'rentry.co',
  'rentry.org',
  'wikipedia.org',
  'youtube.com',
  'twitter.com',
  'x.com',
  'patreon.com',
  'ko-fi.com',
  'steamcommunity.com',
  'store.steampowered.com',
  'play.google.com',
  'apps.apple.com',
  'itch.io',
  'sourceforge.net',
  'archive.org',
  'web.archive.org',
  'flashpointarchive.org',
  'f-droid.org',
])

// A link whose text is one of these is FMHY's shortcut to another address of the site beside it, not a
// site with a name of its own.
const SHORTCUT = /^(?:\d+|alt|alternate|mirror|backup|wiki|search|tv|forum|subreddit|matrix|docs|discord|github|telegram)$/i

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

// FMHY writes a zero-width space after some links so its own lists wrap the way it wants; a name is
// read without it.
function cleanName(value) {
  return value
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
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

// The web games NetStar Shell already ships, taken from the list in gaming.js: a site listed twice is one
// tile, and the shipped ones keep their hand-written category.
function shippedHosts() {
  const hosts = new Set()
  const text = fs.readFileSync(shippedFile, 'utf8')
  const list = text.slice(text.indexOf('const WEB_GAMES = ['), text.indexOf('// Where each shipped web game'))
  for (const match of list.matchAll(/url: '(https?:\/\/[^']+)'/g)) {
    const host = hostOf(match[1].replace(/\\'/g, "'"))
    if (host) hosts.add(host)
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
 * The genre sections of FMHY's gaming page: each heading with the games under it. Only the top-level
 * bullets are read — a nested one is a mirror or a note about the game above it — and the address is
 * the first one before the description, so the "/ [GitHub]" and "/ [Discord]" links after it stay out.
 */
function readSections(text) {
  const start = text.indexOf('# ► Browser Games')
  const end = text.indexOf('# ► [Gaming Tools]')
  if (start < 0 || end < start) throw new Error('the browser games section was not on the page')
  const body = text.slice(start + '# ► Browser Games'.length, end)
  // The games listed before the first genre heading are their own run, under no heading at all: the
  // section with no name. They are filed one by one from ONE_OFFS.
  const sections = [{ name: '', entries: [] }]
  let current = sections[0]
  for (const line of body.split(/\r?\n/)) {
    const heading = /^##+ ▷ (.+)$/.exec(line)
    if (heading) {
      current = { name: cleanName(heading[1].replace(/\s*\[[^\]]*\]\([^)]*\)\s*/g, '')), entries: [] }
      sections.push(current)
      continue
    }
    if (!current || !/^\* /.test(line)) continue
    const before = line.split(' - ')[0]
    for (const match of before.matchAll(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g)) {
      current.entries.push({ name: cleanName(match[1]), url: match[2] })
    }
  }
  return sections
}

function moduleText(rows) {
  // A category the order does not know is still written, after the ones it does: a row is never
  // dropped for want of a place in the list.
  const known = CATEGORY_ORDER.filter((category) => rows.some((row) => row.category === category))
  const rest = [...new Set(rows.map((row) => row.category))].filter((category) => !known.includes(category)).sort()
  const used = [...known, ...rest]
  const label = {
    arcade: 'Arcade — the portals and the arcades',
    action: 'Action',
    'hack-and-slash': 'Hack & Slash',
    adventure: 'Adventure — the text adventures',
    shooter: 'Shooter',
    'battle-royale': 'Battle Royale',
    fighting: 'Fighting',
    platformer: 'Platformer',
    sports: 'Sports & Racing',
    simulation: 'Simulation',
    strategy: 'Strategy',
    rpg: 'RPG',
    mmo: 'MMO',
    sandbox: 'Sandbox — the browser Minecraft servers',
    tabletop: 'Party & Tabletop',
    'life-sim': 'Life Sim — the virtual pets',
    puzzle: 'Puzzle — Tetris and the guessing games',
    physics: 'Physics',
    trivia: 'Trivia & Guessing',
    rhythm: 'Rhythm',
    idle: 'Idle & Clicker',
    creative: 'Art & Creative',
    retro: 'Retro',
    educational: 'Educational',
    casual: 'Casual',
    other: 'Other',
  }
  const lines = []
  for (const category of used) {
    const group = rows.filter((row) => row.category === category)
    lines.push('  // ' + (label[category] || category) + ' — ' + group.length)
    for (const row of group) {
      lines.push(
        '  { id: ' +
          stringLiteral(row.id) +
          ', name: ' +
          stringLiteral(row.name) +
          ', url: ' +
          stringLiteral(row.url) +
          ', category: ' +
          stringLiteral(row.category) +
          ' },',
      )
    }
  }
  const perCategory = used.map((category) => category + ' ' + rows.filter((row) => row.category === category).length).join(', ')
  return [
    "'use strict'",
    '',
    '// The browser games catalogued by FMHY (https://fmhy.net/), taken from its gaming page, where they',
    '// are already filed by genre. Each genre is one of the Games tab\'s categories, so these games are',
    '// drawn on the Web chip beside the ones NetStar Shell ships.',
    '//',
    '// The eighteen genre sections under "► Browser Games" were read, and so were the one-off games',
    '// listed above the first genre heading: those are filed by hand, from the line FMHY gives each one,',
    '// so a crafting game is a puzzle and a virtual pet is a life sim. FMHY\'s clients, wikis, chats and',
    '// repositories are left out, as are the "2", "3" and "Alt" shortcuts it puts beside a site.',
    '//',
    '// Every id is prefixed wg- so these can be told apart from the shipped games, and nothing here is',
    '// fetched at build time: the list is the harvest, checked into the repo.',
    '//',
    '// Regenerate with npm run webgames (scripts/webgames-harvest.js). Edits made here by hand are lost',
    '// to it.',
    '//',
    '// ' + rows.length + ' games: ' + perCategory + '.',
    '',
    'module.exports = [',
    ...lines,
    ']',
    '',
  ].join('\n')
}

async function main() {
  const response = await fetch(source)
  if (!response.ok) throw new Error('the gaming page came back ' + response.status)
  const sections = readSections(await response.text())

  const shipped = shippedHosts()
  const hosts = new Set()
  const ids = new Set()
  const rows = []
  const found = new Set()
  let unknownSection = 0
  let oneOffIn = 0
  let oneOffOut = 0
  let shortcutOut = 0
  let blockedOut = 0
  let shippedOut = 0
  let unreadableOut = 0

  for (const section of sections) {
    const oneOff = !section.name
    const category = oneOff ? '' : SECTIONS[section.name]
    if (!oneOff && !category) {
      unknownSection += section.entries.length
      continue
    }
    if (!oneOff) found.add(section.name)
    for (const entry of section.entries) {
      if (SHORTCUT.test(entry.name)) {
        shortcutOut += 1
        continue
      }
      const url = tidyUrl(entry.url)
      const host = hostOf(url)
      if (!url || !host) {
        unreadableOut += 1
        continue
      }
      if (BLOCKED_HOSTS.has(host)) {
        blockedOut += 1
        continue
      }
      if (shipped.has(host) || hosts.has(host)) {
        shippedOut += 1
        continue
      }
      // A one-off game is filed by hand; one that is not named in ONE_OFFS is counted so it shows up in
      // the report rather than sitting in Other with nothing said about it.
      const filed = oneOff ? ONE_OFFS[host] || 'other' : category
      if (oneOff) oneOffIn += 1
      if (oneOff && filed === 'other') oneOffOut += 1
      hosts.add(host)
      let id = 'wg-' + slug(host)
      let n = 2
      while (ids.has(id)) id = 'wg-' + slug(host) + '-' + n++
      ids.add(id)
      rows.push({ id, name: entry.name, url, category: filed })
    }
  }

  if (rows.length < MINIMUM) {
    throw new Error('only ' + rows.length + ' games came back; refusing to rewrite the list')
  }

  const missing = Object.keys(SECTIONS).filter((name) => !found.has(name))
  const perCategory = rows.reduce((counts, row) => {
    counts[row.category] = (counts[row.category] || 0) + 1
    return counts
  }, {})
  const before = new Map(previousRows().map((row) => [row.id, row]))
  const after = new Map(rows.map((row) => [row.id, row]))
  const fresh = [...after.values()].filter((row) => !before.has(row.id))
  const gone = [...before.values()].filter((row) => !after.has(row.id))
  console.log('harvested ' + rows.length + ' web games from FMHY: ' + JSON.stringify(perCategory))
  console.log(
    'left out: ' +
      shippedOut +
      ' NetStar Shell already ships, ' +
      blockedOut +
      ' repositories, shops or chats, ' +
      shortcutOut +
      ' shortcut links, ' +
      unreadableOut +
      ' unreadable',
  )
  console.log('new since the file: ' + fresh.length + (fresh.length ? ' (' + fresh.slice(0, 5).map((row) => row.name).join(', ') + ')' : ''))
  console.log('gone since the file: ' + gone.length + (gone.length ? ' (' + gone.slice(0, 5).map((row) => row.name).join(', ') + ')' : ''))
  console.log('one-off games filed by hand: ' + oneOffIn + (oneOffOut ? ', ' + oneOffOut + ' left in Other' : ', none left in Other'))
  if (missing.length) console.log('sections not found, their games are gone with them: ' + missing.join(', '))
  if (unknownSection) console.log('games under a heading with no category: ' + unknownSection)

  if (dryRun) {
    console.log('dry run: electron/webgames-sites.js not written.')
    return
  }
  fs.writeFileSync(target, moduleText(rows))
  console.log('wrote ' + path.relative(root, target))
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
