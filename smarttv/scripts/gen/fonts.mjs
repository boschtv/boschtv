// res/font/geist.ttf (variable)  ->  static WOFF2 files in public/gen/fonts and src/gen/fonts.css
// Old TVs cannot use a variable font. The cutting needs fontTools; a virtual environment for it is
// made once in ~/.cache/boschtv-gen (needs the network that one time). Later runs skip the cutting while
// the TTF and the weights are unchanged.
//
// TEXT_GRID (on unless TEXT_GRID=0): also one file per weight AND text size, with every letter as wide as
// Android draws it at that size (scripts/gen/grid_fonts.py, "Text: the width of a line" in PORTING.md). The
// sizes are found in the app's CSS, the type scale and fontSize(...) calls in code, so a new size in a screen
// gets its files at the next `npm run gen` without anyone listing it.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import { familyOf, sizeOf } from '../postcss-weight.mjs'
import { GenError, genDir, publicGen, read, repo, res, smarttv, writeIfChanged } from './util.mjs'

/** TEXT_GRID=0 at gen and build time gives the fonts and CSS of before: one file per weight, every size. */
export const textGrid = () => process.env.TEXT_GRID !== '0'

const here = dirname(fileURLToPath(import.meta.url))

// The symbols in public/fonts/symbols.woff2: the list scripts/gen/cut_symbols.py was given. See "Fonts" in PORTING.md.
export const SYMBOLS = ['2605', '23ED', '23EE']
// The weights of Roboto in public/fonts/roboto-<weight>.woff2 (scripts/gen/cut_roboto.py): 400 and 500 for the text
// styles the app's theme leaves to Android (theme.mjs MATERIAL_DEFAULTS), 700 for the bold names on the two screens
// Android draws outside the app's theme (the trailer and the clip player). In CSS: var(--roboto-400) and so on.
export const ROBOTO = [400, 500, 700]

/**
 * How far a font reaches above and below the line its letters stand on, in parts of the text size: the numbers
 * Android and a browser both size a line of text with (the font's hhea table).
 */
export function fontHeights(ttf) {
  const b = readFileSync(ttf)
  const table = (tag) => {
    for (let i = 0, n = b.readUInt16BE(4); i < n; i++) {
      const at = 12 + i * 16
      if (b.toString('latin1', at, at + 4) === tag) return b.readUInt32BE(at + 8)
    }
    throw new GenError(ttf, 0, `no ${tag} table: not a TrueType font?`)
  }
  const unitsPerEm = b.readUInt16BE(table('head') + 18)
  const hhea = table('hhea')
  return { ascent: b.readInt16BE(hhea + 4) / unitsPerEm, descent: -b.readInt16BE(hhea + 6) / unitsPerEm }
}

/** Geist's come from the app's own file. Roboto's are those of Android's file (cut_roboto.py prints them): 1900 and -500 of 2048. */
export const fontMetrics = () => ({ Geist: fontHeights(join(res, 'font/geist.ttf')), Roboto: { ascent: 1900 / 2048, descent: 500 / 2048 } })

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  if (r.status !== 0) throw new GenError(join(here, 'fonts.mjs'), 0, `${cmd} ${args.join(' ')} failed:\n${r.stderr || r.error}`)
  return r.stdout
}

function pythonWithFonttools() {
  const has = (py) => spawnSync(py, ['-c', 'import fontTools, brotli'], { encoding: 'utf8' }).status === 0
  if (process.env.GEN_PYTHON && has(process.env.GEN_PYTHON)) return process.env.GEN_PYTHON
  if (has('python3')) return 'python3'
  const venv = join(homedir(), '.cache/boschtv-gen/venv')
  const py = join(venv, 'bin/python')
  if (!existsSync(py)) {
    console.log('  making a Python environment for fontTools in ' + venv)
    run('python3', ['-m', 'venv', venv])
    run(py, ['-m', 'pip', 'install', '-q', 'fonttools', 'brotli'])
  }
  if (!has(py)) throw new GenError(join(here, 'fonts.mjs'), 0, `fontTools missing in ${venv}; run: ${py} -m pip install fonttools brotli`)
  return py
}

function walk(dir, keep, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (name !== 'gen') walk(p, keep, out) } else if (keep(p)) out.push(p)
  }
  return out
}

/**
 * The text sizes the app uses, in stage pixels: every `font-size` in the screens' CSS, the type scale, and every
 * fontSize(sp) in code with a number in it (src/kit/text.ts). Geist gets a file for every size in every weight
 * (a size and a weight are often set by different rules, so any two can meet). Roboto, a big font used by a few
 * texts, gets one only for the size and weight that a rule names together (`var(--roboto-700)` + `font-size`)
 * and for the four styles of the type scale in it; any other Roboto text keeps the width of before.
 */
export function textSizes(types) {
  const geist = new Set()
  const roboto = new Set()
  const add = (family, weight, px) => {
    if (px === null || !Number.isInteger(px)) return
    geist.add(px)
    if (family === 'Roboto') roboto.add(weight + ':' + px)
  }
  for (const t of types) add(t.family, t.weight, t.size * 2)
  const src = join(smarttv, 'src')
  for (const file of walk(src, (p) => p.endsWith('.css'))) {
    postcss.parse(read(file), { from: file }).walkRules((rule) => {
      let px = null
      let fam = null
      rule.walkDecls((d) => {
        if (d.prop === 'font-size') px = sizeOf(d.value)
        else if (d.prop === 'font-family' && familyOf(d.value)) fam = familyOf(d.value)
      })
      add(fam && fam.family === 'Roboto' ? 'Roboto' : 'Geist', fam ? fam.weight : null, px)
    })
  }
  // Benches (*.bench.tsx) are left out: a size only a bench uses is not worth five files in every package.
  for (const file of walk(src, (p) => /\.tsx?$/.test(p) && !/\.(test|bench)\./.test(p))) {
    for (const m of read(file).matchAll(/\bfontSize\(\s*(\d+(?:\.\d+)?)\s*\)/g)) add('Geist', null, Number(m[1]) * 2)
  }
  return {
    geist: [...geist].sort((a, b) => a - b),
    roboto: [...roboto].map((k) => k.split(':').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]),
  }
}

export function generateFonts(weights, types = []) {
  const ttf = join(res, 'font/geist.ttf')
  if (!existsSync(ttf)) throw new GenError(ttf, 0, 'font not found')
  const out = join(publicGen, 'fonts')
  const script = read(join(here, 'instance_fonts.py'))
  const stamp = createHash('sha256').update(readFileSync(ttf)).update(script).update(weights.join()).digest('hex')
  const files = weights.map((w) => join(out, `geist-${w}.woff2`))
  const stampFile = join(out, '.stamp')
  const fresh = existsSync(stampFile) && read(stampFile) === stamp && files.every(existsSync)
  let changed = false
  if (!fresh) {
    const py = pythonWithFonttools()
    run(py, [join(here, 'instance_fonts.py'), ttf, mk(out), ...weights.map(String)])
    writeIfChanged(stampFile, stamp)
    changed = true
  }
  for (const f of readdirSync(out)) if (/^geist-\d+\.woff2$/.test(f) && !files.includes(join(out, f))) { rmSync(join(out, f)); changed = true }
  const lic = join(repo, 'licenses/Geist-OFL.txt')
  changed = writeIfChanged(join(out, 'OFL.txt'), readFileSync(lic)) || changed
  // The licences of the two fonts kept in public/fonts travel with every build too.
  for (const name of ['Roboto-Apache-2.0.txt', 'NotoSansSymbols-OFL.txt']) {
    changed = writeIfChanged(join(out, name), readFileSync(join(repo, 'licenses', name))) || changed
  }
  const kept = ['symbols.woff2', ...ROBOTO.map((w) => `roboto-${w}.woff2`)]
  for (const f of kept) {
    if (!existsSync(join(publicGen, '..', 'fonts', f))) throw new GenError(join(here, 'fonts.mjs'), 0, `public/fonts/${f} is missing (it is kept in git)`)
  }

  if (textGrid()) {
    const grid = generateGrid(weights, types)
    changed = writeIfChanged(join(genDir, 'fonts.css'), grid.css) || grid.changed || changed
    return { lines: [`fonts: ${weights.length} static WOFF2 (${weights.join(', ')})${fresh ? ', up to date' : ', cut now'}; ` + grid.line], changed }
  }
  // TEXT_GRID=0: the files of the text sizes would only make the package bigger.
  const gridDir = join(out, GRID_DIR)
  if (existsSync(gridDir)) { rmSync(gridDir, { recursive: true }); changed = true }
  const css = '/* Generated by `npm run gen` from the Android app\'s Geist font. Do not edit. */\n' +
    '/* The URLs start at the public folder; the build makes them relative, so they also work from file://. */\n' +
    weights.map((w) => face('Geist', w, w)).join('\n') + '\n' +
    '/* The same files once more, each under a name of its own: a text asks for its weight by this name, so a rule that\n' +
    '   flattens `font-weight` (LG\'s Simulator adds one to every app) cannot make it thin. Each stands for the normal and\n' +
    '   the bold weight alike, so a browser never thickens or thins it by itself. See scripts/postcss-weight.mjs. */\n' +
    weights.map((w) => face(`Geist ${w}`, 400, w) + '\n' + face(`Geist ${w}`, 700, w)).join('\n') + '\n' +
    '/* Roboto: the text styles the app\'s theme does not set are Android\'s own, and Android draws those with its own\n' +
    '   font. The same font is in public/fonts, so the programme names in the TV guide are as wide here as there. */\n' +
    ROBOTO.map((w) => [400, 700].map((as) => `@font-face {\n  font-family: 'Roboto ${w}';\n  font-style: normal;\n  font-weight: ${as};\n  font-display: block;\n` +
      `  src: url('/fonts/roboto-${w}.woff2') format('woff2');\n}`).join('\n')).join('\n') + '\n' +
    '/* The star before a rating and the skip symbols of the guide are not in Geist. Android takes them from its own\n' +
    '   Noto Sans Symbols; the same glyphs are in public/fonts/symbols.woff2, so every TV draws the same star and not\n' +
    '   the one of its own font. Android draws it at its normal weight inside bold text too, so here it stands for the\n' +
    '   bold weight as well and a browser never thickens it. */\n' +
    [400, 700].map((w) => `@font-face {\n  font-family: 'Symbols';\n  font-style: normal;\n  font-weight: ${w};\n  font-display: block;\n` +
      `  src: url('/fonts/symbols.woff2') format('woff2');\n  unicode-range: ${SYMBOLS.map((c) => 'U+' + c).join(', ')};\n}`).join('\n') + '\n'
  changed = writeIfChanged(join(genDir, 'fonts.css'), css) || changed
  return { lines: [`fonts: ${weights.length} static WOFF2 (${weights.join(', ')})${fresh ? ', up to date' : ', cut now'}; Roboto ${ROBOTO.join(', ')} and ${SYMBOLS.length} symbols from public/fonts`], changed }
}

function face(family, weight, file) {
  return `@font-face {\n  font-family: '${family}';\n  font-style: normal;\n  font-weight: ${weight};\n  font-display: block;\n  src: url('/gen/fonts/geist-${file}.woff2') format('woff2');\n}`
}

function mk(dir) { mkdirSync(dir, { recursive: true }); return dir }

// ---- TEXT_GRID: a file per weight and size ----------------------------------------------------------------

const GRID_DIR = 'grid'
const SYMBOLS_RANGE = SYMBOLS.map((c) => 'U+' + c).join(', ')

/**
 * Cuts the files of every weight and size (skipped while sources, script and sizes are unchanged) and returns the
 * CSS that names them. Each family is declared once, as bold: a text of any weight then takes it as it is, and a
 * browser never thickens it (see scripts/postcss-weight.mjs for the names).
 */
function generateGrid(weights, types) {
  const { geist, roboto } = textSizes(types)
  const out = join(publicGen, 'fonts', GRID_DIR)
  const fontsDir = join(publicGen, '..', 'fonts')
  const ttf = join(res, 'font/geist.ttf')
  const jobs = []
  const faces = []
  const job = (family, src, wght, px, file) => {
    jobs.push({ src, wght, px, out: join(out, file) })
    faces.push(face2(`${family} Z${px}`, `/gen/fonts/${GRID_DIR}/${file}`, family === 'Symbols' ? SYMBOLS_RANGE : null))
  }
  for (const px of geist) for (const w of weights) job(`Geist W${w}`, ttf, w, px, `geist-${w}-${px}.woff2`)
  for (const [w, px] of roboto) job(`Roboto W${w}`, join(fontsDir, `roboto-${w}.woff2`), null, px, `roboto-${w}-${px}.woff2`)
  for (const px of geist) job('Symbols', join(fontsDir, 'symbols.woff2'), null, px, `symbols-${px}.woff2`)

  const script = read(join(here, 'grid_fonts.py'))
  const hash = createHash('sha256').update(script)
  for (const src of [...new Set(jobs.map((j) => j.src))].sort()) hash.update(readFileSync(src))
  hash.update(JSON.stringify(jobs.map((j) => [relative(smarttv, j.src), j.wght, j.px, relative(out, j.out)])))
  const stamp = hash.digest('hex')
  const stampFile = join(out, '.stamp')
  const fresh = existsSync(stampFile) && read(stampFile) === stamp && jobs.every((j) => existsSync(j.out))
  let changed = false
  if (!fresh) {
    mk(out)
    const r = spawnSync(pythonWithFonttools(), [join(here, 'grid_fonts.py')], { input: JSON.stringify(jobs), encoding: 'utf8', maxBuffer: 1 << 24 })
    if (r.status !== 0) throw new GenError(join(here, 'grid_fonts.py'), 0, `cutting the text-size fonts failed:\n${r.stderr || r.error}`)
    writeIfChanged(stampFile, stamp)
    changed = true
  }
  const wanted = new Set(jobs.map((j) => j.out))
  for (const f of existsSync(out) ? readdirSync(out) : []) if (f.endsWith('.woff2') && !wanted.has(join(out, f))) { rmSync(join(out, f)); changed = true }

  const css = '/* Generated by `npm run gen` from the Android app\'s fonts. Do not edit. */\n' +
    '/* The URLs start at the public folder; the build makes them relative, so they also work from file://. */\n' +
    '/* TEXT_GRID: a text\'s font is named after its weight and size ("Geist W700 Z30"), and each such file has every\n' +
    '   letter as wide as Android draws it at that size, a whole number of pixels. See scripts/postcss-weight.mjs and\n' +
    '   "Text: the width of a line" in PORTING.md. Each family is declared once, as bold: a text of any weight takes it\n' +
    '   as it is and a browser never thickens or thins it by itself (LG\'s Simulator flattens every weight). */\n' +
    faces.join('\n') + '\n' +
    '/* The weight\'s file of every size: for a size that has no file of its own (one worked out in code). */\n' +
    weights.map((w) => face2(`Geist W${w}`, `/gen/fonts/geist-${w}.woff2`)).join('\n') + '\n' +
    ROBOTO.map((w) => face2(`Roboto W${w}`, `/fonts/roboto-${w}.woff2`)).join('\n') + '\n' +
    '/* The star and the skip symbols are not in Geist; Android takes them from its Noto Sans Symbols. */\n' +
    face2('Symbols', '/fonts/symbols.woff2', SYMBOLS_RANGE) + '\n'
  const files = jobs.length
  const bytes = jobs.reduce((n, j) => n + (existsSync(j.out) ? statSync(j.out).size : 0), 0)
  return {
    css,
    changed,
    line: `text grid: ${geist.length} sizes (${geist.join(', ')} px), Roboto ${roboto.map(([w, px]) => `${w}/${px}`).join(', ')}: ${files} files, ${Math.round(bytes / 1024)} KB${fresh ? ', up to date' : ', cut now'}`,
  }
}

function face2(family, url, range = null) {
  return `@font-face {\n  font-family: '${family}';\n  font-style: normal;\n  font-weight: 700;\n  font-display: block;\n  src: url('${url}') format('woff2');\n` +
    (range ? `  unicode-range: ${range};\n` : '') + '}'
}
