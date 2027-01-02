// The desktop app (Mac, Windows, Linux): one window showing the same app as the TVs, built for the desktop
// (`npm run build -- desktop` in smarttv/, into dist/desktop). This file only makes the window and does
// for the page what a browser page may not do itself (relay.js, transcode.js, keeping the computer awake,
// quitting).

'use strict'

const { app, BrowserWindow, Menu, ipcMain, net, powerSaveBlocker, protocol, screen, shell } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const relay = require('./relay')
const transcode = require('./transcode')
const { createUpdater } = require('./update')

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

/**
 * How the window was left (its place and size, maximized, full screen): it opens that way again. The
 * first time it fills the screen, as an app for watching should.
 */
const windowFile = () => path.join(app.getPath('userData'), 'window.json')

function savedWindow() {
  try {
    const saved = JSON.parse(fs.readFileSync(windowFile(), 'utf8'))
    const b = saved.bounds
    // Only on a screen that is still there.
    const inside = (a) => b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height
    return screen.getAllDisplays().some((d) => inside(d.workArea)) ? saved : null
  } catch {
    return null
  }
}

function saveWindow() {
  if (!window) return
  const state = { bounds: window.getNormalBounds(), maximized: window.isMaximized(), fullScreen: window.isFullScreen() }
  try {
    fs.writeFileSync(windowFile(), JSON.stringify(state))
  } catch {
    // Not kept: it opens filling the screen next time.
  }
}

function createWindow() {
  const saved = savedWindow()
  window = new BrowserWindow({
    ...(saved ? saved.bounds : { width: 1280, height: 720 }),
    show: false,
    minWidth: 640,
    minHeight: 360,
    title: 'BoschTV',
    // The page's own background (src/global.css), so a new window does not flash white.
    backgroundColor: '#0a0d22',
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
  if (!saved || saved.maximized) window.maximize()
  if (saved?.fullScreen) window.setFullScreen(true)
  window.once('ready-to-show', () => window.show())
  window.on('close', saveWindow)
  window.on('closed', () => {
    window = null
  })
  window.loadURL(PAGE)
}

// New versions (update.js). Only a packaged app knows where to look (scripts/package.mjs writes "updates"), and
// only the app itself is replaced: what it keeps is elsewhere.
const updater = createUpdater({
  base: app.isPackaged ? (require('./package.json').updates ?? '') : '',
  running: app.getVersion(),
  dir: path.join(app.getPath('userData'), 'update'),
  fetch: (url, init) => net.fetch(url, init),
  // Never in the middle of a film: the computer is kept awake exactly while something plays.
  idle: async () => {
    while (awake !== null) await new Promise((r) => setTimeout(r, 1000))
  },
  quit: () => app.quit(),
  show: async (file) => (await shell.openPath(file)) === '',
})

ipcMain.on('boschtv:info', (e) => {
  e.returnValue = { ...osName(), updates: updater.enabled }
})
ipcMain.handle('boschtv:update-check', () => updater.check())
ipcMain.handle('boschtv:update-install', (e) =>
  updater.install(
    (p) => e.sender.send('boschtv:update-progress', p),
    () => e.sender.send('boschtv:update-progress', 'installing'),
  ),
)
ipcMain.handle('boschtv:update-open', () => updater.open())
ipcMain.on('boschtv:keep-awake', (_e, on) => {
  // While a video plays: no screensaver, no sleeping display (Android: FLAG_KEEP_SCREEN_ON).
  if (on && awake === null) awake = powerSaveBlocker.start('prevent-display-sleep')
  if (!on && awake !== null) {
    powerSaveBlocker.stop(awake)
    awake = null
  }
})
ipcMain.on('boschtv:quit', () => app.quit())
ipcMain.on('boschtv:full-screen', () => {
  if (window) window.setFullScreen(!window.isFullScreen())
})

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
  void updater.tidy()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => app.quit())
