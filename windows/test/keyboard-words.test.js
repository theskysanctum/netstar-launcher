'use strict'

// The keyboard's dictionary is generated, so these tests hold the generator to its promises: the
// words stay in the order they are used, the junk in the list is dropped, and the file it writes is
// the file the keyboard page reads.

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const words = require('../scripts/keyboard-words')

const LIST = [
  'you 28787591',
  'the 22761659',
  'to 17099834',
  "'s 1234",
  'buddy-buddy 159',
  '123 90',
  'a 14484562',
  'the 5000',
  'x 3',
  'extraordinarilylongword 12',
  "don't 400",
].join('\n')

test('the list keeps its order and drops what is not a word', () => {
  const picked = words.pickWords(LIST)
  // "a" and "x" are one letter, "123" is a number, "buddy-buddy" has a hyphen, "'s" starts with an
  // apostrophe, the long word is over the length, and the second "the" is a repeat.
  assert.deepEqual(picked, ['you', 'the', 'to', "don't"])
})

// A different word of letters only for each number, so the limit is tested on words that survive.
function letters(index) {
  let out = ''
  let left = index
  do {
    out = String.fromCharCode(97 + (left % 26)) + out
    left = Math.floor(left / 26)
  } while (left > 0)
  return out
}

test('the list stops at the limit', () => {
  // From 26 up, every generated word is at least two letters, so none is dropped for being short.
  const long = Array.from({ length: words.LIMIT + 50 }, (_, index) => `${letters(index + 26)} 1`)
  const picked = words.pickWords(long.join('\n'))
  assert.equal(picked.length, words.LIMIT)
  assert.equal(picked[0], letters(26))
  assert.equal(picked[words.LIMIT - 1], letters(26 + words.LIMIT - 1))
})

test('the file it writes is the file the page reads', () => {
  const source = words.render(['you', 'the', "don't"])
  const window = {}
  new Function('window', source)(window)
  assert.deepEqual(window.KEYBOARD_WORDS, ['you', 'the', "don't"])
})

test('the dictionary in the tree is whole', () => {
  const file = path.join(__dirname, '..', 'vendor', 'netstar-core', 'src', 'keyboard', 'words.js')
  const window = {}
  new Function('window', fs.readFileSync(file, 'utf8'))(window)
  const list = window.KEYBOARD_WORDS
  assert.ok(Array.isArray(list), 'the dictionary is an array')
  assert.equal(list.length, words.LIMIT, 'the dictionary holds the whole list')
  assert.equal(new Set(list).size, list.length, 'no word is in it twice')
  for (const word of list) {
    assert.match(word, /^[a-z][a-z']*$/, `${word} is a plain lowercase word`)
  }
  assert.ok(list.indexOf('the') < 10, 'the commonest words come first')
  assert.ok(list.includes('help'), 'the words the keyboard offers are in it')
})
