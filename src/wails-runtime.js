'use strict'

// Shared Wails runtime access for the launcher, Media Center player and file
// manager pages. It loads /wails/runtime.js once, calls Shell methods, listens
// to Shell events and sends page errors to the launcher log.
;(() => {
  if (window.NetStarWails) return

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
        console.warn('NetStar Wails bridge: a backend call failed.', method, error)
        if (method !== 'Log') {
          call('Log', `bridge call failed: ${method}: ${(error && error.message) || error}`).catch(() => {})
        }
      }
      throw error
    }
  }

  // Listen for a Wails event and hand its data to the page callback.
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

  // A page error goes to the launcher log so a blank shelf or a player failure
  // can be explained.
  function reportErrors(prefix) {
    const tag = prefix || ''
    const report = (text) => {
      call('Log', String(text)).catch(() => {})
    }
    window.addEventListener('error', (event) => {
      report(`${tag}error: ${event.message} (${event.filename}:${event.lineno})`)
    })
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason
      report(`${tag}rejection: ${(reason && (reason.stack || reason.message)) || reason}`)
    })
    return report
  }

  window.NetStarWails = { loadRuntime, call, on, reportErrors }
})()
