'use strict'

// The release workflow runs this before the installer is compiled. The build number is the same one
// the release is tagged with, so Settings → About can compare itself with the release page without
// guessing from the file date. A local checkout keeps the checked-in development stamp.

const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const number = Number(process.env.GITHUB_RUN_NUMBER || process.env.BUILD_NUMBER) || 0
const build = number > 0 ? `build-${number}` : 'dev'
const commit = String(process.env.GITHUB_SHA || process.env.BUILD_COMMIT || '')
const builtAt = new Date().toISOString()

fs.writeFileSync(
  path.join(root, 'build-info.json'),
  `${JSON.stringify({ build, commit, number, builtAt }, null, 2)}\n`,
  'utf8',
)
console.log(`build-info.json: ${build}${commit ? ` (${commit.slice(0, 7)})` : ''}`)
