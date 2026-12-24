'use strict'

// Builds the site-icons bundle from the icons the launcher has already fetched.
//
//   node scripts/build-site-icons.js [--from <cache.json>] [--out <folder>]
//
// Each icon becomes a file named after its host: `music.youtube.com.png`, `open.spotify.com.ico`.
// The folder is what `site-icons.zip` holds, and that zip is the release asset the launcher pulls
// down on its first launch (see electron/site-icons.js).
//
// The cache is the launcher's own favicon-cache.json. Run the launcher once with the icon worker
// finished first, so every site has had its icon fetched, then run this. Icons under 48 pixels are
// left out: the letter tile is sharper than a stretched 16-pixel favicon.

const fs = require('node:fs')
const path = require('node:path')

const MIN_SIDE = 48

function argument(name, fallback) {
  const at = process.argv.indexOf(`--${name}`)
  if (at < 0 || at + 1 >= process.argv.length) return fallback
  return process.argv[at + 1]
}

const cacheFile = argument('from', path.join(process.env.APPDATA || '', 'netstar-shell', 'favicon-cache.json'))
const outDir = argument('out', path.join(__dirname, '..', 'dist', 'site-icons'))

// The width and height an icon file declares, read from its own header, so a small one can be left
// out. Null means the format is not read here, and the icon is kept.
function sizeOf(buffer, type) {
  if (type.includes('svg')) return MIN_SIDE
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

const EXTENSIONS = { 'image/png': '.png', 'image/svg+xml': '.svg', 'image/webp': '.webp', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/x-icon': '.ico', 'image/vnd.microsoft.icon': '.ico' }

function main() {
  let data = null
  try {
    data = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
  } catch (error) {
    console.error(`cannot read ${cacheFile}: ${error.message}`)
    process.exit(1)
  }
  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(outDir, { recursive: true })
  let written = 0
  let skippedSmall = 0
  let skippedFormat = 0
  let bytes = 0
  for (const [origin, value] of Object.entries(data)) {
    const icon = typeof value === 'string' ? value : (value && value.icon) || ''
    const match = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(icon)
    if (!match) continue
    const type = match[1].toLowerCase()
    const extension = EXTENSIONS[type]
    if (!extension) {
      skippedFormat += 1
      continue
    }
    let buffer = null
    try {
      buffer = match[2] ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]), 'utf8')
    } catch {
      skippedFormat += 1
      continue
    }
    const side = sizeOf(buffer, type)
    if (side !== null && side < MIN_SIDE) {
      skippedSmall += 1
      continue
    }
    let host = ''
    try {
      host = new URL(origin).hostname.toLowerCase()
    } catch {
      continue
    }
    if (!host) continue
    const file = path.join(outDir, `${host}${extension}`)
    fs.writeFileSync(file, buffer)
    bytes += buffer.length
    written += 1
  }
  console.log(`wrote ${written} icons, ${(bytes / 1048576).toFixed(1)} MB into ${outDir}`)
  console.log(`left out: ${skippedSmall} under ${MIN_SIDE} pixels, ${skippedFormat} of a format not used here`)
}

main()
