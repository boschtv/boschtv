// Lets a real, packaged desktop app bring itself up to date, on this computer:
//
//   node scripts/try-update.mjs mac|windows|appimage|deb
//
// Packages two versions that look for releases on this computer, serves the newer one as a release, installs the
// older one, has it update, and checks that the newer one is in its place and was started. The test app keeps its
// things in a folder of its own, never the viewer's. On a Mac and for the AppImage it is installed in a temporary
// folder; the Windows installer and the .deb replace an installed BoschTV, so those two only run in CI.

import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const KINDS = {
  mac: { build: `mac-${process.arch}`, file: process.arch === 'arm64' ? 'boschtv-mac-apple-silicon.dmg' : 'boschtv-mac-intel.dmg', on: 'darwin' },
  windows: { build: 'win', file: 'boschtv-windows.exe', on: 'win32', ciOnly: true },
  appimage: { build: 'linux', file: 'boschtv-linux.AppImage', on: 'linux' },
  deb: { build: 'linux', file: 'boschtv-linux.deb', on: 'linux', ciOnly: true },
}
const kind = process.argv[2]
const k = KINDS[kind]
if (!k || k.on !== process.platform) throw new Error('Usage, on that computer: node scripts/try-update.mjs mac|windows|appimage|deb')
if (k.ciOnly && !process.env.CI) throw new Error(`${kind} would replace the BoschTV installed here; it only runs in CI`)

const OLD = '0.0.1'
const NEW = '0.0.2'
const NAME = 'BoschTV Update Test'
const PORT = 8197
const DEBUG = 9337
const here = fileURLToPath(new URL('..', import.meta.url))
const smarttv = join(here, '..', '..')
const tmp = mkdtempSync(join(tmpdir(), 'boschtv-try-update-'))
const data = { darwin: join(homedir(), 'Library', 'Application Support'), win32: process.env.APPDATA ?? '', linux: process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config') }[process.platform]
const kept = join(data, NAME)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(what, seconds, test) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) {
    const r = await test()
    if (r) return r
  }
  throw new Error(`waited ${seconds} s for: ${what}`)
}
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

// The page itself does not matter here; an empty one will do where it was not built.
const page = join(smarttv, 'dist', 'desktop', 'index.html')
if (!existsSync(page)) {
  mkdirSync(join(page, '..'), { recursive: true })
  writeFileSync(page, '<!doctype html><title>BoschTV</title>')
}

// CSC_FOR_PULL_REQUEST: electron-builder leaves a pull request's Mac app unsigned, which the updater rightly
// refuses. There is no certificate to protect: a release is signed ad hoc too.
function make(version) {
  const r = spawnSync(process.execPath, ['scripts/package.mjs', k.build], {
    cwd: here,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, CSC_FOR_PULL_REQUEST: 'true', PACKAGE_VERSION: version, PACKAGE_DATA_NAME: NAME, UPDATE_BASE: `http://127.0.0.1:${PORT}/releases` },
  })
  if (r.status !== 0) throw new Error('packaging failed')
  const to = join(tmp, version + '-' + k.file)
  copyFileSync(join(smarttv, 'dist', 'desktop-release', k.file), to)
  return to
}

const flags = [`--remote-debugging-port=${DEBUG}`]
const away = (file, args, env = process.env) => spawn(file, args, { detached: true, stdio: 'ignore', env }).unref()
const windowsApp = () => {
  const programs = join(process.env.LOCALAPPDATA ?? '', 'Programs')
  for (const d of existsSync(programs) ? readdirSync(programs) : []) if (existsSync(join(programs, d, 'BoschTV.exe'))) return join(programs, d, 'BoschTV.exe')
  return null
}
const bundle = join(tmp, 'Applications', 'BoschTV.app')
const image = join(tmp, 'boschtv.AppImage')

/** Installs and starts the old version; the version that is installed now; whether it runs; and its end. */
const how = {
  mac: {
    start(file) {
      const mount = join(tmp, 'mount')
      mkdirSync(mount)
      mkdirSync(join(tmp, 'Applications'))
      execFileSync('hdiutil', ['attach', file, '-nobrowse', '-readonly', '-mountpoint', mount])
      execFileSync('ditto', [join(mount, 'BoschTV.app'), bundle])
      execFileSync('hdiutil', ['detach', mount, '-force'])
      execFileSync('open', ['-n', bundle, '--args', ...flags])
    },
    version: () => execFileSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' }).trim(),
    runs: () => spawnSync('pgrep', ['-f', bundle + '/Contents/MacOS/BoschTV']).status === 0,
    stop: () => spawnSync('pkill', ['-f', bundle]),
  },
  windows: {
    start(file) {
      execFileSync(file, ['/S'])
      away(windowsApp(), flags)
    },
    version: () => windowsApp() && execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${windowsApp()}').VersionInfo.ProductVersion`], { encoding: 'utf8' }).trim().replace(/^(\d+\.\d+\.\d+)\.0$/, '$1'),
    runs: () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq BoschTV.exe'], { encoding: 'utf8' }).includes('BoschTV.exe'),
    stop: () => spawnSync('taskkill', ['/F', '/IM', 'BoschTV.exe']),
  },
  appimage: {
    start(file) {
      copyFileSync(file, image)
      chmodSync(image, 0o755)
      away(image, flags)
    },
    version: () => (sha(image) === sha(fresh) ? NEW : OLD),
    // The AppImage starts the program in it from a folder of its own.
    runs: () => spawnSync('pgrep', ['-f', '/tmp/.mount_.*boschtv']).status === 0,
    stop: () => spawnSync('pkill', ['-f', '/tmp/.mount_']),
  },
  deb: {
    start(file) {
      execFileSync('sudo', ['apt-get', 'install', '-y', '-q', file], { stdio: 'inherit' })
      // No one is here to type a password in pkexec's window: sudo stands in for it.
      const bin = join(tmp, 'bin')
      mkdirSync(bin)
      writeFileSync(join(bin, 'pkexec'), '#!/bin/sh\nexec sudo -n "$@"\n', { mode: 0o755 })
      away('/opt/BoschTV/boschtv', flags, { ...process.env, PATH: bin + ':' + process.env.PATH })
    },
    version: () => execFileSync('dpkg-query', ['-W', '-f=${Version}', 'boschtv-desktop'], { encoding: 'utf8' }).trim(),
    runs: () => spawnSync('pgrep', ['-f', '/opt/BoschTV/boschtv']).status === 0,
    stop: () => spawnSync('pkill', ['-f', '/opt/BoschTV/boschtv']),
  },
}[kind]

/** Runs [expression] in the app's page, through its debugging port. */
async function inPage(expression) {
  const target = await until('the app to open', 60, async () => {
    const list = await fetch(`http://127.0.0.1:${DEBUG}/json`).then((r) => r.json(), () => [])
    return list.find((t) => t.type === 'page' && t.url.startsWith('boschtv://'))
  })
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((ok, no) => ((socket.onopen = ok), (socket.onerror = no)))
  return new Promise((ok, no) => {
    setTimeout(() => no(new Error('no answer within 120 s to: ' + expression)), 120_000).unref()
    socket.onmessage = (m) => {
      const { id, result } = JSON.parse(m.data)
      if (id === 1) ok(result.exceptionDetails ? { thrown: result.exceptionDetails.exception?.description } : result.result.value)
    }
    // The app ends when the update worked, and its socket with it: on Windows that is an error, not a close.
    // Whether it really worked is checked afterwards, by what is installed and running.
    socket.onclose = socket.onerror = () => ok('closed')
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  })
}

console.log(`Packaging ${OLD} and ${NEW} (${kind})`)
const old = make(OLD)
const fresh = make(NEW)
const release = { version: NEW, notes: 'Test', files: { [k.file]: { sha256: sha(fresh) } } }
const server = createServer((req, res) => {
  console.log('  asked: ' + req.url)
  if (req.url === '/releases/latest/download/desktop.json') return res.end(JSON.stringify(release))
  if (req.url !== `/releases/download/v${NEW}/${k.file}`) return res.writeHead(404).end()
  res.writeHead(200, { 'content-length': statSync(fresh).size })
  createReadStream(fresh).pipe(res)
}).listen(PORT, '127.0.0.1')

let failed = null
try {
  rmSync(kept, { recursive: true, force: true })
  how.start(old)
  // The page can be listed a moment before it has loaded.
  await until('the page to load', 60, async () => (await inPage("typeof boschtvDesktop === 'object' && document.readyState === 'complete'")) === true)
  const found = await inPage('boschtvDesktop.update.check()')
  console.log('found: ' + JSON.stringify(found))
  if (found?.version !== NEW) throw new Error('the old version did not find the new one')
  if (how.version() !== OLD) throw new Error('the old version is not what was installed')
  const began = Date.now()
  const answer = await inPage('boschtvDesktop.update.install((p) => { window.updateProgress = p })')
  console.log('install: ' + JSON.stringify(answer))
  // 'closed' or null: the app is ending. Anything else is what went wrong.
  if (answer !== 'closed' && answer != null) throw new Error('the app did not install it')
  await until('the new version in place', 120, () => {
    try {
      return how.version() === NEW
    } catch {
      return false // Windows: between removing the old one and placing the new one.
    }
  })
  // A starting app clears what the update left, so this folder goes once the new version has really started.
  await until('the new version to start', 90, () => !existsSync(join(kept, 'update')) && how.runs())
  // Only the old version was started with these flags.
  if (process.platform !== 'win32') await until('the old version to be gone', 30, () => spawnSync('pgrep', ['-f', `remote-debugging-port=${DEBUG}`]).status === 1)
  await sleep(5000)
  if (!how.runs()) throw new Error('the new version did not stay open')
  console.log(`OK: ${kind} went from ${OLD} to ${NEW} and started again, in ${Math.round((Date.now() - began) / 1000) - 5} s`)
} catch (e) {
  failed = e
}
if (failed) {
  console.error(failed)
  // How far it got.
  const look = (what, get) => Promise.race([Promise.resolve().then(get), sleep(10_000).then(() => 'no answer')]).then((r) => console.error(what + ': ' + r), (e) => console.error(what + ': ' + e.message))
  await look('installed', () => how.version())
  await look('update folder', () => (existsSync(join(kept, 'update')) ? readdirSync(join(kept, 'update')).map((f) => f + ' ' + statSync(join(kept, 'update', f)).size).join(', ') : 'gone'))
  await look('programs', () => (process.platform === 'win32' ? execFileSync('tasklist', { encoding: 'utf8' }) : execFileSync('ps', ['-eo', 'pid,ppid,stat,args'], { encoding: 'utf8' })).split('\n').filter((l) => /boschtv|kill -0|dpkg|pkexec/i.test(l)).map((l) => '\n  ' + l.slice(0, 200)).join(''))
  await look('progress', () => inPage('String(window.updateProgress)'))
}
how.stop()
server.close()
await sleep(2000)
for (const dir of [kept, tmp]) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 })
  } catch (e) {
    console.error('left behind: ' + dir + ' (' + e.code + ')')
  }
}
process.exit(failed ? 1 : 0)
