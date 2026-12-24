'use strict'

// The foreground window's executable, for the one mapping that belongs to a single app: L1/R1
// navigate pages with Alt+Left/Alt+Right only while Brave is in front. The lookup lives in
// foreground.js because the controller bridge asks the same question about emulators.

const path = require('node:path')
const foreground = require('./foreground')

const BRAVE_IMAGE = /^brave(?:[-_ ]?(?:beta|dev|nightly))?\.exe$/i

function isBraveImage(image) {
  return BRAVE_IMAGE.test(path.win32.basename(String(image || '')))
}

function isForeground() {
  const image = foreground.image()
  return Boolean(image) && isBraveImage(image)
}

module.exports = { isForeground, isBraveImage }
