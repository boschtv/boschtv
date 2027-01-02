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
  // New versions (update.js); null where the app does not look for them (not packaged, or a fork without releases).
  update: info.updates
    ? {
        check: () => ipcRenderer.invoke('boschtv:update-check'),
        // [progress] gets 0..1 while it downloads, then 'installing'.
        install: (progress) => {
          const told = (_e, p) => progress(p)
          ipcRenderer.on('boschtv:update-progress', told)
          return ipcRenderer.invoke('boschtv:update-install').finally(() => ipcRenderer.removeListener('boschtv:update-progress', told))
        },
        open: () => ipcRenderer.invoke('boschtv:update-open'),
      }
    : null,
})
