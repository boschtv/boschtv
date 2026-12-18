// Fetches the emoji the Android app uses as pictures. Run by hand, from smarttv/:
//
//   export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem   # where Node needs it
//   node scripts/gen/fetch_emoji.mjs [--force]
//
// Android 14 draws emoji with Noto Color Emoji v2.038; the same drawings are published as SVG files in
// googlefonts/noto-emoji at that tag. Each emoji the Kotlin sources and string resources use is downloaded into
// public/emoji/<hex>.svg (kept in git, byte for byte) and the licence (Apache 2.0) into licenses/NotoEmoji-Apache-2.0.txt.
// A file that is already there is not fetched again, unless --force. The build (scripts/gen/emoji.mjs) only checks.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { emojiDir, usedEmoji } from './emoji.mjs'
import { repo } from './util.mjs'

const TAG = 'v2.038'
const BASE = `https://raw.githubusercontent.com/googlefonts/noto-emoji/${TAG}`
const force = process.argv.includes('--force')

async function get(url) {
  const r = await fetch(url)
  if (!r.ok) return null
  return Buffer.from(await r.arrayBuffer())
}

mkdirSync(emojiDir, { recursive: true })
const used = usedEmoji()
let fetched = 0
let bytes = 0
const failed = []
for (const [key, e] of used) {
  const dest = join(emojiDir, `${key}.svg`)
  if (existsSync(dest) && !force) { bytes += readFileSync(dest).length; continue }
  // Noto leaves the variation selector out of a file name (checked for every emoji the app uses at v2.038).
  const names = [key]
  let body = null
  for (const n of [...new Set(names)]) {
    body = await get(`${BASE}/svg/emoji_u${n}.svg`)
    if (body && body.toString('utf8', 0, 400).indexOf('<svg') < 0 && body.toString('utf8', 0, 400).indexOf('<?xml') < 0) body = null
    if (body) break
  }
  if (!body) { failed.push(`${e.text} (${key})`); continue }
  writeFileSync(dest, body)
  fetched++
  bytes += body.length
}
const licence = join(repo, 'licenses/NotoEmoji-Apache-2.0.txt')
if (!existsSync(licence) || force) {
  const text = await get(`${BASE}/LICENSE`)
  if (!text) failed.push('the licence')
  else writeFileSync(licence, text)
}
console.log(`emoji: ${used.size} used, ${fetched} fetched, ${Math.round(bytes / 1024)} KB in all`)
if (failed.length) { console.error('not found: ' + failed.join(', ')); process.exit(1) }
