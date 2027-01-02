// Builds the app for one platform and wraps it the way that platform installs it.
//
//   npm run package -- webos      dist/nl.boschtv.tv_<version>_all.ipk   (app + provider relay service)
//   npm run package -- tizen      dist/BoschTV-tizen-<version>.wgt       (signed with the local profile)
//   npm run package -- vidaa      dist/vidaa-hosting.zip                 (static files to put on a host)
//   npm run package -- desktop    dist/desktop-release/: the Mac, Windows and Linux apps
//                                   (platforms/desktop/scripts/package.mjs; needs `npm ci` there)
//   npm run package -- release    all of them, as the files a release carries, in dist/release/:
//                                   boschtv-lg.ipk, boschtv-samsung.wgt (not signed), boschtv-vidaa.zip,
//                                   boschtv-samsung-update.zip (the same Samsung app as files for the website,
//                                   where installed Samsung apps get their updates),
//                                   and the desktop apps (DESKTOP below; they are made on a Mac only:
//                                   add --no-desktop to leave them out, as CI's Linux job does)
//   add --no-build to wrap the dist/<platform> that is already there
//   add --unsigned (tizen) for a .wgt without a signature: dist/BoschTV-tizen-<version>-unsigned.wgt.
//     A Samsung TV installs only what is signed for that very TV, so a download for everybody cannot be
//     signed here: whoever installs it signs it with their own certificate (docs/install/samsung.md).
//
// The work of each platform is done by the scripts in platforms/<platform>/scripts; this file builds,
// checks that the bundle carries only its own platform's code, runs them and lists what is inside.
// tools/release.sh runs `release` and attaches the files; their names are fixed, so that
// https://github.com/<repo>/releases/latest/download/<name> always is the newest one.

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeUpdate } from './tizen-versions.mjs'

// Node on a Mac needs it for any HTTPS use (the tools may fetch).
if (!process.env.NODE_EXTRA_CA_CERTS && existsSync('/etc/ssl/cert.pem')) process.env.NODE_EXTRA_CA_CERTS = '/etc/ssl/cert.pem'

const root = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const what = args.find((a) => !a.startsWith('-'))
const build = !args.includes('--no-build')
const withDesktop = !args.includes('--no-desktop')

/** A string that only that platform's shell contains: another platform's bundle must not have it. */
const MARKERS = { webos: 'nl.boschtv.tv.relay', tizen: 'tvinputdevice', vidaa: 'Hisense_GetModelName', desktop: 'boschtv-relay://transcode/' }

/** The desktop apps platforms/desktop/scripts/package.mjs makes, by the names a release gives them. */
const DESKTOP = ['boschtv-mac-apple-silicon.dmg', 'boschtv-mac-intel.dmg', 'boschtv-windows.exe', 'boschtv-linux.AppImage', 'boschtv-linux.deb']

if (!what || !(what in MARKERS || what === 'release')) {
  console.error('Usage: npm run package -- webos|tizen|vidaa|desktop|release [--no-build] [--unsigned] [--no-desktop]')
  process.exit(1)
}

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', ...opts })
  if (r.status !== 0) {
    console.error(`${cmd} ${cmdArgs.join(' ')} failed`)
    process.exit(r.status ?? 1)
  }
}

function capture(cmd, cmdArgs, cwd = root) {
  const r = spawnSync(cmd, cmdArgs, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(' ')}: ${r.stderr}`)
  return r.stdout
}

const out = join(root, 'dist')
const version = /^versionName=(.*)$/m.exec(readFileSync(join(root, '..', 'version.properties'), 'utf8'))?.[1]?.trim() ?? '0.0.0'

/** The file `npm run package -- <platform>` leaves in dist/. */
function packageFile(platform, unsigned) {
  if (platform === 'webos') return join(out, `nl.boschtv.tv_${version}_all.ipk`)
  if (platform === 'tizen') return join(out, `BoschTV-tizen-${version}${unsigned ? '-unsigned' : ''}.wgt`)
  if (platform === 'desktop') return join(out, 'desktop-release')
  return join(out, 'vidaa-hosting.zip')
}

/** Builds [platform], checks the bundle, wraps it and lists what is inside. Returns the package's path. */
function pack(platform, unsigned) {
  if (build) {
    // Another build in this folder holds Vite's lock for a few seconds: wait and try again.
    let ok = false
    for (let i = 0; i < 6 && !ok; i++) {
      ok = spawnSync(process.execPath, ['scripts/build.mjs', platform], { cwd: root, stdio: 'inherit' }).status === 0
      if (!ok) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 8000)
    }
    if (!ok) process.exit(1)
  }

  const dist = join(root, 'dist', platform)
  if (!existsSync(join(dist, 'index.html'))) {
    console.error(`dist/${platform}/index.html is missing: build first.`)
    process.exit(1)
  }

  // Prove the bundle is only this platform's: a TV must not carry another TV's code.
  const scripts = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js'))
  const code = scripts.map((f) => readFileSync(join(dist, 'assets', f), 'utf8')).join('\n')
  for (const [other, marker] of Object.entries(MARKERS)) {
    const has = code.includes(marker)
    if (other === platform && !has) {
      console.error(`dist/${platform} does not contain its own shell (${marker}).`)
      process.exit(1)
    }
    if (other !== platform && has) {
      console.error(`dist/${platform} contains ${other} code (${marker}).`)
      process.exit(1)
    }
  }
  console.log(`\nbundle check: dist/${platform} has only the ${platform} shell`)

  mkdirSync(out, { recursive: true })
  const file = packageFile(platform, unsigned)
  // The package of this run and no older one: a script that failed quietly must not pass for one that worked.
  rmSync(file, { recursive: true, force: true })
  if (platform === 'desktop') run(process.execPath, ['scripts/package.mjs'], { cwd: join(root, 'platforms', 'desktop') })
  else run('bash', ['scripts/package.sh', dist].concat(unsigned ? ['--unsigned'] : []), { cwd: join(root, 'platforms', platform) })
  if (!existsSync(file)) {
    console.error(`${file} was not made.`)
    process.exit(1)
  }

  console.log('\nInside the package:')
  if (platform === 'desktop') {
    for (const name of DESKTOP) {
      if (!existsSync(join(file, name))) {
        console.error(`dist/desktop-release/${name} was not made.`)
        process.exit(1)
      }
      console.log(`${name}  ${(statSync(join(file, name)).size / 1048576).toFixed(1)} MB`)
    }
  } else if (platform === 'webos') {
    const tmp = mkdtempSync(join(tmpdir(), 'ipk-'))
    try {
      // An .ipk is an `ar` archive that holds data.tar.gz.
      capture('ar', ['x', file], tmp)
      console.log(summary(capture('tar', ['tzf', join(tmp, 'data.tar.gz')])))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  } else {
    const names = capture('unzip', ['-Z1', file])
    if (platform === 'tizen') {
      // Signed for one TV or for nobody: never the other way round.
      const signed = /^author-signature\.xml$/m.test(names)
      if (signed === unsigned) {
        console.error(unsigned ? `${file} carries a signature.` : `${file} is not signed.`)
        process.exit(1)
      }
    }
    console.log(summary(names))
  }
  return file
}

/** A long list shortened: every folder with how many files it holds, and loose files by name. */
function summary(listing) {
  const folders = new Map()
  const names = []
  for (const line of listing.split('\n')) {
    const path = line.trim().split(/\s+/).pop() ?? ''
    if (!path || path.endsWith('/') || /^(Archive|Length|-+|\d+ files)/.test(path)) continue
    const parts = path.split('/')
    // Cut at the app folder or the service so the first level that matters shows.
    const at = parts.findIndex((p) => p === 'nl.boschtv.tv' || p === 'nl.boschtv.tv.relay')
    const rest = at >= 0 ? parts.slice(at) : parts
    if (rest.length > 2) folders.set(rest.slice(0, 2).join('/') + '/', (folders.get(rest.slice(0, 2).join('/') + '/') ?? 0) + 1)
    else names.push(rest.join('/'))
  }
  return [...names, ...[...folders].map(([f, n]) => `${f}  (${n} files)`)].join('\n')
}

if (what === 'release') {
  // The names a release carries: fixed, without the version, like boschtv.apk.
  const files = [
    ['webos', 'boschtv-lg.ipk'],
    ['tizen', 'boschtv-samsung.wgt'],
    ['vidaa', 'boschtv-vidaa.zip'],
  ]
  const release = join(out, 'release')
  rmSync(release, { recursive: true, force: true })
  mkdirSync(release, { recursive: true })
  for (const [platform, name] of files) copyFileSync(pack(platform, platform === 'tizen'), join(release, name))
  writeUpdate(join(out, 'tizen'), join(out, 'samsung-update'))
  run('zip', ['-qrX', join(release, 'boschtv-samsung-update.zip'), '.'], { cwd: join(out, 'samsung-update') })
  files.push([null, 'boschtv-samsung-update.zip'])
  if (withDesktop) {
    const desktop = pack('desktop', false)
    for (const name of DESKTOP) copyFileSync(join(desktop, name), join(release, name))
  }
  console.log(`\ndist/release/ for ${version}:`)
  for (const name of files.map(([, n]) => n).concat(withDesktop ? DESKTOP : [])) console.log(`  ${name}  ${(statSync(join(release, name)).size / 1048576).toFixed(1)} MB`)
} else {
  pack(what, what === 'tizen' && args.includes('--unsigned'))
}
