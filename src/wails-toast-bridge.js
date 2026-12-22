'use strict'

// Wails bridge for the toast window page. It gives the page the small
// window.netstarToast shape src/toast/toast.js expects and reads the cards
// from the Go shell.
;(() => {
  if (window.netstarToast) return

  const wails = window.NetStarWails
  if (!wails) {
    console.error('NetStar toast bridge: wails-runtime.js did not load.')
    return
  }
  const { call, on } = wails
  wails.reportErrors('toast: ')

  window.netstarToast = {
    prefs: () => call('Prefs').then((prefs) => prefs || {}),
    cards: (callback) => {
      on('toast:cards', (cards) => callback(cards || []))
      call('ToastCards')
        .then((cards) => {
          if (Array.isArray(cards)) callback(cards)
        })
        .catch(() => {})
    },
    activate: (id) => call('ToastActivate', Number(id) || 0),
  }
})()
