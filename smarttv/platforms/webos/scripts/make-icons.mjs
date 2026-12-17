// Makes the webOS icons from the app's own logo (app/src/main/res/drawable/ic_logo.xml).
// Output: icons/icon.png (80x80), icons/largeIcon.png (130x130), icons/splash.png (1920x1080).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../..');
const xml = fs.readFileSync(path.join(root, 'app/src/main/res/drawable/ic_logo.xml'), 'utf8');

// Turn each Android <path .../> into an SVG <path .../>.
const paths = [...xml.matchAll(/<path\s([^>]*?)\/>/gs)].map((m) => {
  const attr = (n) => (m[1].match(new RegExp('android:' + n + '="([^"]*)"')) || [])[1];
  const stroke = attr('strokeColor');
  return `<path d="${attr('pathData')}" fill="${attr('fillColor') || 'none'}"` +
    (stroke ? ` stroke="${stroke}" stroke-width="${attr('strokeWidth')}" stroke-linejoin="${attr('strokeLineJoin') || 'miter'}"` : '') + '/>';
});
const logo = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${paths.join('')}</svg>`;

const out = path.resolve(here, '../icons');
fs.mkdirSync(out, { recursive: true });
await sharp(Buffer.from(logo(80))).png().toFile(path.join(out, 'icon.png'));
await sharp(Buffer.from(logo(130))).png().toFile(path.join(out, 'largeIcon.png'));

// Splash: the logo centred on the app's dark background colour (#11103C, as in the Android banner).
const mark = await sharp(Buffer.from(logo(320))).png().toBuffer();
await sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#11103C' } })
  .composite([{ input: mark, gravity: 'center' }]).png().toFile(path.join(out, 'splash.png'));
console.log('icons written to', out);
