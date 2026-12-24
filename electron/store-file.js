'use strict'

// Small JSON stores are written through here so a crash, a full disk or a power cut cannot leave a
// half-written file behind. Every store keeps the previous good copy as `<file>.bak`, and a read falls
// back to it when the main file will not parse: losing a setting is a nuisance, losing every tile is
// not.

const fsp = require('node:fs/promises')
const fs = require('node:fs')
const path = require('node:path')

function backupPath(file) {
  return `${file}.bak`
}

async function readJson(file, fallback = null) {
  for (const candidate of [file, backupPath(file)]) {
    try {
      return JSON.parse(await fsp.readFile(candidate, 'utf8'))
    } catch {
      // try the last good copy, then give up
    }
  }
  return fallback
}

function readJsonSync(file, fallback = null) {
  for (const candidate of [file, backupPath(file)]) {
    try {
      return JSON.parse(fs.readFileSync(candidate, 'utf8'))
    } catch {
      // try the last good copy, then give up
    }
  }
  return fallback
}

function tmpPath(file) {
  return path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`)
}

// A store that can be built again — the site icons, fetched from the sites themselves — passes
// `{ backup: false }`: the write already lands whole or not at all, and a second full copy on disk
// buys nothing when the file can simply be filled again.
async function writeJson(file, value, options = {}) {
  const text = `${JSON.stringify(value, null, 2)}\n`
  const temp = tmpPath(file)
  await fsp.mkdir(path.dirname(file), { recursive: true })
  try {
    await fsp.writeFile(temp, text, 'utf8')
    // The old file becomes the backup before the new one takes its place. A crash between these two
    // steps leaves the old file intact; a crash during the rename leaves one of the two complete.
    if (options.backup !== false) {
      try {
        await fsp.copyFile(file, backupPath(file))
      } catch {
        // no previous file yet
      }
    }
    await fsp.rename(temp, file)
  } finally {
    await fsp.unlink(temp).catch(() => {})
  }
}

function writeJsonSync(file, value) {
  const text = `${JSON.stringify(value, null, 2)}\n`
  const temp = tmpPath(file)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  try {
    fs.writeFileSync(temp, text, 'utf8')
    try {
      fs.copyFileSync(file, backupPath(file))
    } catch {
      // no previous file yet
    }
    fs.renameSync(temp, file)
  } finally {
    try {
      fs.unlinkSync(temp)
    } catch {
      // already renamed
    }
  }
}

module.exports = { readJson, readJsonSync, writeJson, writeJsonSync, backupPath }
