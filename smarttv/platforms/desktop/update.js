// The desktop app brings itself up to date (src/platform/desktopUpdate.ts asks; the window and the texts are
// the shared app's). Everything here works without a paid certificate, so Electron's own updater is not used:
// on a Mac that one needs Apple's.
//
// A release carries desktop.json (tools/desktop-release.py): the version, and the sha256 of every package. The
// app fetches it from the address it was packaged with (package.json "updates", scripts/package.mjs), downloads
// the package for this computer, checks the sha256, and then:
//   Mac       copies the app out of the .dmg, checks it, puts it where the running one is, and starts it
//   Windows   runs the installer silently; that closes the app, installs and starts it again
//   AppImage  puts the new file where the running one is, and starts it
//   .deb      installs it with the computer's own password window (pkexec), and starts it again
// The old version stays in place until the new one is complete and checked, and comes back when the last step
// fails. When the computer says no, the page offers to open the downloaded package (open()).

'use strict'

const { execFile, spawn } = require('node:child_process')
const { createHash } = require('node:crypto')
const path = require('node:path')
const { promisify } = require('node:util')
// Electron's own fs looks inside .asar files; here they are just files to move and delete.
const fs = (() => {
  try {
    return require('original-fs')
  } catch {
    return require('node:fs')
  }
})()

const run = promisify(execFile)
const APP_ID = 'nl.boschtv.desktop'

/** True when version [a] ("2.50.0") is newer than [b]. */
function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split('.').map((n) => parseInt(n, 10) || 0))
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** Which package this computer runs, and how it is replaced; null when the app cannot tell. */
function kindOf({ platform, arch, env, execPath }) {
  if (platform === 'darwin') return { how: 'mac', file: arch === 'arm64' ? 'boschtv-mac-apple-silicon.dmg' : 'boschtv-mac-intel.dmg' }
  if (platform === 'win32') return { how: 'windows', file: 'boschtv-windows.exe' }
  if (platform !== 'linux') return null
  if (env.APPIMAGE) return { how: 'appimage', file: 'boschtv-linux.AppImage' }
  return execPath.startsWith('/opt/') ? { how: 'deb', file: 'boschtv-linux.deb' } : null
}

/** What desktop.json offers for [file]: null unless it is complete and newer than [running]. */
function readRelease(json, file, running) {
  const version = json?.version
  const sha256 = json?.files?.[file]?.sha256
  // The version becomes part of an address and a file name.
  if (typeof version !== 'string' || !/^\d+(\.\d+){1,3}$/.test(version)) return null
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256)) return null
  if (!isNewer(version, running)) return null
  return { version, sha256: sha256.toLowerCase(), notes: typeof json.notes === 'string' ? json.notes : null }
}

/** Downloads [url] to [to]; throws, and leaves nothing, unless its sha256 is [sha256]. */
async function download(fetch, url, sha256, to, progress) {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status)
  const total = Number(res.headers.get('content-length')) || 0
  const hash = createHash('sha256')
  const part = to + '.part'
  const out = await fs.promises.open(part, 'w')
  let got = 0
  try {
    for await (const chunk of res.body) {
      hash.update(chunk)
      await out.writeFile(chunk)
      got += chunk.length
      if (total > 0) progress(Math.min(1, got / total))
    }
  } catch (e) {
    await out.close()
    await fs.promises.rm(part, { force: true })
    throw e
  }
  await out.close()
  if (hash.digest('hex') !== sha256) {
    await fs.promises.rm(part, { force: true })
    throw new Error('the download is not the file of this release')
  }
  await fs.promises.rename(part, to)
}

/** Puts [fresh] where [current] is. [current] goes to [aside], and comes back when that fails. */
async function swap(current, fresh, aside) {
  await fs.promises.rename(current, aside)
  try {
    await fs.promises.rename(fresh, current)
  } catch (e) {
    await fs.promises.rename(aside, current)
    throw e
  }
}

/** The .app the running program [execPath] is in; throws when it cannot be replaced there. */
async function bundleOf(execPath) {
  const bundle = path.resolve(execPath, '..', '..', '..')
  if (!bundle.endsWith('.app')) throw new Error('not running from an app')
  // Opened from the download without moving it first: macOS runs a read-only copy from a place of its own.
  if (bundle.includes('/AppTranslocation/')) throw new Error('the app is not in the Applications folder')
  await fs.promises.access(path.dirname(bundle), fs.constants.W_OK)
  await fs.promises.access(bundle, fs.constants.W_OK)
  return bundle
}

/** The app in [dmg], copied into [dir] and checked: whole, ours, and [version]. */
async function unpackMac(dmg, dir, version) {
  const mount = path.join(dir, 'mount')
  const fresh = path.join(dir, 'BoschTV.app')
  await fs.promises.mkdir(mount, { recursive: true })
  await run('/usr/bin/hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount])
  try {
    await run('/usr/bin/ditto', [path.join(mount, 'BoschTV.app'), fresh])
  } finally {
    await run('/usr/bin/hdiutil', ['detach', mount, '-force']).catch(() => undefined)
  }
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', fresh])
  const read = async (key) => (await run('/usr/bin/plutil', ['-extract', key, 'raw', path.join(fresh, 'Contents', 'Info.plist')])).stdout.trim()
  if ((await read('CFBundleIdentifier')) !== APP_ID || (await read('CFBundleShortVersionString')) !== version) throw new Error('not the app that was expected')
  return fresh
}

/** Starts [command] once this process has ended: a second copy beside the first would close itself. */
function startAfterQuit(command, env = process.env) {
  const wait = 'while kill -0 "$0" 2>/dev/null; do sleep 0.2; done; exec "$@"'
  const start = (stdio) => spawn('/bin/sh', ['-c', wait, String(process.pid), ...command], { detached: true, stdio, env }).unref()
  if (process.platform !== 'linux') return start('ignore')
  // On Linux a program started from here inherits files this one has open. One of them keeps the old AppImage
  // mounted, with a process of its own, for as long as the new version runs. So every one becomes /dev/null.
  const nothing = fs.openSync('/dev/null', 'r+')
  try {
    const last = Math.max(...fs.readdirSync('/proc/self/fd').map(Number))
    start(new Array(last + 1).fill(nothing))
  } finally {
    fs.closeSync(nothing)
  }
}

/** Starts a program that goes on without this one; throws when the computer does not let it start. */
function startAway(file, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/**
 * [base] is the releases' address (https://github.com/<owner>/<repo>/releases), [dir] a folder of its own,
 * [idle] settles once nothing plays, [quit] ends the app, [show] opens a file with the computer's own program.
 */
function createUpdater({ base, running, dir, fetch, idle, quit, show, computer = process }) {
  const kind = kindOf(computer)
  let found = null
  let file = null
  let busy = false

  const install = {
    async mac(version) {
      const bundle = await bundleOf(computer.execPath)
      const fresh = await unpackMac(file, dir, version)
      await idle()
      await swap(bundle, fresh, path.join(dir, 'old.app'))
      startAfterQuit(['/usr/bin/open', '-n', bundle])
    },
    async windows() {
      await idle()
      // electron-builder's installer: silent, as an update, and start the app afterwards.
      await startAway(file, ['--updated', '/S', '--force-run'])
    },
    async appimage() {
      const current = computer.env.APPIMAGE
      // Beside the running one: a rename only works on the same disk.
      const fresh = current + '.new'
      try {
        await fs.promises.copyFile(file, fresh)
        await fs.promises.chmod(fresh, 0o755)
        await idle()
        await fs.promises.rename(fresh, current)
      } catch (e) {
        await fs.promises.rm(fresh, { force: true }).catch(() => undefined)
        throw e
      }
      // Without what the running AppImage set for itself.
      const { APPIMAGE: _a, APPDIR: _d, ARGV0: _v, OWD: _o, ...env } = computer.env
      startAfterQuit([current], env)
    },
    async deb() {
      await idle()
      await run('pkexec', ['dpkg', '-i', file])
      startAfterQuit([computer.execPath])
    },
  }

  return {
    enabled: base !== '' && kind !== null,

    /** Clears what the last update left: the old version and the package. */
    async tidy() {
      // Windows' installer may still be running from there when it starts the new version: tried again for a while.
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 1000 }).catch(() => undefined)
    },

    /** { version, notes } when a newer one is out, null when not. Throws when it could not be asked. */
    async check() {
      const res = await fetch(base + '/latest/download/desktop.json', { cache: 'no-store' })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const release = readRelease(await res.json(), kind.file, running)
      if (!busy) found = release
      return release && { version: release.version, notes: release.notes }
    },

    /** Downloads and installs what [check] found, then ends the app. { stage, message } when that failed. */
    async install(progress, installing) {
      if (!found || busy) return { stage: 'download', message: 'nothing to install' }
      busy = true
      const { version, sha256 } = found
      let stage = 'download'
      try {
        file = null
        await fs.promises.rm(dir, { recursive: true, force: true })
        await fs.promises.mkdir(dir, { recursive: true })
        const to = path.join(dir, kind.file)
        await download(fetch, `${base}/download/v${version}/${kind.file}`, sha256, to, progress)
        file = to
        stage = 'install'
        installing()
        await install[kind.how](version)
        quit()
        return null
      } catch (e) {
        return { stage, message: String(e?.message ?? e) }
      } finally {
        busy = false
      }
    },

    /** Opens the downloaded package, to install it by hand. False when there is none or it did not open. */
    async open() {
      return file !== null && fs.existsSync(file) && (await show(file))
    },
  }
}

module.exports = { createUpdater, isNewer, kindOf, readRelease, download, swap, unpackMac }
