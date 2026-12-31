'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// The player page's whole surface: the film to open, the pad's actions, the way out, and what the
// film is doing — the phone's media remote shows it while it plays.
contextBridge.exposeInMainWorld('player', {
  onOpen: (callback) => ipcRenderer.on('player:open', (_event, file) => callback(String(file))),
  onAction: (callback) => ipcRenderer.on('player:action', (_event, action) => callback(String(action))),
  close: () => ipcRenderer.send('player:close'),
  state: (value) => ipcRenderer.send('player:state', value || {}),
  prefs: () => ipcRenderer.invoke('shell:prefs'),
})
