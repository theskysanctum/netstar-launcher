'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('netstarToast', {
  prefs: () => ipcRenderer.invoke('shell:prefs'),
  cards: (callback) => {
    ipcRenderer.on('toast:cards', (_event, cards) => callback(cards || []))
    // The page may finish loading after a card was already queued.
    ipcRenderer.send('toast:ready')
  },
  activate: (id) => ipcRenderer.send('toast:action', id),
})
