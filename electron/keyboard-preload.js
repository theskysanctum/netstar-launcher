'use strict'

// The on-screen keyboard page's whole surface: type, press a key, run a modifier combination,
// close, and hear the controller's navigation actions.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('keyboard', {
  type: (text) => ipcRenderer.send('keyboard:type', String(text)),
  key: (vk) => ipcRenderer.send('keyboard:key', Number(vk)),
  combo: (vk, modifiers) => ipcRenderer.send('keyboard:combo', Number(vk), (modifiers || []).map(Number)),
  close: () => ipcRenderer.send('keyboard:close'),
  prefs: () => ipcRenderer.invoke('shell:prefs'),
  onPrefs: (callback) => ipcRenderer.on('shell:prefs-changed', (_event, prefs) => callback(prefs)),
  onAction: (callback) => ipcRenderer.on('keyboard:action', (_event, action) => callback(action)),
  onHint: (callback) => ipcRenderer.on('keyboard:hint', (_event, nintendo) => callback(Boolean(nintendo))),
  onMode: (callback) => ipcRenderer.on('keyboard:mode', (_event, mode) => callback(String(mode))),
})
