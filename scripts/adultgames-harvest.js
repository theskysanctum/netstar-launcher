'use strict'

// The adult game sites catalogued by Best Porn Games (https://bestporngames.com/), rebuilt from the
// pages it files them under. The page is a Next.js app: its front page gives the sections it files
// its sites under, and each section's own page carries that section's whole list — a name, a slug and
// the address each tile opens — in one __NEXT_DATA__ payload, so nothing is scraped off the rendered
// page. electron/adultgames-sites.js is the output, checked in so a launcher build never touches the
// network and the list can be read in a diff.
//
//   node scripts/adultgames-harvest.js            rewrite electron/adultgames-sites.js
//   node scripts/adultgames-harvest.js --dry-run  fetch and report, write nothing
//
// One site is one tile: a site filed under six sections is still one entry, kept by its slug, and
// the section it is listed first under is the one it is drawn under. The sites NetStar Shell already has
// a tile for are dropped — Nutaku and the rest of the shops, F95zone and the rest of the shelf,
// Gamcore on Entertainment — because the chip that is open is where those are found. A post with no
// outside address keeps Best Porn Games' own page for it.
//
// The section list is the one the site has always had, so a front page that ships fewer cards on a
// given day cannot shrink the shelf; a section the page adds is picked up from it, and a section it
// drops is reported rather than silently forgotten. A harvest that comes back far too small is an
// error rather than a rewrite.

const fs = require('node:fs')
const path = require('node:path')
const siteCounts = require('./site-counts')

const root = path.join(__dirname, '..')
const target = path.join(root, 'electron', 'adultgames-sites.js')
const source = 'https://bestporngames.com/'
const origin = 'https://bestporngames.com'
const dryRun = process.argv.includes('--dry-run')
// Below this the harvest is treated as broken rather than thin: the pages have never listed this few.
const MINIMUM = 400
const BATCH = 4
const AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

// The sections the page files its sites under, in the order it shows them. They do not run out, so
// they are kept here rather than read off the front page, which ships only the first few cards on a
// given day. electron/gaming.js draws the tiles under the category names here.
const SECTIONS = {
  'best-porn-games-2024': 'other',
  'free-porn-games': 'arcade',
  'mobile-porn-games': 'casual',
  'free-online-sex-games': 'arcade',
  'download-porn-games': 'other',
  'furry-porn-games': 'other',
  '3d-porn-games': 'simulation',
  'rpg-porn-games': 'rpg',
  'visual-novel-porn-games': 'visual-novel',
  'adult-dating-sim-games': 'life-sim',
  'incest-porn-games': 'adventure',
  'action-adventure-porn-games': 'action',
  'bdsm-games': 'other',
  'strip-games': 'casino',
  'vr-porn-games': 'other',
  'porn-mmo-games': 'mmo',
  'lesbian-porn-games': 'other',
  'fps-porn-games': 'shooter',
  'interactive-porn-games': 'other',
  'futanari-games': 'other',
  'strategy-porn-games': 'strategy',
  'platforming-porn-games': 'platformer',
  'porn-puzzle-games': 'puzzle',
  'cartoon-porn-games': 'other',
  'parody-porn-games': 'other',
  'fighting-porn-games': 'fighting',
  'text-based-porn-games': 'other',
  'porn-clicker-games': 'idle',
  'card-battle-porn-games': 'card',
  'porn-management-games': 'management',
  'simulation-porn-games': 'simulation',
  'porn-games-torrents': 'other',
  'porn-games-forums': 'other',
  'nude-mods': 'other',
  'reddit-porn-games': 'other',
  'gay-porn-games': 'other',
  'patreon-adult-games': 'other',
  'live-nsfw-gaming-streams': 'other',
  'porn-games-shops': 'other',
  'casino-porn-games': 'casino',
}

// The sites that already have a tile in the launcher, by the name the page gives them. One site is one
// tile, and the adult chip that is open is where it is found; this file is the rest of the page.
const SKIP = new Set([
  'nutaku',
  'hentai heroes',
  'f95zone',
  'lewdcorner',
  'loverslab',
  'fenoxo forums',
  'fenoxo games',
  'comdotgame',
  'lewdzone',
  'erogames',
  'games of desire',
  'im3d',
  'fapforfun',
  'lewd.ninja',
  'best porn games',
  'funny games',
  'mopoga',
  'lustnexus',
  'sexgames.cc',
  'sexgames.xxx',
  'itch.io',
  'play classic',
  'eroticgames',
  'hentai games',
  'lewdspot',
  'otome',
  'kemono games',
  'playfurrygames',
  'gamcore',
  'newgrounds',
])

// Titles whose whole subject is sex with a child character, drawn or not. NetStar Shell does not carry
// them, so the harvest leaves them out and a later run cannot put one back.
const DROP = new Set(['babysitting cream'])

// The order a game's sections are weighed in, from the one that tells the most about it to the
// catch-alls: a game listed under RPG and the 2024 list is an RPG, not Other.
const PREFER = [
  'rpg',
  'visual-novel',
  'life-sim',
  'simulation',
  'strategy',
  'action',
  'adventure',
  'shooter',
  'fighting',
  'platformer',
  'puzzle',
  'management',
  'idle',
  'card',
  'casino',
  'mmo',
  'tabletop',
  'casual',
  'arcade',
  'other',
]

function rank(category) {
  const index = PREFER.indexOf(category)
  return index < 0 ? PREFER.length : index
}

function cleanName(title) {
  return String(title || '')
    .replace(/\s+/g, ' ')
    .trim()
}

function addressOf(post) {
  const link = post.link || {}
  const url = link.enabled === false ? '' : String(link.url || '')
  if (/^https?:/i.test(url)) return url
  return `${origin}/play/${post.slug}`
}

function dataOf(html, where) {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
  if (!match) throw new Error(`${where} did not send its list with the page`)
  const page = JSON.parse(match[1]).props.pageProps
  if (page.error) throw new Error(`${where} answered ${page.error}`)
  return page.data
}

async function get(url) {
  const response = await fetch(url, {
    headers: { 'user-agent': AGENT, accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.text()
}

async function harvest() {
  const home = dataOf(await get(source), 'Best Porn Games')
  const listed = (home.categories?.[0] || []).map((category) => category.slug)
  const added = listed.filter((slug) => !SECTIONS[slug])
  const gone = Object.keys(SECTIONS).filter((slug) => !listed.includes(slug))
  const sections = [...new Set([...Object.keys(SECTIONS), ...listed])]
  if (added.length) console.log(`  sections the page added: ${added.join(', ')}`)
  if (gone.length) console.log(`  sections the front page no longer shows: ${gone.join(', ')}`)

  // The sections are read a few at a time, and a post that shows up again is the same site: the
  // first section it was listed under is kept, and no second tile is made for it.
  const posts = new Map()
  const skipped = new Set()
  const dropped = new Set()
  for (let index = 0; index < sections.length; index += BATCH) {
    const batch = sections.slice(index, index + BATCH)
    const pages = await Promise.all(
      batch.map(async (slug) => {
        try {
          return { slug, data: dataOf(await get(`${origin}/${slug}`), slug) }
        } catch (error) {
          console.log(`  ${slug}: ${error.message}`)
          return null
        }
      }),
    )
    for (const page of pages.filter(Boolean)) {
      const foundUnder = SECTIONS[page.slug] || 'other'
      for (const post of page.data.posts || []) {
        const slug = String(post?.slug || '').trim()
        const name = cleanName(post?.title)
        if (!slug || !name) continue
        if (SKIP.has(name.toLowerCase())) {
          skipped.add(name)
          continue
        }
        if (DROP.has(name.toLowerCase())) {
          dropped.add(name)
          continue
        }
        if (!posts.has(slug)) posts.set(slug, { id: `bpg-${slug}`, name, url: addressOf(post), sections: new Set() })
        posts.get(slug).sections.add(foundUnder)
      }
    }
    console.log(`  ${Math.min(index + BATCH, sections.length)}/${sections.length} sections, ${posts.size} sites`)
  }

  // A game filed under six sections is drawn under the most telling of them: the catch-all lists it
  // also sits in carry no genre, and filed there it would swell Other rather than a shelf of its own.
  const entries = [...posts.values()]
    .map((post) => ({
      id: post.id,
      name: post.name,
      url: post.url,
      category: [...post.sections].sort((a, b) => rank(a) - rank(b))[0],
      adult: true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  if (entries.length < MINIMUM) {
    throw new Error(`only ${entries.length} sites came back, under the ${MINIMUM} these pages always list`)
  }

  const previous = fs.existsSync(target) ? require(target) : []
  const before = new Map(previous.map((entry) => [entry.url, entry]))
  const after = new Set(entries.map((entry) => entry.url))
  const addedEntries = entries.filter((entry) => !before.has(entry.url))
  const removed = previous.filter((entry) => !after.has(entry.url))
  const kept = entries.length - addedEntries.length

  console.log(`Best Porn Games: ${entries.length} sites in ${sections.length} sections`)
  console.log(`  kept ${kept}, added ${addedEntries.length}, removed ${removed.length}, already shipped here ${skipped.size}`)
  if (dropped.size) console.log(`  left out on purpose: ${[...dropped].join(', ')}`)
  for (const entry of addedEntries) console.log(`  + ${entry.name} — ${entry.url}`)
  for (const entry of removed) console.log(`  - ${entry.name} — ${entry.url}`)

  if (dryRun) {
    console.log('dry run: nothing written')
    return
  }

  const body = entries
    .map((entry) => `  { id: ${quote(entry.id)}, name: ${quote(entry.name)}, url: ${quote(entry.url)}, category: ${quote(entry.category)}, adult: true },`)
    .join('\n')
  fs.writeFileSync(
    target,
    `// Generated by scripts/adultgames-harvest.js from ${source} — do not edit by hand.\n` +
      `// One entry per site the pages list, drawn on the Games tab's Adult chip with the other adult\n` +
      `// games, filed under the Games strip's own category. \`npm run adultgames\` reads the pages again\n` +
      `// and rewrites this file.\n` +
      `module.exports = [\n${body}\n]\n`,
  )
  console.log(`wrote ${path.relative(root, target)}`)
  // A new list changes the figures the README and the site print, so they are put in step here rather
  // than left for someone to remember.
  siteCounts.write(siteCounts.counts())
  console.log('docs/index.html and README.md now say the new figures.')
}

function quote(value) {
  return `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

harvest().catch((error) => {
  console.error(`harvest failed: ${error.message}`)
  process.exitCode = 1
})
