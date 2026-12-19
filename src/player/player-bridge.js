'use strict'

// Wails bridge for the Media Center's player page.
//
// The player window has no preload script, so this file gives the page the
// small window.player shape it expects: the film to open, the pad's actions,
// close, what the film is doing, the frame picture and the saved theme
// preferences. The shared runtime helpers live in ../wails-runtime.js. The Go
// shell sends media:open when another film replaces the current one; the page
// asks once for the film already set, because that event can arrive before the
// page's listener exists.
;(() => {
  if (window.player) return
  const wails = window.NetStarWails
  if (!wails) {
    console.error('NetStar player bridge: wails-runtime.js did not load.')
    return
  }
  const { call, on } = wails
  wails.reportErrors('player ')

  let opened = false
  window.player = {
    onOpen(callback) {
      const off = on('media:open', (payload) => {
        opened = true
        callback(payload)
      })
      call('MediaPlayerCurrent')
        .then((payload) => {
          if (!opened && payload && payload.src) callback(payload)
        })
        .catch(() => {})
      return off
    },
    onAction(callback) {
      return on('media:action', (action) => callback(String(action || '')))
    },
    close() {
      return call('MediaPlayerClose').catch(() => {})
    },
    state(value) {
      const info = value && typeof value === 'object' ? value : {}
      return call('MediaPlayerState', Boolean(info.playing), Boolean(info.ended)).catch(() => {})
    },
    frame(image) {
      return call('MediaPlayerFrame', String(image || '')).catch(() => {})
    },
    prefs() {
      return call('Prefs')
        .then((saved) => saved || {})
        .catch(() => ({}))
    },
  }
})()
