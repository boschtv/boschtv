// Makes the launcher icons for the VIDAA install form from the app's own logo (app/src/main/res/drawable/ic_logo.xml).
// VIDAA takes icons as URLs (Thumbnail, IconSmall, IconLarge), so these PNGs must be hosted next to the app.
// Output: icons/thumbnail.png (390x220), icons/icon-small.png (154x154), icons/icon-large.png (320x320).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../..');
const xml = fs.readFileSync(path.join(root, 'app/src/main/res/drawable/ic_logo.xml'), 'utf8');
const paths = [...xml.matchAll(/<path\s([^>]*?)\/>/gs)].map((m) => {
  const attr = (n) => (m[1].match(new RegExp('android:' + n + '="([^"]*)"')) || [])[1];
  const stroke = attr('strokeColor');
  return `<path d="${attr('pathData')}" fill="${attr('fillColor') || 'none'}"` +
    (stroke ? ` stroke="${stroke}" stroke-width="${attr('strokeWidth')}" stroke-linejoin="${attr('strokeLineJoin') || 'miter'}"` : '') + '/>';
});
const logo = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${paths.join('')}</svg>`;
const out = path.resolve(here, '../icons');
fs.mkdirSync(out, { recursive: true });
const bg = '#11103C'; // the app's dark background (Android banner)
async function onBg(w, h, mark, file) {
  const m = await sharp(Buffer.from(logo(mark))).png().toBuffer();
  await sharp({ create: { width: w, height: h, channels: 3, background: bg } }).composite([{ input: m, gravity: 'center' }]).png().toFile(path.join(out, file));
}
await onBg(390, 220, 170, 'thumbnail.png');
await onBg(154, 154, 110, 'icon-small.png');
await onBg(320, 320, 220, 'icon-large.png');
console.log('icons written to', out);
