// Puts VideoLAN's build of VLCKit (LGPL 2.1, linked as a framework of its own) in vendor/. Checked against the
// checksum VideoLAN publishes with it (Package.swift of its tag 4.0.0-b1), so nothing else can take its place.
// 4.0 is a beta: 3.7, the last finished version, has no picture in picture.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FILE = 'VLCKit-4.0-20261217-1231.zip'
const SHA256 = 'e591ce378ebcb8ee3f8d1317b880cfd9aa40d52a5572a1cf322c8b90de681270'
const PARTS = ['ios-arm64', 'ios-arm64_x86_64-simulator']
const here = dirname(fileURLToPath(import.meta.url))
const vendor = join(here, 'vendor')
const stamp = join(vendor, 'version')

// The app's font, for the subtitles VLC draws.
mkdirSync(join(here, 'Sources/BoschPlayer/Resources'), { recursive: true })
copyFileSync(join(here, '../../../../app/src/main/res/font/geist.ttf'), join(here, 'Sources/BoschPlayer/Resources/geist.ttf'))

if (existsSync(stamp) && readFileSync(stamp, 'utf8') === SHA256) process.exit(0)
mkdirSync(vendor, { recursive: true })
const work = mkdtempSync(join(vendor, 'fetch-'))
try {
  // A copy downloaded before may be given: node fetch-vlckit.mjs path/to/it.
  let archive = process.argv[2]
  if (!archive) {
    archive = join(work, FILE)
    console.log('Fetching VLCKit from download.videolan.org ...')
    execFileSync('curl', ['-fL', '--retry', '3', '-o', archive, 'https://download.videolan.org/pub/cocoapods/prod/' + FILE], { stdio: 'inherit' })
  }
  const hash = createHash('sha256')
  for await (const piece of createReadStream(archive)) hash.update(piece)
  if (hash.digest('hex') !== SHA256) throw new Error('VLCKit: the download is not the file VideoLAN published')
  // Only the iPhone's parts of it, without the debug symbols: those are far larger than the player.
  execFileSync('unzip', ['-q', archive, 'VLCKit.xcframework/Info.plist', ...PARTS.map((part) => `VLCKit.xcframework/${part}/*`), '-x', '*/dSYMs/*', '-d', work])
  const from = join(work, 'VLCKit.xcframework')
  // Its list names the other parts too (Mac, Apple TV, watch).
  const list = join(from, 'Info.plist')
  const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', list], { encoding: 'utf8' }))
  plist.AvailableLibraries = plist.AvailableLibraries.filter((it) => PARTS.includes(it.LibraryIdentifier))
  if (plist.AvailableLibraries.length !== PARTS.length) throw new Error('VLCKit: the iPhone parts are not in it')
  for (const it of plist.AvailableLibraries) delete it.DebugSymbolsPath
  writeFileSync(list, JSON.stringify(plist))
  execFileSync('plutil', ['-convert', 'xml1', list])
  const to = join(vendor, 'VLCKit.xcframework')
  rmSync(join(vendor, 'MobileVLCKit.xcframework'), { recursive: true, force: true })
  rmSync(to, { recursive: true, force: true })
  renameSync(from, to)
  writeFileSync(stamp, SHA256)
} finally {
  rmSync(work, { recursive: true, force: true })
}
