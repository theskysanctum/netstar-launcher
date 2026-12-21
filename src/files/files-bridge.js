'use strict'

// Wails bridge for the file manager page.
//
// The Files window has no preload script, so this file gives the page the small
// window.netstar shape it expects: places, one folder's list, open, copy, paste,
// rename, delete, close and the saved theme preferences. The shared runtime
// helpers live in ../wails-runtime.js.
;(() => {
  if (window.netstar) return
  const wails = window.NetStarWails
  if (!wails) {
    console.error('NetStar files bridge: wails-runtime.js did not load.')
    return
  }
  const { call, on } = wails
  wails.reportErrors('files ')

  window.netstar = {
    prefs: () =>
      call('Prefs')
        .then((saved) => saved || {})
        .catch(() => ({})),
    onPrefs: (callback) => on('shell:prefs-changed', (saved) => callback(saved || {})),
    filesPlaces: () => call('FilesPlaces'),
    filesList: (folder) => call('FilesList', String(folder || '')),
    filesOpen: (target) => call('FilesOpen', String(target || '')),
    filesCopy: (target) => call('FilesCopy', String(target || '')),
    filesPaste: (folder) => call('FilesPaste', String(folder || '')),
    filesRename: (target, name) => call('FilesRename', String(target || ''), String(name || '')),
    filesDelete: (target) => call('FilesDelete', String(target || '')),
    filesClose: () =>
      call('FilesClose').catch(() => ({ ok: true })),
  }
})()
