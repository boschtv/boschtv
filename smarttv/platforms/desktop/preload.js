// What the page may ask of the main process (src/platform/desktop.ts, DesktopBridge). Nothing else of
// Electron or Node reaches the page: it runs sandboxed, with context isolation.

'use strict'

const { contextBridge, ipcRenderer } = require('electron')

const info = ipcRenderer.sendSync('boschtv:info')

contextBridge.exposeInMainWorld('boschtvDesktop', {
  os: info.os,
  model: info.model,
  keepAwake: (on) => ipcRenderer.send('boschtv:keep-awake', !!on),
  quit: () => ipcRenderer.send('boschtv:quit'),
  fullScreen: () => ipcRenderer.send('boschtv:full-screen'),
})
