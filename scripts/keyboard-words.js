'use strict'

// Rebuilds the on-screen keyboard's dictionary, vendor/netstar-core/src/keyboard/words.js.
// The words come from FrequencyWords (MIT licence), en_50k, 2018:
// https://github.com/hermitdave/FrequencyWords
//
//   node scripts/keyboard-words.js                 download the list and rebuild
//   node scripts/keyboard-words.js <file.txt>      rebuild from a list already on disk
//
// The list is kept in the order it is used, so the first words that match what has been typed are
// the ones a person is most likely to want.

const fs = require('node:fs')
const path = require('node:path')

const SOURCE = 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt'
const TARGET = path.join(__dirname, '..', 'vendor', 'netstar-core', 'src', 'keyboard', 'words.js')
const LIMIT = 20000
const SHORTEST = 2
const LONGEST = 18

async function readList(file) {
  if (file) return fs.readFileSync(file, 'utf8')
  const response = await fetch(SOURCE)
  if (!response.ok) throw new Error(`the word list answered ${response.status}`)
  return response.text()
}

// One word per line, with its count after it. Only plain words are kept: no numbers, no punctuation
// and no leading apostrophe, which the list uses for word endings such as 's.
function pickWords(text) {
  const words = []
  const seen = new Set()
  for (const line of text.split('\n')) {
    const word = line.split(' ')[0].trim().toLowerCase()
    if (!/^[a-z']+$/.test(word)) continue
    if (word.length < SHORTEST || word.length > LONGEST) continue
    if (word.startsWith("'")) continue
    if (seen.has(word)) continue
    seen.add(word)
    words.push(word)
    if (words.length === LIMIT) break
  }
  return words
}

function render(words) {
  const header = `'use strict'

// The keyboard's dictionary: the 20,000 most common English words, in the order they are used, so
// the first words that match what has been typed are the ones a person is most likely to want.
// Source: FrequencyWords (MIT licence), en_50k, 2018 — https://github.com/hermitdave/FrequencyWords
// Rebuilt by scripts/keyboard-words.js: npm run words
window.KEYBOARD_WORDS = (
`
  const body = words.map((word) => `  '${word.replace(/'/g, "\\'")} ' +`).join('\n')
  return `${header}${body}\n  ''\n).split(' ').filter(Boolean)\n`
}

async function main() {
  const file = process.argv[2]
  const words = pickWords(await readList(file))
  if (!words.length) throw new Error('the list had no words in it')
  fs.writeFileSync(TARGET, render(words))
  console.log(`words.js: ${words.length} words from ${file || SOURCE}`)
}

module.exports = { pickWords, render, readList, LIMIT, SOURCE, TARGET }

// Required by the test, the file only hands out its parts; run from the command line, it rebuilds.
if (require.main === module) {
  main().catch((error) => {
    console.error('words.js was not rebuilt:', error.message)
    process.exit(1)
  })
}
