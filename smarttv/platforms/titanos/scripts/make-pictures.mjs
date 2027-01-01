// Makes the pictures the Titan OS Partner Portal asks for (docs.titanos.tv, "App Assets Specifications") from the
// app's own logo (app/src/main/res/drawable/ic_logo.xml). They are uploaded there, not put on the host.
// Output, in store/: icon-main.png (1024x1024), icon-store.png (1920x1080), logo.png (see-through, cropped to the
// logo), background.png (3840x2160, the logo on the right: the TV writes over the left half).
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
const logo = (size) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${paths.join('')}</svg>`);
const out = path.resolve(here, '../store');
fs.mkdirSync(out, { recursive: true });
const bg = '#11103C'; // the app's dark background (Android banner)
async function onBg(w, h, mark, file, left) {
  const m = await sharp(logo(mark)).png().toBuffer();
  const at = { left: left ?? Math.round((w - mark) / 2), top: Math.round((h - mark) / 2) };
  await sharp({ create: { width: w, height: h, channels: 3, background: bg } }).composite([{ input: m, ...at }]).removeAlpha().png().toFile(path.join(out, file));
}
await onBg(1024, 1024, 700, 'icon-main.png');
await onBg(1920, 1080, 760, 'icon-store.png');
await onBg(3840, 2160, 1300, 'background.png', 2230);
await sharp(await sharp(logo(1200)).png().toBuffer()).trim().png().toFile(path.join(out, 'logo.png'));
for (const f of fs.readdirSync(out)) {
  const { width, height, hasAlpha } = await sharp(path.join(out, f)).metadata();
  console.log(`store/${f}  ${width}x${height}${hasAlpha ? ', see-through' : ''}`);
}
