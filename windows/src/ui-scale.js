'use strict'

// The Electron windows and the pages share this rule: the short side of the display determines
// how large the controls and type need to be for a television at 10-20 feet.
;(() => {
  const SHORT_SIDE = 900
  const MIN_SCALE = 1
  const MAX_SCALE = 2.4

  function apply() {
    const width = Number(window.screen && (window.screen.availWidth || window.screen.width)) || 0
    const height = Number(window.screen && (window.screen.availHeight || window.screen.height)) || 0
    const shortSide = Math.max(1, Math.min(width || innerWidth, height || innerHeight))
    const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, shortSide / SHORT_SIDE))
    const root = document.documentElement
    root.style.setProperty('--ui', scale.toFixed(3))
    root.dataset.orientation = width >= height ? 'landscape' : 'portrait'
  }

  apply()
  window.addEventListener('resize', apply, { passive: true })
  if (window.screen && window.screen.orientation) {
    window.screen.orientation.addEventListener('change', apply)
  }
})()
