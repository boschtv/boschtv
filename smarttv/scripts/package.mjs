// Builds the app for one TV platform and wraps it the way that TV installs it.
//
//   npm run package -- webos      dist/nl.boschtv.tv_<version>_all.ipk   (app + provider relay service)
//   npm run package -- tizen      dist/BoschTV-tizen-<version>.wgt       (signed with the local profile)
//   npm run package -- vidaa      dist/vidaa-hosting.zip                 (static files to put on a host)
//   add --no-build to wrap the dist/<platform> that is already there
//
// The work of each platform is done by the scripts in platforms/<platform>/scripts; this file builds,
// checks that the bundle carries only its own platform's code, runs them and lists what is inside.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// This Mac's Node needs it for any HTTPS use (the tools may fetch).
process.env.NODE_EXTRA_CA_CERTS ??= '/etc/ssl/cert.pem'

const root = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const platform = args.find((a) => !a.startsWith('-'))
const build = !args.includes('--no-build')

/** A string that only that platform's shell contains: another platform's bundle must not have it. */
const MARKERS = { webos: 'nl.boschtv.tv.relay', tizen: 'tvinputdevice', vidaa: 'Hisense_GetModelName' }

if (!platform || !(platform in MARKERS)) {
  console.error('Usage: npm run package -- webos|tizen|vidaa [--no-build]')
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

const dir = join(root, 'platforms', platform)
const out = join(root, 'dist')
mkdirSync(out, { recursive: true })
const version = /^versionName=(.*)$/m.exec(readFileSync(join(root, '..', 'version.properties'), 'utf8'))?.[1]?.trim() ?? '0.0.0'

run('bash', ['scripts/package.sh', dist], { cwd: dir })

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

console.log('\nInside the package:')
if (platform === 'webos') {
  const file = join(out, `nl.boschtv.tv_${version}_all.ipk`)
  const tmp = mkdtempSync(join(tmpdir(), 'ipk-'))
  try {
    // An .ipk is an `ar` archive that holds data.tar.gz.
    capture('ar', ['x', file], tmp)
    console.log(summary(capture('tar', ['tzf', join(tmp, 'data.tar.gz')])))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
} else if (platform === 'tizen') {
  console.log(summary(capture('unzip', ['-Z1', join(out, `BoschTV-tizen-${version}.wgt`)])))
} else {
  console.log(summary(capture('unzip', ['-Z1', join(out, 'vidaa-hosting.zip')])))
}
