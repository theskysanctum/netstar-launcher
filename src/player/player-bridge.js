'use strict'

// Wails bridge for the Media Center's player page.
//
// The player window runs the same page under the Wails shell instead of
// Electron, so it has no preload script. This file gives the page the small
// window.player shape it expects: the film to open, the pad's actions, close,
// what the film is doing, and the saved theme preferences. The main process
// sends media:open when another film replaces the current one; the page asks
// once for the film already set, because that event can arrive before the
// page's listener exists.
;(() => {
  if (window.player) return

  const SERVICE = 'github.com/theskysanctum/netstar-launcher/internal/core/shell.Shell.'
  let runtimePromise = null
  let warned = false

  function loadRuntime() {
    if (!runtimePromise) runtimePromise = import('/wails/runtime.js')
    return runtimePromise
  }

  async function call(method, ...args) {
    try {
      const runtime = await loadRuntime()
      return await runtime.Call.ByName(SERVICE + method, ...args)
    } catch (error) {
      if (!warned) {
        warned = true
        console.warn('NetStar player bridge: a backend call failed.', method, error)
        call('Log', `player bridge call failed: ${method}: ${(error && error.message) || error}`).catch(() => {})
      }
      throw error
    }
  }

  function on(eventName, callback) {
    let active = true
    let off = null
    loadRuntime()
      .then((runtime) => {
        if (!active) return
        off = runtime.Events.On(eventName, (event) => {
          callback(event ? event.data : undefined)
        })
      })
      .catch(() => {})
    return () => {
      active = false
      if (off) off()
    }
  }

  const report = (text) => {
    call('Log', String(text)).catch(() => {})
  }
  window.addEventListener('error', (event) => {
    report(`player error: ${event.message} (${event.filename}:${event.lineno})`)
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    report(`player rejection: ${(reason && (reason.stack || reason.message)) || reason}`)
  })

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
