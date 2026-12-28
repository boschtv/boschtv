// Puts VideoLAN's build of VLCKit (LGPL 2.1, linked as a framework of its own) in vendor/. Checked against the
// checksum VideoLAN publishes with it (the MobileVLCKit podspec), so nothing else can take its place.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FILE = 'MobileVLCKit-3.7.3-319ed2c0-79128878.tar.xz'
const SHA256 = '0d04059906962ddc9a7bd1ebaa12e1f9ae85eb2466116a97a2f46886dd27a0a9'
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
  execFileSync('tar', ['-xJf', archive, '-C', work])
  const from = join(work, 'MobileVLCKit-binary', 'MobileVLCKit.xcframework')
  // The debug symbols are four times the size of the player and only help VideoLAN's own debugging.
  for (const [i, part] of ['ios-arm64_armv7_armv7s', 'ios-arm64_i386_x86_64-simulator'].entries()) {
    rmSync(join(from, part, 'dSYMs'), { recursive: true, force: true })
    try {
      execFileSync('/usr/libexec/PlistBuddy', ['-c', `Delete :AvailableLibraries:${i}:DebugSymbolsPath`, join(from, 'Info.plist')], { stdio: 'ignore' })
    } catch {
      // It named none.
    }
  }
  const to = join(vendor, 'MobileVLCKit.xcframework')
  rmSync(to, { recursive: true, force: true })
  renameSync(from, to)
  writeFileSync(stamp, SHA256)
} finally {
  rmSync(work, { recursive: true, force: true })
}
