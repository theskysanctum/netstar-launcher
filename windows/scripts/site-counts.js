'use strict'

// The numbers the README prints are read from the files themselves, so nobody has to count
// rows by hand when a harvest rewrites one of them. `npm run counts` prints what each list holds and
// rewrites the README. The core test runs the same check and fails while the README is out of date,
// which is how a stale number stops before it reaches the page.
//
//   node scripts/site-counts.js           say what the README shows and what the lists hold
//   node scripts/site-counts.js --write   rewrite README.md

const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const readme = path.join(root, '..', 'README.md')

// A harvest file holds either the rows on their own or the rows with their section labels, so both
// shapes are read here the way the launcher reads them.
// The file is read from disk each time, not from the module cache: a harvest has just rewritten it in
// the same process, and the counts have to follow the new rows rather than the ones it read earlier.
function readList(file) {
  const full = path.join(root, 'electron', file)
  delete require.cache[require.resolve(full)]
  const list = require(full)
  return Array.isArray(list) ? list : list.sites || []
}

function readJson(file) {
  return require(path.join(root, file))
}

// The sites NetStar Launcher picks by hand sit in electron/apps.js, which loads Electron at the top, so the
// array is counted in its own text rather than required. Every row starts with "{ id: ".
function handPicked() {
  const source = fs.readFileSync(path.join(root, 'electron', 'apps.js'), 'utf8')
  const start = source.indexOf('const CORE_WEBSITES = [')
  const end = source.indexOf('const DEFAULT_WEB_APPS')
  if (start < 0 || end <= start) throw new Error('electron/apps.js has no CORE_WEBSITES list to count.')
  const rows = source.slice(start, end).match(/^\s*\{ id: /gm) || []
  if (rows.length < 50) throw new Error(`electron/apps.js: only ${rows.length} rows found in CORE_WEBSITES.`)
  return rows.length
}

// The adult games: the shops in electron/gaming.js that carry a stores category, the hand-listed game
// sites there that carry none, and the rows the Best Porn Games harvest wrote. That file loads
// Electron too, so its adult rows are counted in its own text; each of them says "adult: true".
function adultGames() {
  const source = fs.readFileSync(path.join(root, 'electron', 'gaming.js'), 'utf8')
  const rows = source.match(/^.*\badult: true\b.*$/gm) || []
  const shopRows = rows.filter((row) => /category: 'stores'/.test(row)).length
  const handListed = rows.length - shopRows
  const catalogued = readList('adultgames-sites.js').length
  return { shopRows, handListed, catalogued, adultGames: handListed + catalogued }
}

// Every row on the Hubs tab: the hand-picked ones and the Adult list NetStar Launcher ships, then the three
// harvests. The Adult rows are counted like the rest, since the chip draws them on the same shelves,
// and the chip draws the adult rows of every list, not only the ones NetStar Launcher wrote by hand. A kind is
// the word in a row's type, which is what a chip's Category row filters on.
function counts() {
  const hand = handPicked()
  const xrated = readList('xrated-sites.js')
  const fmhy = readList('fmhy-sites.js')
  const index = readList('index-sites.js')
  const megathread = readList('megathread-sites.js')
  const adultRows = [...xrated, ...fmhy, ...index, ...megathread].filter((row) => row.kind === 'xrated')
  const shops = readList('shopping-sites.js')
  const kids = adultGames()
  const parts = {
    netstar: hand + xrated.length,
    adult: adultRows.length,
    adultKinds: new Set(adultRows.map((row) => row.type || 'other')).size,
    fmhy: fmhy.length,
    index: index.length,
    megathread: megathread.length,
    shops: shops.length,
    shopKinds: new Set(shops.map((row) => row.type || 'other')).size,
    ...kids,
    platforms: readJson('vendor/netstar-core/data/platforms.json').platforms.length,
    cores: readJson('vendor/netstar-core/data/cores.json').cores.length,
  }
  const total = parts.netstar + parts.fmhy + parts.index + parts.megathread
  return { ...parts, total }
}

const format = (number) => number.toLocaleString('en-US')

// Every place a number is written, with the words around it left as they are. Each pattern keeps its
// old numbers in the groups listed in `groups`, so the same list reads what a page says today and what
// it should say instead.
function swaps(numbers) {
  const n = (key) => format(numbers[key])
  const total = n('total')
  const adult = n('adult')
  const kinds = n('adultKinds')
  return [
    {
      file: readme,
      from: /(\*\*Hubs\*\*: )([\d,]+)( sites NetStar Launcher ships)/,
      to: `$1${n('netstar')}$3`,
      want: n('netstar'),
    },
    {
      file: readme,
      from: /(, )([\d,]+)( from \[FMHY\])/,
      to: `$1${n('fmhy')}$3`,
      want: n('fmhy'),
    },
    {
      file: readme,
      from: /(, )([\d,]+)( from\s+\[The Index\])/,
      to: `$1${n('index')}$3`,
      want: n('index'),
    },
    {
      file: readme,
      from: /( and )([\d,]+)( from r\/Piracy's)/,
      to: `$1${n('megathread')}$3`,
      want: n('megathread'),
    },
    {
      file: readme,
      from: /(— )([\d,]+)( sites, filed)/,
      to: `$1${total}$3`,
      want: total,
    },
    {
      file: readme,
      from: /([\d,]+)( of those sites sit behind the Adult chip, in )([\d,]+)( kinds)/,
      to: (...match) => `${adult}${match[2]}${kinds}${match[4]}`,
      want: [adult, kinds],
      groups: [1, 3],
    },
    {
      // The adult games: the total, then the three groups it is made of.
      file: readme,
      from: /(and )([\d,]+)( adult games — )([\d,]+)( shop rows, )([\d,]+)( hand-listed\s+sites and )([\d,]+)( that Best Porn Games catalogues)/,
      to: (...match) =>
        `${match[1]}${n('adultGames')}${match[3]}${n('shopRows')}${match[5]}` +
        `${n('handListed')}${match[7]}${n('catalogued')}${match[9]}`,
      want: [n('adultGames'), n('shopRows'), n('handListed'), n('catalogued')],
      groups: [2, 4, 6, 8],
    },
    {
      file: readme,
      from: /(\| )([\d,]+)( shops in )([\d,]+)( kinds: marketplaces)/,
      to: (...match) => `${match[1]}${n('shops')}${match[3]}${n('shopKinds')}${match[5]}`,
      want: [n('shops'), n('shopKinds')],
      groups: [2, 4],
    },
    {
      file: readme,
      from: /(\*\*Shopping\*\*: )([\d,]+)( shops)/,
      to: `$1${n('shops')}$3`,
      want: n('shops'),
    },
    {
      file: readme,
      from: /(\*\*Platforms\*\*: )([\d,]+)( platforms and )([\d,]+)( cores in the shipped core)/,
      to: (...match) => `${match[1]}${n('platforms')}${match[3]}${n('cores')}${match[5]}`,
      want: [n('platforms'), n('cores')],
      groups: [2, 4],
    },
  ]
}

// What each page says now, so a caller can compare it with what the lists hold.
function shown(numbers) {
  const texts = new Map()
  return swaps(numbers).map((one) => {
    if (!texts.has(one.file)) texts.set(one.file, fs.readFileSync(one.file, 'utf8'))
    const match = one.from.exec(texts.get(one.file))
    const wanted = [].concat(one.want)
    const said = match ? (one.groups || [2]).map((group) => match[group]) : []
    const ok = Boolean(match) && said.length === wanted.length && said.every((value, at) => value === wanted[at])
    return {
      file: path.relative(root, one.file),
      found: Boolean(match),
      ok,
      said: said.join(' in '),
      wanted: wanted.join(' in '),
    }
  })
}

function write(numbers) {
  const texts = new Map()
  for (const one of swaps(numbers)) {
    if (!texts.has(one.file)) texts.set(one.file, fs.readFileSync(one.file, 'utf8'))
    const before = texts.get(one.file)
    if (!one.from.test(before)) throw new Error(`${path.relative(root, one.file)}: the line to update is not there.`)
    texts.set(one.file, before.replace(one.from, one.to))
  }
  for (const [file, text] of texts) fs.writeFileSync(file, text, 'utf8')
}

if (require.main === module) {
  const numbers = counts()
  console.log(
    `Hubs: ${format(numbers.netstar)} from NetStar Launcher, ${format(numbers.fmhy)} from FMHY, ` +
      `${format(numbers.index)} from The Index, ${format(numbers.megathread)} from the megathread — ` +
      `${format(numbers.total)} sites.`,
  )
  console.log(
    `Adult chip: ${format(numbers.adult)} sites in ${format(numbers.adultKinds)} kinds, ` +
      'counted in that total.',
  )
  console.log(
    `Games: ${format(numbers.adultGames)} adult games (${format(numbers.shopRows)} shop rows, ` +
      `${format(numbers.handListed)} hand-listed, ${format(numbers.catalogued)} catalogued).`,
  )
  console.log(`Shopping: ${format(numbers.shops)} shops in ${format(numbers.shopKinds)} kinds.`)
  console.log(`Core: ${format(numbers.platforms)} platforms and ${format(numbers.cores)} cores.`)
  if (process.argv.includes('--write')) {
    write(numbers)
    console.log('README.md now says that.')
  } else {
    const old = shown(numbers).filter((one) => !one.ok)
    for (const one of old) console.log(`${one.file}: says ${one.said || 'nothing'}, lists hold ${one.wanted}.`)
    console.log(old.length ? 'Run npm run counts to put these numbers on the README.' : 'The README already says these numbers.')
  }
}

module.exports = { counts, swaps, shown, write, format }
