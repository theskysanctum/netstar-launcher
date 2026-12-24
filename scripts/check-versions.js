'use strict'

// Two files name the version the installer publishes: package.json and netstar-launcher.iss. A mismatch is
// how a release ends up with a setup named after an older version than the app inside it.

const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const packageVersion = String(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || '')
const installer = fs.readFileSync(path.join(root, 'installer', 'netstar-launcher.iss'), 'utf8')
const match = /^#define AppVersion "([^"]+)"/m.exec(installer)

if (!match) {
  console.error('installer/netstar-launcher.iss has no AppVersion define.')
  process.exit(1)
}
if (match[1] !== packageVersion) {
  console.error(`package.json is ${packageVersion}, but installer/netstar-launcher.iss says ${match[1]}.`)
  process.exit(1)
}
console.log(`package and installer both say ${packageVersion}.`)
