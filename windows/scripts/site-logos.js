'use strict'

// Hunts a high-resolution logo for every site: one 128-pixel picture or better, PNG or SVG, kept as a
// file named after the site's host in the site-icons folder.
//
//   node scripts/site-logos.js [--audit dist/site-audit.json] [--dir <folder>] [--concurrency 6]
//                              [--min 128] [--timeout 8000]
//
// Sources, in order:
//   1. Clearbit's logo service — a 512-pixel logo for most sites with one.
//   2. Icon Horse — the best icon a site serves, whatever its size.
//   3. The site's own page: its apple-touch-icon and its largest declared icon.
//   4. /apple-touch-icon.png at the site's front page.
//   5. Google's favicon service at 256 pixels, which is the last resort.
//
// A file already at or above --min is left alone, so a second run costs only the sites that still
// need one, and the folder can be rebuilt at any time.

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')

const BROWSER_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  accept: 'image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.9,*/*;q=0.8',
}
const EXTENSIONS = {
  'image/png': '.png',
  'image/svg+xml': '.svg',
  'image/webp': '.webp',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
}
const MAX_BYTES = 2 * 1024 * 1024

function argument(name, fallback) {
  const at = process.argv.indexOf(`--${name}`)
  if (at < 0 || at + 1 >= process.argv.length) return fallback
  return process.argv[at + 1]
}

const auditFile = path.resolve(argument('audit', path.join(__dirname, '..', 'dist', 'site-audit.json')))
const folder = path.resolve(argument('dir', path.join(process.env.APPDATA || '', 'netstar-shell', 'site-icons')))
const concurrency = Math.max(1, Number(argument('concurrency', 6)) || 6)
const minSide = Math.max(48, Number(argument('min', 128)) || 128)
const timeout = Math.max(2000, Number(argument('timeout', 8000)) || 8000)

// The width and height an icon file declares, from its own header. Null when the format is not read
// here, and the icon is kept on that account.
function sizeOf(buffer, type) {
  if (String(type).includes('svg')) return 1024
  if (buffer.length < 24) return null
  if (buffer[0] === 0x89 && buffer.toString('ascii', 1, 4) === 'PNG') {
    return Math.max(buffer.readUInt32BE(16), buffer.readUInt32BE(20))
  }
  if (buffer.toString('ascii', 0, 3) === 'GIF') return Math.max(buffer.readUInt16LE(6), buffer.readUInt16LE(8))
  if (buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1 && buffer[3] === 0) {
    let best = 0
    const count = buffer.readUInt16LE(4)
    for (let index = 0; index < count; index += 1) {
      const at = 6 + index * 16
      if (at + 2 > buffer.length) break
      best = Math.max(best, buffer[at] === 0 ? 256 : buffer[at], buffer[at + 1] === 0 ? 256 : buffer[at + 1])
    }
    return best || null
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let at = 2
    while (at + 9 < buffer.length) {
      if (buffer[at] !== 0xff) {
        at += 1
        continue
      }
      const marker = buffer[at + 1]
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        at += 2
        continue
      }
      const length = buffer.readUInt16BE(at + 2)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return Math.max(buffer.readUInt16BE(at + 5), buffer.readUInt16BE(at + 7))
      }
      at += 2 + length
    }
  }
  return null
}

async function fetchImage(url) {
  try {
    const response = await fetch(url, { redirect: 'follow', headers: BROWSER_HEADERS, signal: AbortSignal.timeout(timeout) })
    if (!response || !response.ok) return null
    const type = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!type.startsWith('image/')) return null
    const buffer = Buffer.from(await response.arrayBuffer())
    if (!buffer.length || buffer.length > MAX_BYTES) return null
    return { buffer, type }
  } catch {
    return null
  }
}

// The icons a page declares, largest first: an apple-touch-icon is usually 180 points, a "sizes" list
// names its own, and a vector icon is sharp at any size.
async function declaredIcons(host) {
  let html = ''
  try {
    const response = await fetch(`https://${host}/`, { redirect: 'follow', headers: { ...BROWSER_HEADERS, accept: 'text/html' }, signal: AbortSignal.timeout(timeout) })
    if (!response || !response.ok) return []
    const type = String(response.headers.get('content-type') || '').toLowerCase()
    if (type && !type.includes('html')) return []
    html = (await response.text()).slice(0, 400 * 1024)
  } catch {
    return []
  }
  const found = []
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const rel = (tag.match(/\brel\s*=\s*["']?([^"'>]+)["']?/i) || [])[1] || ''
    if (!/\bicon\b/i.test(rel) && !/apple-touch-icon/i.test(rel)) continue
    const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1]
    if (!href) continue
    let score = 0
    if (/apple-touch-icon/i.test(rel)) score += 1000
    const sizes = (tag.match(/\bsizes\s*=\s*["']?([^"'>]+)["']?/i) || [])[1] || ''
    for (const one of sizes.split(/\s+/)) {
      const match = /^(\d+)x(\d+)$/i.exec(one)
      if (match) score = Math.max(score, Number(match[1]))
    }
    if (/\.svg(?:[?#]|$)/i.test(href)) score += 500
    if (/mask-icon/i.test(rel)) score -= 2000
    try {
      found.push({ url: new URL(href, `https://${host}/`).toString(), score })
    } catch {
      // a link that does not resolve is not an icon
    }
  }
  return found.sort((one, two) => two.score - one.score).slice(0, 6).map((one) => one.url)
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

// The best picture for one host, and where it came from.
async function hunt(host) {
  const sources = [
    [`https://logo.clearbit.com/${encodeURIComponent(host)}?size=512`, 'clearbit'],
    [`https://icon.horse/icon/${encodeURIComponent(host)}`, 'iconhorse'],
  ]
  for (const [url, name] of sources) {
    const picture = await fetchImage(url)
    if (!picture) continue
    const side = sizeOf(picture.buffer, picture.type)
    if (side === null || side >= minSide) return { ...picture, side: side || 0, source: name }
  }
  for (const url of await declaredIcons(host)) {
    const picture = await fetchImage(url)
    if (!picture) continue
    const side = sizeOf(picture.buffer, picture.type)
    if (side === null || side >= minSide) return { ...picture, side: side || 0, source: 'page' }
  }
  for (const name of ['apple-touch-icon.png', 'apple-touch-icon-precomposed.png']) {
    const picture = await fetchImage(`https://${host}/${name}`)
    if (!picture) continue
    const side = sizeOf(picture.buffer, picture.type)
    if (side === null || side >= minSide) return { ...picture, side: side || 0, source: 'apple' }
  }
  const google = await fetchImage(`https://www.google.com/s2/favicons?sz=256&domain=${encodeURIComponent(host)}`)
  if (google) {
    const side = sizeOf(google.buffer, google.type)
    if (side === null || side >= minSide) return { ...google, side: side || 0, source: 'google' }
  }
  return null
}

// What the folder already holds for a host, if anything, with its size.
function existing(host) {
  for (const extension of Object.values(EXTENSIONS)) {
    const file = path.join(folder, `${host}${extension}`)
    try {
      const buffer = fs.readFileSync(file)
      const type = Object.keys(EXTENSIONS).find((one) => EXTENSIONS[one] === extension)
      return { file, side: sizeOf(buffer, type) || 0 }
    } catch {
      // try the next extension
    }
  }
  return null
}

async function keep(host, picture) {
  const extension = EXTENSIONS[picture.type] || '.png'
  const target = path.join(folder, `${host}${extension}`)
  await fsp.mkdir(folder, { recursive: true })
  await fsp.writeFile(target, picture.buffer)
  // One file per host: a smaller copy in another format would be read first on some runs.
  for (const other of Object.values(EXTENSIONS)) {
    if (other === extension) continue
    await fsp.rm(path.join(folder, `${host}${other}`), { force: true })
  }
  return target
}

async function main() {
  let audit = null
  try {
    audit = JSON.parse(fs.readFileSync(auditFile, 'utf8'))
  } catch (error) {
    console.error(`cannot read ${auditFile}: ${error.message}`)
    process.exit(1)
  }
  const hosts = []
  for (const site of audit.sites || []) {
    if (site.verdict === 'dead') continue
    const host = hostOf(site.alt || site.url)
    if (host && !hosts.includes(host)) hosts.push(host)
  }
  console.log(`hosts to hunt: ${hosts.length}, folder: ${folder}`)
  const summary = { hosts: hosts.length, already: 0, upgraded: 0, found: 0, none: 0, bySource: {} }
  let done = 0
  let next = 0
  async function run() {
    while (true) {
      const index = next
      next += 1
      if (index >= hosts.length) return
      const host = hosts[index]
      try {
        const had = existing(host)
        if (had && had.side >= minSide) {
          summary.already += 1
        } else {
          const picture = await hunt(host)
          if (!picture) {
            summary.none += 1
          } else {
            await keep(host, picture)
            summary.found += 1
            if (had) summary.upgraded += 1
            summary.bySource[picture.source] = (summary.bySource[picture.source] || 0) + 1
          }
        }
      } catch {
        summary.none += 1
      }
      done += 1
      if (done % 25 === 0) console.log(`${done}/${hosts.length} hunted`)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, hosts.length) }, run))
  console.log(JSON.stringify(summary))
}

main().catch((error) => {
  console.error(`failed: ${error.message}`)
  process.exit(1)
})
