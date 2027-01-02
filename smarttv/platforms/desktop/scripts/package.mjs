// Wraps the desktop build (smarttv/dist/desktop) as the files people install, with electron-builder:
//
//   node scripts/package.mjs              all of them
//   node scripts/package.mjs mac linux    only these (mac, win, linux, or one processor: mac-arm64)
//
// Into smarttv/dist/desktop-release/, with fixed names, as a release carries them:
//
//   boschtv-mac-apple-silicon.dmg   Macs with an M chip
//   boschtv-mac-intel.dmg           older Macs
//   boschtv-windows.exe             installs for the user who runs it, without asking for an administrator
//   boschtv-linux.AppImage          runs as it is
//   boschtv-linux.deb               Debian and Ubuntu
//
// None is signed with a certificate (that costs money every year): the Mac app is signed "ad hoc", which an
// M-chip Mac needs to run it at all, and the first start asks the user to allow it (README.md, "Installing").
//
// Each package carries ffmpeg for its own computer (transcode.js), as its own file among the resources,
// fetched by ffmpeg-static's own installer, from where ffmpeg-static fetches it, with its licence beside it.
// Build the page first (`npm run build -- desktop` in smarttv/, with the keys of local.properties):
// smarttv/scripts/package.mjs (`npm run package -- desktop`) does both and checks the bundle.

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import builder from 'electron-builder'
import { DMG } from './dmg-layout.mjs'

// Node on a Mac needs it for any HTTPS use (electron-builder fetches Electron and its tools).
if (!process.env.NODE_EXTRA_CA_CERTS && existsSync('/etc/ssl/cert.pem')) process.env.NODE_EXTRA_CA_CERTS = '/etc/ssl/cert.pem'

const here = fileURLToPath(new URL('..', import.meta.url))
const smarttv = join(here, '..', '..')
const web = join(smarttv, 'dist', 'desktop')
const work = join(smarttv, 'dist', 'desktop-builder')
const out = join(smarttv, 'dist', 'desktop-release')
// PACKAGE_VERSION and PACKAGE_DATA_NAME (the folder the app keeps its things in) are for scripts/try-update.mjs.
const version = process.env.PACKAGE_VERSION ?? /^versionName=(.*)$/m.exec(readFileSync(join(smarttv, '..', 'version.properties'), 'utf8'))?.[1]?.trim() ?? '0.0.0'
// Where the app looks for a new version (update.js): the releases of the repo in local.properties' update.url, as
// the TV apps do (vite.config.ts). Without one the app does not look. UPDATE_BASE overrides it (empty: off).
const local = join(smarttv, '..', 'local.properties')
const updates =
  process.env.UPDATE_BASE ??
  (existsSync(local) ? (/^update\.url=(https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/releases)\//m.exec(readFileSync(local, 'utf8'))?.[1] ?? '') : '')

const { Arch, Platform } = builder

/** What is made: per computer, the electron-builder targets and the names they get. */
const BUILDS = [
  { os: 'mac', platform: 'darwin', arch: 'arm64', targets: { dmg: 'boschtv-mac-apple-silicon.dmg' } },
  { os: 'mac', platform: 'darwin', arch: 'x64', targets: { dmg: 'boschtv-mac-intel.dmg' } },
  { os: 'win', platform: 'win32', arch: 'x64', targets: { nsis: 'boschtv-windows.exe' } },
  { os: 'linux', platform: 'linux', arch: 'x64', targets: { AppImage: 'boschtv-linux.AppImage', deb: 'boschtv-linux.deb' } },
]

/** ffmpeg for [platform]/[arch], with its README and LICENSE beside it: ffmpeg-static's installer, run for that computer. */
function ffmpegFor(platform, arch) {
  // Inside ffmpeg-static's folder, so the installer finds the very packages it was installed with.
  const dir = join(here, 'node_modules', 'ffmpeg-static', '.boschtv', `${platform}-${arch}`)
  const exe = join(dir, platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
  if (existsSync(exe) && existsSync(exe + '.LICENSE')) return exe
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const from = join(here, 'node_modules', 'ffmpeg-static')
  for (const f of ['install.js', 'index.js', 'package.json']) copyFileSync(join(from, f), join(dir, f))
  const r = spawnSync(process.execPath, ['install.js'], {
    cwd: dir,
    stdio: 'inherit',
    env: { ...process.env, npm_config_platform: platform, npm_config_arch: arch },
  })
  if (r.status !== 0 || !existsSync(exe) || !existsSync(exe + '.LICENSE')) {
    console.error(`ffmpeg for ${platform}-${arch} could not be fetched.`)
    process.exit(1)
  }
  return exe
}

/** electron-builder's settings for one computer. */
function settings(b, exe) {
  const exeName = b.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  return {
    appId: 'nl.boschtv.desktop',
    productName: 'BoschTV',
    copyright: 'BoschTV contributors, GPL-3.0 licence',
    extraMetadata: { version, updates, ...(process.env.PACKAGE_DATA_NAME ? { productName: process.env.PACKAGE_DATA_NAME } : {}), homepage: 'https://github.com/boschtv/boschtv', author: 'BoschTV contributors' },
    directories: { output: join(work, `${b.os}-${b.arch}`), buildResources: 'icons' },
    files: ['main.js', 'relay.js', 'transcode.js', 'update.js', 'preload.js', 'package.json'],
    extraResources: [
      { from: web, to: 'web' },
      { from: exe, to: exeName },
      { from: exe + '.LICENSE', to: 'ffmpeg.LICENSE' },
      { from: exe + '.README', to: 'ffmpeg.README' },
    ],
    asar: true,
    // Electron's security checklist: no running as plain Node, no Node flags from outside, the app only from
    // its archive, and no extra rights for file:// pages (the page comes from boschtv://, main.js). Cookie
    // encryption stays off: the app keeps no cookies, and on a Mac signed ad hoc it would ask for the
    // keychain after every update.
    electronFuses: {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      onlyLoadAppFromAsar: true,
      grantFileProtocolExtraPrivileges: false,
      enableEmbeddedAsarIntegrityValidation: b.os === 'mac',
    },
    mac: {
      category: 'public.app-category.entertainment',
      icon: 'icons/icon.png',
      // Ad hoc: an M-chip Mac runs nothing unsigned. Without Apple's certificate there is no hardened runtime.
      identity: '-',
      hardenedRuntime: false,
    },
    // The install window: make-dmg-background.mjs draws the picture, and the window takes its size.
    dmg: {
      artifactName: b.targets.dmg,
      title: 'BoschTV',
      background: 'icons/dmg-background.png',
      iconSize: DMG.iconSize,
      iconTextSize: DMG.textSize,
      contents: [
        { ...DMG.app, type: 'file', name: 'BoschTV.app' },
        { ...DMG.applications, type: 'link', path: '/Applications' },
      ],
    },
    win: { icon: 'icons/icon.png', signExecutable: false },
    nsis: { artifactName: b.targets.nsis, oneClick: true, perMachine: false, shortcutName: 'BoschTV' },
    linux: {
      icon: 'icons/icon.png',
      category: 'AudioVideo',
      synopsis: 'The BoschTV app for watching your IPTV subscription',
      maintainer: 'BoschTV contributors',
      executableName: 'boschtv',
    },
    appImage: { artifactName: b.targets.AppImage },
    deb: { artifactName: b.targets.deb },
    publish: null,
  }
}

const PLATFORMS = { mac: Platform.MAC, win: Platform.WINDOWS, linux: Platform.LINUX }
const ARCHES = { arm64: Arch.arm64, x64: Arch.x64 }

const asked = process.argv.slice(2).filter((a) => !a.startsWith('-'))
for (const a of asked) {
  if (!(a in PLATFORMS) && !BUILDS.some((b) => `${b.os}-${b.arch}` === a)) {
    console.error('Usage: node scripts/package.mjs [mac] [win] [linux] [mac-arm64] …')
    process.exit(1)
  }
}
if (!existsSync(join(web, 'index.html'))) {
  console.error('smarttv/dist/desktop/index.html is missing: run `npm run build -- desktop` in smarttv/ first.')
  process.exit(1)
}
const builds = BUILDS.filter((b) => asked.length === 0 || asked.includes(b.os) || asked.includes(`${b.os}-${b.arch}`))
// Only the files of this run: a build that failed quietly must not pass for one that worked.
rmSync(out, { recursive: true, force: true })
rmSync(work, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

for (const b of builds) {
  console.log(`\n${b.os} ${b.arch}: ${Object.values(b.targets).join(', ')}`)
  const exe = ffmpegFor(b.platform, b.arch)
  await builder.build({
    projectDir: here,
    targets: PLATFORMS[b.os].createTarget(Object.keys(b.targets), ARCHES[b.arch]),
    config: settings(b, exe),
    publish: 'never',
  })
  for (const name of Object.values(b.targets)) {
    const file = join(work, `${b.os}-${b.arch}`, name)
    if (!existsSync(file)) {
      console.error(`${name} was not made.`)
      process.exit(1)
    }
    copyFileSync(file, join(out, name))
  }
}

console.log(`\ndist/desktop-release/ for ${version}:`)
for (const b of builds) for (const name of Object.values(b.targets)) console.log(`  ${name}  ${(statSync(join(out, name)).size / 1048576).toFixed(1)} MB`)
