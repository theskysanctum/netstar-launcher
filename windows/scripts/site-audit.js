'use strict'

// Checks that every site in the shelves answers, tries an alternate address when its own does not,
// and reports the sites that answer nowhere. It also leaves the download-only types out, since those
// are not part of the shelves any more.
//
//   node scripts/site-audit.js [--out dist/site-audit.json] [--concurrency 8] [--timeout 9000]
//
// One result per site: `ok` (it answered), `blocked` (a bot check or a paid wall answered instead, so
// a browser may still open it — kept), or `dead` (nothing answered, not even an alternate — dropped).
// A site whose alternate works keeps the alternate's address as `alt`.

const fs = require('node:fs')
const path = require('node:path')

const DOWNLOAD_TYPES = new Set(['download-sites', 'genre-specific-ripping', 'downloading', 'pdf-search'])
const BROWSER_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'en-GB,en;q=0.9',
}

function argument(name, fallback) {
  const at = process.argv.indexOf(`--${name}`)
  if (at < 0 || at + 1 >= process.argv.length) return fallback
  return process.argv[at + 1]
}

// --games audits the browser games instead of the site shelves. They are the same question — does
// the address answer, and is there another address of its own that does — over a different list.
const games = process.argv.includes('--games')
const outFile = path.resolve(
  argument('out', path.join(__dirname, '..', 'dist', games ? 'webgames-audit.json' : 'site-audit.json')),
)
const concurrency = Math.max(1, Number(argument('concurrency', 16)) || 16)
const timeout = Math.max(1000, Number(argument('timeout', 4500)) || 4500)

// Every shipped shelf, in the order the launcher lists them.
function shelves() {
  if (games) return require('../electron/webgames-sites').map((entry) => ({ ...entry, section: 'webgames' }))
  const sites = []
  const fmhy = require('../electron/fmhy-sites').sites
  const index = require('../electron/index-sites')
  const megathread = require('../electron/megathread-sites')
  const shopping = require('../electron/shopping-sites')
  const xrated = require('../electron/xrated-sites')
  const add = (list, section) => {
    for (const entry of list) sites.push({ ...entry, section })
  }
  add(fmhy, 'fmhy')
  add(index, 'index')
  add(megathread, 'megathread')
  add(shopping, 'shopping')
  add(xrated, 'xrated')
  return sites
}

// The addresses worth trying for one site: its own first, then the same host with or without "www.",
// then the site's front page for a deep link that has moved. Short on purpose — every address that
// is not there costs its timeout, and most sites answer or fail on the first one.
function variants(url) {
  const tried = []
  const push = (value) => {
    const address = String(value || '').trim()
    if (address && !tried.includes(address)) tried.push(address)
  }
  let parsed = null
  try {
    parsed = new URL(url)
  } catch {
    return tried
  }
  push(parsed.toString())
  const host = parsed.hostname.toLowerCase()
  const other = host.startsWith('www.') ? host.slice(4) : `www.${host}`
  const swapped = new URL(parsed.toString())
  swapped.hostname = other
  push(swapped.toString())
  const front = new URL(parsed.toString())
  front.pathname = '/'
  front.search = ''
  front.hash = ''
  push(front.toString())
  const plain = new URL(parsed.toString())
  plain.protocol = 'http:'
  push(plain.toString())
  return tried
}

function blocked(status) {
  return status === 401 || status === 403 || status === 405 || status === 429 || status === 451 || status === 503
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

// A host without "www.", so a redirect that only adds it is the same site.
function bareHost(host) {
  return String(host || '').replace(/^www\./, '')
}

async function ask(url) {
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(timeout),
    })
    // The address the page finally came from is what a tile should open.
    const at = response.url || url
    // A page that answers from another site is not this site: a network filter (this one answers
    // from blocked.eero.com), a parking page or a bot wall. The site is kept as it is.
    if (bareHost(hostOf(at)) !== bareHost(hostOf(url))) {
      try {
        await response.body?.cancel()
      } catch {
        // as below
      }
      return { status: 'blocked', at: url, code: response.status }
    }
    if (response.ok) {
      try {
        await response.body?.cancel()
      } catch {
        // the body is not needed; a server that will not close it is not a failure
      }
      return { status: 'ok', at, code: response.status }
    }
    try {
      await response.body?.cancel()
    } catch {
      // as above
    }
    return { status: blocked(response.status) ? 'blocked' : 'dead', at, code: response.status }
  } catch (error) {
    return { status: 'dead', at: url, code: 0, note: error && error.name ? error.name : 'error' }
  }
}

async function auditOne(site) {
  const tried = variants(site.url)
  let blockedAt = ''
  let blockedCode = 0
  for (const [index, url] of tried.entries()) {
    const result = await ask(url)
    if (result.status === 'ok') {
      // Only an address this audit tried itself is kept as the alternate. A redirect of the site's own
      // address often lands on a login or a bot check ("…/verify"), which is not a link to put on a
      // tile, so the site keeps the address it has.
      return { ...site, verdict: 'ok', alt: index > 0 ? url : '', code: result.code }
    }
    if (result.status === 'blocked') {
      // A bot check on the site's own address is not a dead site: it is kept, and no alternate is
      // hunted for, since the site itself is behind the wall.
      if (index === 0) return { ...site, verdict: 'blocked', alt: '', code: result.code }
      if (!blockedAt) {
        blockedAt = url
        blockedCode = result.code
      }
    }
  }
  if (blockedAt) return { ...site, verdict: 'blocked', alt: '', code: blockedCode }
  return { ...site, verdict: 'dead', alt: '', code: 0 }
}

async function pool(items, worker, size) {
  const results = new Array(items.length)
  let next = 0
  let done = 0
  async function run() {
    while (true) {
      const index = next
      next += 1
      if (index >= items.length) return
      results[index] = await worker(items[index])
      done += 1
      if (done % 25 === 0) console.log(`${done}/${items.length} checked`)
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run))
  return results
}

async function main() {
  const all = shelves()
  const kept = []
  const downloadOnly = []
  for (const site of all) {
    if (DOWNLOAD_TYPES.has(String(site.type || '').toLowerCase())) downloadOnly.push(site)
    else kept.push(site)
  }
  console.log(`sites: ${all.length}, download-only left out: ${downloadOnly.length}, to check: ${kept.length}`)
  const checked = await pool(kept, auditOne, concurrency)
  const summary = { total: all.length, downloadOnly: downloadOnly.length, checked: checked.length, ok: 0, blocked: 0, dead: 0, moved: 0 }
  for (const site of checked) {
    summary[site.verdict] += 1
    if (site.verdict === 'ok' && site.alt) summary.moved += 1
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, JSON.stringify({ checkedAt: new Date().toISOString(), summary, sites: checked }, null, 2))
  console.log(JSON.stringify(summary))
  console.log(`written: ${outFile}`)
  for (const site of checked.filter((one) => one.verdict === 'dead')) console.log(`dead  ${site.id}  ${site.url}`)
}

main().catch((error) => {
  console.error(`failed: ${error.message}`)
  process.exit(1)
})
