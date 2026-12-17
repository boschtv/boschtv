#!/usr/bin/env node
// Generates the Tizen icons from the app's own Android vector drawables, so the TV icon can
// never drift from the Android logo.
//
//   node scripts/make-icons.mjs            writes icons/*.png (and the intermediate icons/*.svg)
//
// Rasteriser: `rsvg-convert` when installed, otherwise `sips` (built into macOS).
// ImageMagick's built-in SVG renderer is deliberately not used: it drops the round stroke
// joins of the play triangle and draws the logo wrong.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tizenDir = resolve(here, '..');
const repoRoot = resolve(tizenDir, '../../..');
const drawableDir = join(repoRoot, 'app/src/main/res/drawable');
const outDir = join(tizenDir, 'icons');

// ---------------------------------------------------------------------------------------
// Android VectorDrawable -> SVG
// ---------------------------------------------------------------------------------------

function attrs(tag) {
  const out = {};
  const re = /([\w:]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(tag))) out[m[1].replace(/^android:/, '')] = m[2];
  return out;
}

/** #RGB, #RRGGBB or #AARRGGBB (Android puts alpha first) -> { color, opacity }. */
function color(value) {
  if (!value) return null;
  let hex = value.replace('#', '');
  if (hex.length === 3) hex = hex.replace(/./g, '$&$&');
  if (hex.length === 8) {
    return { color: '#' + hex.slice(2), opacity: parseInt(hex.slice(0, 2), 16) / 255 };
  }
  return { color: '#' + hex, opacity: 1 };
}

/** Parses a vector drawable into { width, height, nodes } with nodes = groups and paths. */
function parseVector(file) {
  const xml = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const root = { type: 'group', a: {}, children: [] };
  const stack = [root];
  let viewport = null;
  const re = /<(\/?)(vector|group|path)\b([^>]*?)(\/?)>/g;
  let m;
  while ((m = re.exec(xml))) {
    const [, closing, name, rest, selfClosing] = m;
    if (closing) {
      if (name === 'group') stack.pop();
      continue;
    }
    const a = attrs(rest);
    if (name === 'vector') {
      viewport = { width: Number(a.viewportWidth), height: Number(a.viewportHeight) };
    } else if (name === 'group') {
      const g = { type: 'group', a, children: [] };
      stack[stack.length - 1].children.push(g);
      if (!selfClosing) stack.push(g);
    } else {
      stack[stack.length - 1].children.push({ type: 'path', a });
    }
  }
  if (!viewport) throw new Error('not a vector drawable: ' + file);
  return { ...viewport, nodes: root.children };
}

function groupTransform(a) {
  const parts = [];
  const tx = Number(a.translateX || 0);
  const ty = Number(a.translateY || 0);
  const sx = Number(a.scaleX ?? 1);
  const sy = Number(a.scaleY ?? 1);
  const rot = Number(a.rotation || 0);
  const px = Number(a.pivotX || 0);
  const py = Number(a.pivotY || 0);
  // Android applies scale, then rotation (both around the pivot), then translation.
  if (tx || ty) parts.push(`translate(${tx} ${ty})`);
  if (rot) parts.push(`rotate(${rot} ${px} ${py})`);
  if (sx !== 1 || sy !== 1) {
    if (px || py) parts.push(`translate(${px} ${py}) scale(${sx} ${sy}) translate(${-px} ${-py})`);
    else parts.push(`scale(${sx} ${sy})`);
  }
  return parts.join(' ');
}

function toSvg(nodes) {
  return nodes
    .map((n) => {
      if (n.type === 'group') {
        const t = groupTransform(n.a);
        return `<g${t ? ` transform="${t}"` : ''}>${toSvg(n.children)}</g>`;
      }
      const a = n.a;
      const fill = color(a.fillColor);
      const stroke = color(a.strokeColor);
      const out = [`d="${a.pathData}"`];
      out.push(`fill="${fill ? fill.color : 'none'}"`);
      const fillOpacity = (fill ? fill.opacity : 1) * Number(a.fillAlpha ?? 1);
      if (fill && fillOpacity < 1) out.push(`fill-opacity="${fillOpacity.toFixed(3)}"`);
      if (a.fillType === 'evenOdd') out.push('fill-rule="evenodd"');
      if (stroke) {
        out.push(`stroke="${stroke.color}"`, `stroke-width="${a.strokeWidth || 1}"`);
        const strokeOpacity = stroke.opacity * Number(a.strokeAlpha ?? 1);
        if (strokeOpacity < 1) out.push(`stroke-opacity="${strokeOpacity.toFixed(3)}"`);
        if (a.strokeLineJoin) out.push(`stroke-linejoin="${a.strokeLineJoin}"`);
        if (a.strokeLineCap) out.push(`stroke-linecap="${a.strokeLineCap}"`);
      }
      return `<path ${out.join(' ')}/>`;
    })
    .join('');
}

/** Bounding box of absolute path data, from end points and control points (slightly generous). */
function bbox(pathData) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  let x = 0, y = 0;
  const re = /([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/g;
  let m;
  if (/[mlhvcsqtaz]/.test(pathData)) throw new Error('relative path commands are not supported');
  while ((m = re.exec(pathData))) {
    const n = (m[2].match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number);
    switch (m[1]) {
      case 'H': for (const v of n) { x = v; add(x, y); } break;
      case 'V': for (const v of n) { y = v; add(x, y); } break;
      case 'A': for (let i = 0; i + 6 < n.length; i += 7) { x = n[i + 5]; y = n[i + 6]; add(x, y); } break;
      case 'Z': break;
      default: for (let i = 0; i + 1 < n.length; i += 2) { x = n[i]; y = n[i + 1]; add(x, y); }
    }
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function union(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.w));
  const btm = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: r - x, h: btm - y };
}

// ---------------------------------------------------------------------------------------
// Compose
// ---------------------------------------------------------------------------------------

const logo = parseVector(join(drawableDir, 'ic_logo.xml')); // 512 x 512, rounded square mark
const banner = parseVector(join(drawableDir, 'app_banner.xml')); // 320 x 180, mark + wordmark

// The banner is: background path, then a group holding the mark (a nested group) and the
// wordmark (plain paths). Pull the pieces apart so they can be laid out again.
const bannerBackground = banner.nodes.find((n) => n.type === 'path');
const bannerLockup = banner.nodes.find((n) => n.type === 'group');
const wordmarkPaths = bannerLockup.children.filter((n) => n.type === 'path');
if (!bannerBackground || wordmarkPaths.length === 0) {
  throw new Error('app_banner.xml no longer has the expected structure (background, mark, wordmark)');
}
const backgroundColor = color(bannerBackground.a.fillColor).color;
const wordmarkBox = union(wordmarkPaths.map((p) => bbox(p.a.pathData)));
const logoSvg = toSvg(logo.nodes);
const wordmarkSvg = toSvg(wordmarkPaths);

function svg(width, height, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>\n`;
}

/** Mark above the wordmark, centred. `box` is the area to fill. */
function stacked(box, { markShare = 0.62, gapShare = 0.12 } = {}) {
  const markSize = box.h * markShare;
  const gap = box.h * gapShare;
  const wordHeight = box.h - markSize - gap;
  const wordScale = Math.min(wordHeight / wordmarkBox.h, box.w / wordmarkBox.w);
  const wordW = wordmarkBox.w * wordScale;
  const wordH = wordmarkBox.h * wordScale;
  const total = markSize + gap + wordH;
  const top = box.y + (box.h - total) / 2;
  const markX = box.x + (box.w - markSize) / 2;
  const wordX = box.x + (box.w - wordW) / 2;
  const wordY = top + markSize + gap;
  return (
    `<g transform="translate(${markX.toFixed(2)} ${top.toFixed(2)}) scale(${(markSize / logo.width).toFixed(5)})">${logoSvg}</g>` +
    `<g transform="translate(${wordX.toFixed(2)} ${wordY.toFixed(2)}) scale(${wordScale.toFixed(5)}) translate(${-wordmarkBox.x} ${-wordmarkBox.y})">${wordmarkSvg}</g>`
  );
}

const targets = [
  {
    // <icon src="icon.png"/> in config.xml: the tile in the TV's app list. Samsung's size is 512x423.
    name: 'icon',
    width: 512,
    height: 423,
    body: `<rect width="512" height="423" fill="${backgroundColor}"/>` + stacked({ x: 56, y: 64, w: 400, h: 295 }),
  },
  {
    // Seller Office: full-colour 16:9 icon. The Android TV banner, as is, scaled 6x.
    name: 'store-icon-1920x1080',
    width: 1920,
    height: 1080,
    body: `<g transform="scale(6)">${toSvg(banner.nodes)}</g>`,
  },
  {
    // Seller Office: logo on a transparent 1920x1080 canvas (32-bit PNG).
    name: 'store-logo-1920x1080',
    width: 1920,
    height: 1080,
    body: stacked({ x: 460, y: 190, w: 1000, h: 700 }),
  },
  {
    // Seller Office: plain background that goes behind the transparent logo.
    name: 'store-background-1920x1080',
    width: 1920,
    height: 1080,
    body: `<rect width="1920" height="1080" fill="${backgroundColor}"/>`,
  },
  {
    // The mark alone, for the hello app and anything that needs a square logo.
    name: 'logo-512',
    width: 512,
    height: 512,
    body: logoSvg,
  },
];

function has(cmd) {
  return spawnSync('/bin/sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' }).status === 0;
}

function rasterise(svgFile, pngFile, width, height) {
  if (has('rsvg-convert')) {
    execFileSync('rsvg-convert', ['-w', String(width), '-h', String(height), '-o', pngFile, svgFile]);
  } else if (process.platform === 'darwin' && existsSync('/usr/bin/sips')) {
    execFileSync('/usr/bin/sips', ['-s', 'format', 'png', svgFile, '--out', pngFile], { stdio: 'ignore' });
  } else {
    throw new Error('no SVG rasteriser found: install librsvg (rsvg-convert), or run this on macOS (sips)');
  }
}

mkdirSync(outDir, { recursive: true });
for (const t of targets) {
  const svgFile = join(outDir, t.name + '.svg');
  const pngFile = join(outDir, t.name + '.png');
  writeFileSync(svgFile, svg(t.width, t.height, t.body));
  rasterise(svgFile, pngFile, t.width, t.height);
  console.log(`${t.name}.png  ${t.width}x${t.height}`);
}
