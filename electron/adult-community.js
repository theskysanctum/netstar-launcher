'use strict'

// Community lists of adult and gambling names, kept as a just-in-case layer behind the shelf's own
// list.
//
// The shelf only knows the sites and games NetStar Shell lists. Someone can reach an adult site that is
// not in the catalog at all, and gambling is held to the same rule: a betting or casino site belongs
// behind the PIN. So two community lists ship beside the catalog. Both are Steven Black's hosts
// files, names only, taken as snapshots at build time rather than fetched at start (a start that
// waits on the network is slow, and fails with no network).
//
//   adult    https://github.com/StevenBlack/hosts  (alternates/porn-only/hosts)
//            taken 12 December 2026, 76,837 names
//   gambling https://github.com/StevenBlack/hosts  (alternates/gambling-only/hosts)
//            taken 12 December 2026, 6,753 names
//
// To refresh, replace the file with a new snapshot: one name per line, sorted.

const fs = require('node:fs')
const path = require('node:path')

const FILES = [
  path.join(__dirname, 'data', 'adult-community.txt'),
  path.join(__dirname, 'data', 'gambling-community.txt'),
]

// Names the community lists catch that are not adult or gambling, and that NetStar Shell offers as
// general sites elsewhere in the launcher. Blocking them would be a surprise, so they stay open
// while the shelf is shut, the same way Newgrounds is left open on the shelf's own list.
const ALLOW = new Set(['theindex.moe', 'kawaiifu.com', 'limetorrents.lol'])

function allowed(name) {
  for (const keep of ALLOW) if (name === keep || name.endsWith(`.${keep}`)) return true
  return false
}

let cached = null

/** The names in both lists, read once. A missing file leaves the block with the rest. */
function names() {
  if (cached) return cached
  const found = new Set()
  for (const file of FILES) {
    try {
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        const name = line.trim().toLowerCase()
        if (name && !allowed(name)) found.add(name)
      }
    } catch {
      // a list missing on disk: the others still stand
    }
  }
  cached = found
  return cached
}

module.exports = { names, ALLOW, filePath: FILES }
