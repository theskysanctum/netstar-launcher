'use strict'

// The picker window's only way back to the shell: the profile list, and the choice that sets the
// active profile and relaunches NetShell into it.

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('profiles', {
  list: () => ipcRenderer.invoke('profiles:list'),
  choose: (id, pin) => ipcRenderer.invoke('profiles:choose', String(id || ''), pin),
})
