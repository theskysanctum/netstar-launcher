'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')

const siteIcons = require('../electron/site-icons')
const { hostOf, iconUrl, safeIconName, iconMapFromNames } = siteIcons._internal

test('a site logo becomes a short local route URL, never a data URL', () => {
  assert.equal(hostOf('https://Example.COM/watch?v=1'), 'example.com')
  assert.equal(hostOf('not a url'), '')
  const url = iconUrl('Example.com.png')
  assert.equal(url, 'netstar-icon://site/Example.com.png')
  assert.equal(url.startsWith('data:'), false)
  assert.ok(url.length < 80)
})

test('only plain image files inside the logo folder are served', () => {
  assert.equal(safeIconName('example.com.png'), 'example.com.png')
  assert.equal(safeIconName('logo.SVG'), 'logo.SVG')
  for (const bad of ['', '.', '..', '../example.com.png', 'a/b.png', 'a\\b.png', 'notes.txt', 'run.exe', '.png']) {
    assert.equal(safeIconName(bad), '', `${bad} must be refused`)
  }
})

test('the folder maps each host to one logo file and the first file wins', () => {
  const map = iconMapFromNames([
    'Example.com.png',
    'example.com.svg',
    'other.org.webp',
    'readme.txt',
    '.png',
    'empty.',
  ])
  assert.deepEqual([...map], [
    ['example.com', 'Example.com.png'],
    ['other.org', 'other.org.webp'],
  ])
})
