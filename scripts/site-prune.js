'use strict'

// Applies the audit (scripts/site-audit.js) to the site lists.
//
//   node scripts/site-prune.js [--audit dist/site-audit.json] [--dry]
//
// Two things happen to each list:
//   - a site whose type is download-only is dropped, since it does not belong on the shelves;
//   - a site that answered nowhere is dropped, and one that answered at another address of its own
//     is given that address.
// Rows are one per line, so the files stay readable and a diff shows only the rows that changed.

const fs = require('node:fs')
const path = require('node:path')

const DOWNLOAD_TYPES = new Set(['download-sites', 'genre-specific-ripping', 'downloading', 'pdf-search'])
const SITE_LISTS = ['fmhy-sites.js', 'index-sites.js', 'megathread-sites.js', 'shopping-sites.js', 'xrated-sites.js']
const GAME_LISTS = ['webgames-sites.js', 'adultgames-sites.js']
// --games applies an audit of the browser games to their own lists.
const games = process.argv.includes('--games')
const LISTS = games ? GAME_LISTS : SITE_LISTS

function argument(name, fallback) {
  const at = process.argv.indexOf(`--${name}`)
  if (at < 0 || at + 1 >= process.argv.length) return fallback
  return process.argv[at + 1]
}

const auditFile = path.resolve(
  argument('audit', path.join(__dirname, '..', 'dist', games ? 'webgames-audit.json' : 'site-audit.json')),
)
const dry = process.argv.includes('--dry')

function main() {
  let audit = null
  try {
    audit = JSON.parse(fs.readFileSync(auditFile, 'utf8'))
  } catch (error) {
    console.error(`cannot read ${auditFile}: ${error.message}`)
    process.exit(1)
  }
  const byId = new Map()
  for (const site of audit.sites || []) byId.set(site.id, site)

  let droppedType = 0
  let droppedDead = 0
  let moved = 0
  for (const name of LISTS) {
    const file = path.join(__dirname, '..', 'electron', name)
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    const out = []
    for (const line of lines) {
      const id = (line.match(/^\s*\{ id: '([^']+)'/) || [])[1]
      if (!id) {
        out.push(line)
        continue
      }
      const site = byId.get(id)
      const type = (line.match(/\btype: '([^']+)'/) || [])[1] || ''
      if (DOWNLOAD_TYPES.has(type.toLowerCase())) {
        droppedType += 1
        continue
      }
      if (site && site.verdict === 'dead') {
        droppedDead += 1
        continue
      }
      if (site && site.verdict === 'ok' && site.alt) {
        const replaced = line.replace(/(\burl: ')([^']+)(')/, (whole, before, url, after) => {
          if (url === site.alt) return whole
          return `${before}${site.alt}${after}`
        })
        if (replaced !== line) moved += 1
        out.push(replaced)
        continue
      }
      out.push(line)
    }
    if (!dry) fs.writeFileSync(file, out.join('\n'))
    console.log(`${name}: ${lines.length} lines -> ${out.length}`)
  }
  console.log(`dropped ${droppedType} download-only, ${droppedDead} dead; ${moved} addresses moved${dry ? ' (dry run)' : ''}`)
}

main()
