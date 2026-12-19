// The desktop app (Mac, Windows, Linux): one window showing the same app as the TVs, built for the desktop
// (`npm run build -- desktop` in smarttv/, into dist/desktop). This file only makes the window and does
// for the page what a browser page may not do itself (relay.js, transcode.js, keeping the computer awake,
// quitting).

'use strict'

const { app, BrowserWindow, Menu, ipcMain, net, powerSaveBlocker, protocol, shell } = require('electron')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const relay = require('./relay')
const transcode = require('./transcode')

// The page's own files: next to the app when packaged (electron-builder extraResources), the build output
// while developing.
const WEB = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', '..', 'dist', 'desktop')
// The packaged app's ffmpeg, for its own platform, is beside the page's files (scripts/package.mjs).
if (app.isPackaged) transcode.useFfmpeg(path.join(process.resourcesPath, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'))

// The page comes from boschtv://app/, not from file://: a page from files gets rights a browser page has not
// (Electron's security checklist), and what the app keeps (profiles, history, the catalog) belongs to the
// page's address, so that address must never change.
const SCHEME = 'boschtv'
const PAGE = SCHEME + '://app/index.html'

protocol.registerSchemesAsPrivileged([
  // A web address of its own: storage, fetch.
  { scheme: SCHEME, privileges: { standard: true, supportFetchAPI: true } },
  // The relay's addresses behave like web addresses: fetch and XHR may ask them (with CORS), video may stream them.
  { scheme: relay.SCHEME, privileges: { standard: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
])

/** A file of the page; nothing outside its folder. */
function serveFile(request) {
  const url = new URL(request.url)
  const file = path.normalize(path.join(WEB, decodeURIComponent(url.pathname)))
  if (url.host !== 'app' || file.indexOf(WEB + path.sep) !== 0) return new Response('Not found', { status: 404 })
  return net.fetch(pathToFileURL(file).href)
}

// The tests start the app with a profile of their own (e2e/desktop.spec.ts), never the viewer's.
if (process.env.BOSCHTV_USER_DATA) app.setPath('userData', process.env.BOSCHTV_USER_DATA)

// One window: a second start brings the first one forward.
if (!app.requestSingleInstanceLock()) app.quit()

let window = null
let awake = null

function osName() {
  if (process.platform === 'darwin') return { os: 'macOS ' + process.getSystemVersion(), model: 'Mac' }
  if (process.platform === 'win32') return { os: 'Windows ' + os.release(), model: 'Windows PC' }
  return { os: 'Linux ' + os.release(), model: 'Linux PC' }
}

function createWindow() {
  window = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 640,
    minHeight: 360,
    title: 'BoschTV',
    // The page's own background (src/global.css), so a new window does not flash white.
    backgroundColor: '#0a0a24',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // A film keeps playing at full speed in a window behind others.
      backgroundThrottling: false,
    },
  })
  // The app has one page: links that would leave it open in the browser instead.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (e, url) => {
    if (url.split('#')[0] !== PAGE) e.preventDefault()
  })
  window.on('closed', () => {
    window = null
  })
  window.loadURL(PAGE)
}

ipcMain.on('boschtv:info', (e) => {
  e.returnValue = osName()
})
ipcMain.on('boschtv:keep-awake', (_e, on) => {
  // While a video plays: no screensaver, no sleeping display (Android: FLAG_KEEP_SCREEN_ON).
  if (on && awake === null) awake = powerSaveBlocker.start('prevent-display-sleep')
  if (!on && awake !== null) {
    powerSaveBlocker.stop(awake)
    awake = null
  }
})
ipcMain.on('boschtv:quit', () => app.quit())

app.on('second-instance', () => {
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.focus()
})

app.whenReady().then(() => {
  protocol.handle(SCHEME, serveFile)
  // boschtv-relay://fetch/… the provider relay, boschtv-relay://transcode/… film sound made playable.
  protocol.handle(relay.SCHEME, (request) => (new URL(request.url).host === 'transcode' ? transcode.handle(request) : relay.handle(request)))
  // The usual menus (the Mac's app menu, copy and paste, full screen, zoom stays out: the app scales itself).
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }])] },
      { role: 'windowMenu' },
    ]),
  )
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => app.quit())
