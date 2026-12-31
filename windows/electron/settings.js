'use strict'

const path = require('node:path')
const { app } = require('electron')
const { readJson, writeJson } = require('./store-file')

// The launcher's own look: its UI font, the accent colour used for selection and buttons, how
// much the overlay dims the desktop behind it, and the launcher button's NetStar Shell-style glyph or
// custom image. They are saved next to the other NetStar Shell stores.
const DEFAULTS = {
  uiFont: 'gaming',
  // The launcher's view: the menu is the Windows 7 Start menu's own panel, and consoleui is the
  // console home screen, one row of large posters per shelf.
  menuStyle: 'menu',
  // What decides the view: automatic hands it to the controller, so a pad draws the console screen
  // and no pad draws the desktop. Desktop or consoleui holds that view, whatever is plugged in.
  viewStyle: 'auto',
  // Kiosk mode leaves NetStar Shell with no way out of its own menus: the power menu drops Exit NetStar Shell
  // and the quit action refuses. Everything else stays usable, and Settings can turn it back off.
  kiosk: false,
  // NetStar Shell's own cues: the chime when it starts, a phone connecting or dropping, and a notification
  // arriving. Off leaves the cards, the list and everything else exactly as they are.
  sounds: true,
  // The picked theme colour. When it is set it makes the accent and the secondary at once (see
  // src/theme.js); empty means the separate accent/secondary saved before the picker existed.
  palette: '',
  accent: '#38bdf8',
  // The other theme colour: the secondary the gradients turn towards. An empty secondary means
  // "follow the accent", which is how the gradients were drawn before it had its own control.
  secondary: '',
  // The backdrop is always black. dim is its opacity: 90% by default, and its slider goes from clear
  // to solid. A picture behind the black and a blur over it are both optional.
  dim: 0.9,
  backdropImage: '',
  backdropImageName: '',
  backdropBlur: 0,
  // Which display NetStar Shell draws on; empty means Windows' primary display.
  displayId: '',
  // The system pointer: its size in pixels, whether its ring turns, and whether the text and link
  // cursors are replaced as well as the arrow.
  pointerSize: 32,
  pointerMotion: 'spin',
  pointerShapes: 'all',
  startIcon: 'grid_view',
  startIconImage: '',
  startIconImageName: '',
}

// NetStar Shell's UiFontChoice: Gaming = Exo 2, Default = Roboto, plus Rajdhani and Orbitron.
// Existing 'default' and 'custom' values become the gaming default when read.
const UI_FONTS = new Set(['gaming', 'roboto', 'rajdhani', 'orbitron'])
const MENU_STYLES = new Set(['menu', 'consoleui'])
// The view the launcher is held in: automatic (the controller decides), or the one picked.
const VIEW_STYLES = new Set(['auto', 'menu', 'consoleui'])
// NetStar Shell's curated gallery: Apps, Grid and Dashboard (e5c3, e9b0, e871).
const START_ICONS = new Set(['apps', 'grid_view', 'dashboard'])
const MAX_ICON_CHARS = 400000
// A backdrop is a full-screen photograph, so it is stored as a compressed JPEG and allowed more room
// than a button glyph. It still lives in settings.json next to everything else.
const MAX_BACKDROP_CHARS = 1500000

let cache = null
// Preference writes are serialized: a fast accent/font/dim sequence must merge into the latest
// saved values instead of two calls both starting from the same older object.
let writeQueue = Promise.resolve()

function filePath() {
  return path.join(app.getPath('userData'), 'settings.json')
}

function clean(input) {
  const uiFont = String((input && input.uiFont) || '')
  const menuStyle = String((input && input.menuStyle) || '')
  const accent = String((input && input.accent) || '').toLowerCase()
  const palette = String((input && input.palette) || '').toLowerCase()
  const secondary = String((input && input.secondary) || '').toLowerCase()
  const dim = Number(input && input.dim)
  const blur = Number(input && input.backdropBlur)
  const size = Number(input && input.pointerSize)
  const motion = String((input && input.pointerMotion) || '')
  const shapes = String((input && input.pointerShapes) || '')
  const pointerSize = [32, 48, 64].includes(size) ? size : DEFAULTS.pointerSize
  const pointerMotion = ['spin', 'slow', 'still'].includes(motion) ? motion : DEFAULTS.pointerMotion
  const pointerShapes = ['all', 'arrow'].includes(shapes) ? shapes : DEFAULTS.pointerShapes
  const displayId = String((input && input.displayId) || '').slice(0, 80)
  const startIcon = String((input && input.startIcon) || '')
  const image = String((input && input.startIconImage) || '')
  const startIconImage =
    /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(image) && image.length <= MAX_ICON_CHARS ? image : ''
  const picture = String((input && input.backdropImage) || '')
  const backdropImage =
    /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(picture) && picture.length <= MAX_BACKDROP_CHARS
      ? picture
      : ''
  return {
    kiosk: Boolean(input && input.kiosk),
    // Absent means on: a profile saved before there were sounds should still get them.
    sounds: typeof (input && input.sounds) === 'boolean' ? input.sounds : DEFAULTS.sounds,
    // A profile saved while Game View could be switched off keeps the desktop it was held in.
    viewStyle: VIEW_STYLES.has(String((input && input.viewStyle) || ''))
      ? String(input.viewStyle)
      : input && input.gameView === false
        ? 'menu'
        : DEFAULTS.viewStyle,
    uiFont: UI_FONTS.has(uiFont) ? uiFont : DEFAULTS.uiFont,
    menuStyle: MENU_STYLES.has(menuStyle) ? menuStyle : DEFAULTS.menuStyle,
    palette: /^#[0-9a-f]{6}$/.test(palette) ? palette : '',
    accent: /^#[0-9a-f]{6}$/.test(accent) ? accent : DEFAULTS.accent,
    secondary: /^#[0-9a-f]{6}$/.test(secondary) ? secondary : '',
    dim: Number.isFinite(dim) ? Math.max(0, Math.min(1, Math.round(dim * 100) / 100)) : DEFAULTS.dim,
    backdropImage,
    backdropImageName: backdropImage ? String((input && input.backdropImageName) || '').slice(0, 120) : '',
    backdropBlur: Number.isFinite(blur) ? Math.max(0, Math.min(40, Math.round(blur))) : DEFAULTS.backdropBlur,
    displayId,
    pointerSize,
    pointerMotion,
    pointerShapes,
    startIcon: START_ICONS.has(startIcon) ? startIcon : DEFAULTS.startIcon,
    startIconImage,
    startIconImageName: startIconImage ? String((input && input.startIconImageName) || '').slice(0, 120) : '',
  }
}

async function get() {
  if (cache) return cache
  cache = clean(await readJson(filePath(), DEFAULTS))
  return cache
}

function set(input) {
  const run = writeQueue.then(async () => {
    const next = clean({ ...(await get()), ...input })
    cache = next
    try {
      await writeJson(filePath(), next)
    } catch {
      // The choice still applies for this session even if it cannot be written.
    }
    return next
  })
  // Keep the queue usable after a failed read/write while still returning that failure to the caller.
  writeQueue = run.catch(() => {})
  return run
}

module.exports = { get, set, DEFAULTS }
