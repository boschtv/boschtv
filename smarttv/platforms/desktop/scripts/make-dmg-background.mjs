// Makes the picture behind the icons in the Mac's install window (the opened .dmg): a wall of the app's own
// screens above a dark floor, and the way from the app to the Applications folder. Output:
// icons/dmg-background.png and icons/dmg-background@2x.png, which electron-builder joins for sharp screens.
//
//   node scripts/make-dmg-background.mjs
//
// The screens are the website's (website/public/img: open films and made-up clubs). It needs smarttv's own
// Playwright and an installed Google Chrome.
//
// What Finder decides, and the picture has to follow:
// - It writes the names under the icons in black as soon as there is a picture, in dark mode too. Hence the
//   light label behind each name.
// - The window is as high as the picture, title bar included, and somebody who shows Finder's path and status
//   bars loses those as well: the lowest 88 points may be covered, so nothing to read goes there.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { DMG } from './dmg-layout.mjs'

const here = fileURLToPath(new URL('..', import.meta.url))
const root = join(here, '..', '..', '..')
const data = (type, ...file) => `data:${type};base64,${readFileSync(join(root, ...file)).toString('base64')}`
const img = (name) => data('image/webp', 'website/public/img', `${name}.webp`)
const font = (weight) =>
  `@font-face{font-family:Roboto;font-weight:${weight};src:url(${data('font/woff2', `smarttv/public/fonts/roboto-${weight}.woff2`)})}`

const { width, height, iconSize, app, applications } = DMG

// The wall: rows from top to bottom, each from left to right. The middle three columns are seen best. "art" shows
// only the film's picture, without the title and the buttons on its left.
const ROWS = [
  ['film-charge', 'guide', 'film-tears-of-steel art', 'live', 'film-sintel art', 'home-sprite-fright', 'film-charge art', 'guide', 'film-sintel'],
  ['film-sprite-fright art', 'home-tears-of-steel', 'film-charge art', 'home-sintel', 'film-sprite-fright art', 'guide', 'film-elephants-dream art', 'live', 'film-tears-of-steel art'],
  ['sport-today', 'film-sintel art', 'home-sprite-fright', 'film-charge art', 'live', 'film-tears-of-steel art', 'home-charge', 'film-sprite-fright art', 'guide'],
]
const TILE = { w: 176, h: 99, gap: 9 }
const RADIUS = 470
const STEP = ((TILE.w + TILE.gap) / RADIUS) * (180 / Math.PI)
const FLOOR = 192 // where the wall meets the floor

const used = [...new Set(ROWS.flat().map((n) => n.split(' ')[0]))]
const wall = ROWS.map((row, r) =>
  row
    .map((name, c) => {
      const up = (ROWS.length - r) * (TILE.h + TILE.gap) - TILE.gap + 3
      const turn = (c - (row.length - 1) / 2) * -STEP
      return `<i class="${name}" style="transform:translateY(${-up}px) rotateY(${turn}deg) translateZ(${-RADIUS}px)"></i>`
    })
    .join(''),
).join('')

// The way to the folder: three of the logo's play marks, each brighter than the one before.
const middle = (app.x + applications.x) / 2
const play = (x, opacity) =>
  `<path transform="translate(${x} ${app.y})" opacity="${opacity}" d="M-9,-13L13,0L-9,13Z" fill="#3B6CFF" stroke="#3B6CFF" stroke-width="7" stroke-linejoin="round"/>`
const label = (at, w) =>
  `<b class="name" style="left:${at.x - w / 2}px;top:${at.y + iconSize / 2 + 6}px;width:${w}px"></b>`

const html = `<!doctype html><meta charset="utf-8"><style>
${font(400)}${font(700)}
*{margin:0;box-sizing:border-box}
body{width:${width}px;height:${height}px;overflow:hidden;position:relative;background:#0A0D22;font-family:Roboto;color:#F1F0FF}
.view{position:absolute;inset:0 0 auto 0;height:${FLOOR}px;overflow:hidden;perspective:620px;perspective-origin:50% 100%}
.wall{position:absolute;left:50%;top:${FLOOR}px;transform-style:preserve-3d;transform:translateZ(${RADIUS - 110}px)}
.wall i{position:absolute;left:${-TILE.w / 2}px;top:0;width:${TILE.w}px;height:${TILE.h}px;border-radius:7px;background-size:cover;background-position:center}
.wall .art{background-size:250%;background-position:97% 12%}
${used.map((n) => `.${n}{background-image:url(${img(n + '-1600')})}`).join('\n')}
.mirror{top:${FLOOR}px;transform:scaleY(-1);filter:url(#floor) saturate(1.35);opacity:.85;-webkit-mask-image:linear-gradient(0deg,#000,rgba(0,0,0,.45) 35%,transparent 88%)}
.shade{position:absolute;inset:0;background:
  linear-gradient(180deg,rgba(10,13,34,.35),rgba(10,13,34,0) 70px),
  linear-gradient(90deg,rgba(10,13,34,.75),rgba(10,13,34,0) 24%,rgba(10,13,34,0) 76%,rgba(10,13,34,.75))}
.name{position:absolute;height:25px;border-radius:13px;background:#F1F0FF}
svg{position:absolute;inset:0}
p{position:absolute;left:0;width:100%;text-align:center}
.do{top:${app.y + 31}px;font-size:15px;font-weight:700}
.help{top:${app.y + iconSize / 2 + 50}px;font-size:12.5px;color:#B9BEFF}
.help b{color:#F1F0FF}
</style>
<svg width="0" height="0"><filter id="floor" x="-5%" width="110%" y="-20%" height="140%"><feGaussianBlur stdDeviation="5 16"/></filter></svg>
<div class="view"><div class="wall">${wall}</div></div>
<div class="view mirror"><div class="wall">${wall}</div></div>
<div class="shade"></div>
<svg width="${width}" height="${height}">${play(middle - 36, 0.35)}${play(middle, 0.65)}${play(middle + 36, 1)}</svg>
<p class="do">Drag to install</p>
${label(app, 108)}${label(applications, 108)}
<p class="help">Blocked the first time? <b>System Settings → Privacy &amp; Security → Open Anyway</b></p>`

const browser = await chromium.launch({ channel: 'chrome' })
for (const [scale, name] of [[1, 'dmg-background.png'], [2, 'dmg-background@2x.png']]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
  await page.setContent(html)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(here, 'icons', name) })
  console.log('written: icons/' + name)
}
await browser.close()
