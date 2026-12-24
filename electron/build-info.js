'use strict'

// The installer and the release workflow write build-info.json beside package.json. A checkout that
// has never been through either still answers with a development build rather than failing.

const fs = require('node:fs')
const path = require('node:path')
const { app } = require('electron')

const DEV = { build: 'dev', commit: '', number: 0, builtAt: '' }

function info() {
  try {
    const found = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'build-info.json'), 'utf8'))
    return {
      build: String(found.build || 'dev'),
      commit: String(found.commit || ''),
      number: Number(found.number) || 0,
      builtAt: String(found.builtAt || ''),
    }
  } catch {
    return { ...DEV }
  }
}

function describe() {
  const stamp = info()
  return stamp.build === 'dev' ? 'development build' : `build ${stamp.build}`
}

module.exports = { info, describe }
