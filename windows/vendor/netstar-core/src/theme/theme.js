'use strict'

// The one place every NetStar Shell window gets its colours and font from. One picked palette colour makes
// the whole shell: the accent for selection, focus and the pointer, and a deeper version of it as the
// secondary every gradient turns towards. The backdrop behind it is always black, never a third colour,
// at the opacity its own slider sets. Fills are a contrast-checked ramp so white text always reads.
;(() => {
  const DEFAULT_ACCENT = '#38bdf8'
  const DEFAULT_SECONDARY = '#747474'
  const DEFAULT_FONT = 'gaming'
  const SYSTEM_FALLBACK = '"Segoe UI Variable Display", "Segoe UI", system-ui, -apple-system, sans-serif'
  const ROBOTO = `"NetStar Roboto", ${SYSTEM_FALLBACK}`

  // The one hundred and twenty-eight themes Settings → Theme offers: sixteen colour families, each in
  // eight tones of itself, from a pale tint to a deep shade. Each one is a single colour: it becomes the
  // accent, and a deeper version of it becomes the secondary every gradient turns towards. None of them
  // is white, and neither is any shade they expand into, so the shell is always in colour.
  const PALETTES = [
    '#db94a0',
    '#de7284',
    '#e44e67',
    '#ea2a4a',
    '#df1637',
    '#c31331',
    '#a5132b',
    '#871226',
    '#dc9d93',
    '#e07f70',
    '#e7604b',
    '#ed4126',
    '#e22e12',
    '#c62810',
    '#a72410',
    '#892010',
    '#ddae92',
    '#e2996e',
    '#ea8348',
    '#f16e22',
    '#e65e0f',
    '#c9520d',
    '#aa470d',
    '#8b3c0e',
    '#ddbf92',
    '#e2b46e',
    '#eaa948',
    '#f19e22',
    '#e6900f',
    '#c97e0d',
    '#aa6b0d',
    '#8b590e',
    '#dccd93',
    '#e0ca70',
    '#e7c84b',
    '#edc626',
    '#e2b912',
    '#c6a210',
    '#a78910',
    '#897110',
    '#d0d996',
    '#cedc75',
    '#cee151',
    '#cde52e',
    '#c0da1b',
    '#a8bf18',
    '#8fa116',
    '#758415',
    '#b1d699',
    '#9fd879',
    '#8cdb57',
    '#79de35',
    '#69d322',
    '#5cb81e',
    '#4f9c1c',
    '#428019',
    '#9ad5b3',
    '#7bd5a1',
    '#5bd78f',
    '#3ad97c',
    '#27ce6d',
    '#22b45f',
    '#1f9852',
    '#1c7d44',
    '#9ad6ce',
    '#7ad6ca',
    '#59d9c8',
    '#38dcc6',
    '#25d0b9',
    '#20b6a2',
    '#1d9a8a',
    '#1b7e71',
    '#96ced9',
    '#75cbdc',
    '#51c9e1',
    '#2ec7e5',
    '#1bbada',
    '#18a3bf',
    '#168aa1',
    '#157184',
    '#95bdda',
    '#38bdf8',
    '#50a5e2',
    '#2c99e8',
    '#188bdc',
    '#1579c1',
    '#1568a3',
    '#145685',
    '#94aadb',
    '#7293de',
    '#4e7be4',
    '#2a63ea',
    '#1652df',
    '#1348c3',
    '#133fa5',
    '#123587',
    '#a098d7',
    '#8578d9',
    '#6755dd',
    '#4a33e1',
    '#3820d5',
    '#311cba',
    '#2b1a9e',
    '#261881',
    '#bd9ad6',
    '#b07ad6',
    '#a459d9',
    '#9738dc',
    '#8925d0',
    '#7820b6',
    '#661d9a',
    '#551b7e',
    '#d39cd3',
    '#d37dd3',
    '#d55dd5',
    '#d63dd6',
    '#ca2bca',
    '#b125b1',
    '#962296',
    '#7b1e7b',
    '#b0b6bf',
    '#9ca6b4',
    '#8896aa',
    '#75869f',
    '#647790',
    '#58687e',
    '#4c596c',
    '#404a59',
  ]
  // NetStar Shell's UiFontResolver, translated to CSS. Roboto remains an explicit fallback so a
  // missing glyph in another face lands on the default instead of tofu.
  const FONT_STACKS = {
    gaming: `"NetStar Exo 2", ${ROBOTO}`,
    roboto: ROBOTO,
    rajdhani: `"NetStar Rajdhani", ${ROBOTO}`,
    orbitron: `"NetStar Orbitron", ${ROBOTO}`,
  }

  const WHITE = [255, 255, 255]

  function parts(hex) {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''))
    return match ? [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)] : null
  }

  function rgb(rgbParts) {
    return rgbParts.map((value) => Math.round(Math.max(0, Math.min(255, value)))).join(', ')
  }

  function toHex(rgbParts) {
    return `#${rgbParts
      .map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0'))
      .join('')}`
  }

  // Until a secondary is picked it follows the accent the way it always has: the accent at 48%,
  // which is what the accent gradients were drawn with before the colour had its own control.
  function derivedSecondary(hex) {
    const value = parts(hex) || WHITE
    return toHex(value.map((channel) => channel * 0.48))
  }

  // NetStar Shell derives every other shade by multiplying the chosen color, rather than layering it at
  // partial opacity. 0.48 is its secondary/glow color, and 0.82-0.88 its outline.
  function shade(hex, factor) {
    const value = parts(hex) || WHITE
    return `rgb(${value.map((channel) => Math.round(channel * factor)).join(', ')})`
  }

  // The lighter half of the scale is mixed towards white instead, which keeps a dark colour's
  // lifted shades recognisably its own colour.
  function lift(hex, amount) {
    const value = parts(hex) || WHITE
    return toHex(value.map((channel) => channel + (255 - channel) * amount))
  }

  // Six shades of one colour: three lighter, the colour itself, two sunk below it. The lighter ones
  // move the colour's own lightness instead of mixing in white — a theme never washes out to white.
  function toHsl(hex) {
    const [r, g, b] = (parts(hex) || WHITE).map((value) => value / 255)
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    if (max === min) return { h: 0, s: 0, l }
    const d = max - min
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60
    return { h, s, l }
  }

  function fromHsl(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
    const m = l - c / 2
    const base =
      h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
    return toHex(base.map((value) => (value + m) * 255))
  }

  // 0.72 is the ceiling: the lightest shade of any theme is a strong tint of its colour, never white.
  const LIGHTEST = 0.72

  function shades(hex) {
    const { h, s, l } = toHsl(hex)
    const lighter = (share) => fromHsl(h, s, Math.min(LIGHTEST, Math.max(0.16, l + (LIGHTEST - l) * share)))
    return [lighter(1), lighter(0.66), lighter(0.33), String(hex).toLowerCase(), shade(hex, 0.7), shade(hex, 0.45)]
  }

  // White text has to stay readable on every fill, whatever palette is picked. A relative luminance of
  // 0.16 is about 5:1 against white, comfortably above the 4.5:1 the guidelines ask for.
  const FILL_LUMINANCE = 0.16

  function luminanceOf(rgbParts) {
    const channels = rgbParts.map((value) => {
      const channel = value / 255
      return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
    })
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  }

  // The accent itself stays as bright as it was picked — it draws the pointer, the rings and the rules,
  // where no text sits. A fill is the same colour darkened only as far as white text needs, so a bright
  // palette keeps its identity instead of being replaced by a generic dark one.
  function fillColour(hex) {
    const { h, s, l } = toHsl(hex)
    let level = l
    while (level > 0.05 && luminanceOf(parts(fromHsl(h, s, level))) > FILL_LUMINANCE) level -= 0.01
    return fromHsl(h, s, level)
  }

  // A fill ramp that only ever gets darker from the brightest tone white text allows, so every stop of
  // a gradient fill is safe, not just its ends.
  function fillShades(hex) {
    const { h, s, l } = toHsl(fillColour(hex))
    return [0, 0.04, 0.08, 0.13, 0.19, 0.27].map((drop) => fromHsl(h, s, Math.max(0.04, l - drop)))
  }

  // A palette colour is the whole theme: itself, a deeper version for gradients, a near-black version
  // of the same hue for the surface.
  function paletteTheme(hex) {
    const { h, s, l } = toHsl(hex)
    return {
      accent: String(hex).toLowerCase(),
      secondary: fromHsl(h, s, Math.max(0.2, l - 0.18)),
    }
  }

  function colour(value, fallback) {
    const hex = String(value || '').toLowerCase()
    return /^#[0-9a-f]{6}$/.test(hex) ? hex : fallback
  }

  function apply(prefs) {
    const input = prefs || {}
    // A picked palette wins over the three separate colours, which are still read for the settings
    // saved before the picker became eighteen swatches.
    const palette = colour(input.palette, '')
    const fromPalette = palette ? paletteTheme(palette) : null
    const accent = fromPalette ? fromPalette.accent : colour(input.accent, DEFAULT_ACCENT)
    const secondary = fromPalette ? fromPalette.secondary : colour(input.secondary, derivedSecondary(accent))
    const dim = Number(input.dim)
    const font = Object.prototype.hasOwnProperty.call(FONT_STACKS, input.uiFont) ? input.uiFont : DEFAULT_FONT
    const root = document.documentElement
    const channels = parts(accent) || WHITE
    const secondaryChannels = parts(secondary) || WHITE

    root.style.setProperty('--accent', accent)
    // The secondary is its own colour now, not a darkened copy of the accent: it is what the
    // gradients turn towards and what the glow is drawn from.
    root.style.setProperty('--accent-secondary', secondary)
    root.style.setProperty('--accent-line', shade(accent, 0.85))
    root.style.setProperty('--accent-glow', `rgba(${rgb(secondaryChannels)}, 0.85)`)
    root.style.setProperty('--accent-soft', `rgba(${rgb(channels)}, 0.14)`)
    // NetStar Shell's text is white everywhere, on a fill as much as on the chrome.
    root.style.setProperty('--accent-ink', '#ffffff')

    // The accent keeps its six-shade scale, and every shell gradient is drawn from one band: the
    // accent's six shades followed by the secondary's, so a gradient runs through the palette.
    const accentShades = shades(accent)
    const secondaryShades = shades(secondary)
    accentShades.forEach((value, index) => root.style.setProperty(`--shade-${(index + 1) * 100}`, value))

    const band = [...accentShades, ...secondaryShades]
    const stops = band
      .map((value, index) => `${value} ${Math.round((index / (band.length - 1)) * 100)}%`)
      .join(', ')
    root.style.setProperty('--blend', `linear-gradient(150deg, ${stops})`)
    root.style.setProperty('--blend-reverse', `linear-gradient(330deg, ${stops})`)
    // Filled buttons and tabs — everything white text sits on — use the contrast-safe ramp of the
    // accent and the secondary, so every stop of the gradient is readable rather than only its ends.
    root.style.setProperty('--accent-fill', fillColour(accent))
    const fillStops = [...fillShades(accent), ...fillShades(secondary)]
      .map((value, index, list) => `${value} ${Math.round((index / (list.length - 1)) * 100)}%`)
      .join(', ')
    root.style.setProperty('--blend-fill', `linear-gradient(150deg, ${fillStops})`)
    root.style.setProperty('--blend-fill-reverse', `linear-gradient(330deg, ${fillStops})`)
    root.style.setProperty('--blend-rule', `linear-gradient(90deg, transparent, ${stops}, transparent)`)

    root.style.setProperty('--font', FONT_STACKS[font])
    // The backdrop: black at the slider's opacity, with an optional picture behind the black and an
    // optional blur over it. All three are preferences, and any of them can be left alone.
    if (Number.isFinite(dim)) root.style.setProperty('--scrim', String(Math.max(0, Math.min(1, dim))))
    const blur = Number(input.backdropBlur)
    root.style.setProperty('--backdrop-blur', `${Number.isFinite(blur) ? Math.max(0, Math.min(40, blur)) : 0}px`)
    const picture = String(input.backdropImage || '')
    root.style.setProperty('--backdrop-image', /^data:image\//.test(picture) ? `url("${picture}")` : 'none')
    return { accent, secondary, font }
  }

  window.NetStar = window.NetStar || {}
  window.NetStar.PALETTES = PALETTES
  window.NetStar.DEFAULT_ACCENT = DEFAULT_ACCENT
  window.NetStar.DEFAULT_SECONDARY = DEFAULT_SECONDARY
  window.NetStar.applyTheme = apply
  window.applyNetStarTheme = apply
})()
