// Makes the desktop app's icon from the app's own logo (app/src/main/res/drawable/ic_logo.xml), as
// platforms/webos/scripts/make-icons.mjs does for LG. Output: icons/icon.png, 1024 x 1024, which
// electron-builder turns into the Mac, Windows and Linux icons. The logo sits on the Mac's icon grid: 824
// of the 1024 pixels, with room around it, as every Mac app's icon.
//
//   node scripts/make-icon.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../../../..')
const xml = fs.readFileSync(path.join(root, 'app/src/main/res/drawable/ic_logo.xml'), 'utf8')

// Each Android <path .../> as an SVG <path .../>.
const paths = [...xml.matchAll(/<path\s([^>]*?)\/>/gs)].map((m) => {
  const attr = (n) => (m[1].match(new RegExp('android:' + n + '="([^"]*)"')) || [])[1]
  const stroke = attr('strokeColor')
  return (
    `<path d="${attr('pathData')}" fill="${attr('fillColor') || 'none'}"` +
    (stroke ? ` stroke="${stroke}" stroke-width="${attr('strokeWidth')}" stroke-linejoin="${attr('strokeLineJoin') || 'miter'}"` : '') +
    '/>'
  )
})
const logo = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${paths.join('')}</svg>`

const out = path.resolve(here, '../icons/icon.png')
const mark = await sharp(Buffer.from(logo(824))).png().toBuffer()
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: mark, gravity: 'center' }])
  .png()
  .toFile(out)
console.log('icon written to', out)
