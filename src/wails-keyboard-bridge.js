'use strict'

// Wails bridge for the on-screen keyboard window: gives the shared keyboard
// page in vendor/netstar-core/src/keyboard the window.keyboard shape it
// expects, backed by the Go Shell service.
;(() => {
  if (window.keyboard) return

  const wails = window.NetStarWails
  if (!wails) {
    console.error('NetStar Wails keyboard bridge: wails-runtime.js did not load.')
    return
  }
  const { call, on } = wails
  wails.reportErrors('keyboard: ')

  window.keyboard = {
    prefs: () => call('Prefs').then((saved) => saved || {}),
    onPrefs: (callback) => on('shell:prefs-changed', (saved) => callback(saved || {})),
    onAction: (callback) => on('keyboard:action', (action) => callback(String(action || ''))),
    onHint: (callback) => {
      const off = on('keyboard:hint', (value) => callback(Boolean(value)))
      // Fetch the state once on load: the first open can happen before the page
      // finishes loading, and an event sent at that moment would be missed.
      call('KeyboardState')
        .then((state) => callback(Boolean(state && state.nintendo)))
        .catch(() => {})
      return off
    },
    onMode: (callback) => {
      const off = on('keyboard:mode', (value) => callback(value === 'pin' ? 'pin' : 'text'))
      call('KeyboardState')
        .then((state) => callback(state && state.mode === 'pin' ? 'pin' : 'text'))
        .catch(() => {})
      return off
    },
    type: (text) => call('KeyboardType', String(text ?? '')),
    key: (vk) => call('KeyboardKey', Number(vk) || 0),
    combo: (vk, modifiers) =>
      call('KeyboardCombo', Number(vk) || 0, Array.isArray(modifiers) ? modifiers.map(Number) : []),
    close: () => call('CloseKeyboard'),
  }
})()
