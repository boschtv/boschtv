// ui/Theme.kt  ->  src/gen/theme.ts and src/gen/theme.css
import { join } from 'node:path'
import { ROBOTO, fontMetrics, textGrid } from './fonts.mjs'
import { GenError, HEADER, genDir, kotlin, lineOf, read, writeIfChanged } from './util.mjs'

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
const num = (n) => String(Math.round(n * 1000) / 1000)

function css(hex, file, line) {
  const m = /^0x([0-9A-Fa-f]{2})([0-9A-Fa-f]{6})$/.exec(hex)
  if (!m) throw new GenError(file, line, `cannot read colour ${hex}`)
  const a = parseInt(m[1], 16)
  if (a === 255) return `#${m[2].toUpperCase()}`
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[2].slice(i, i + 2), 16))
  return `rgba(${r}, ${g}, ${b}, ${num(a / 255)})`
}

/**
 * androidx.tv.material3's own type scale, for the styles an app may leave alone: name, size, weight, letter
 * spacing, line height (sp). They have no font of the app's: Android draws them with its own, Roboto.
 * Read from the library the app is built with (tv-material 1.1.0, tokens/TypeScaleTokens): these are the TV
 * numbers, not those of the phone library (whose bodySmall has 0.4 sp between letters, the TV one 0.2).
 * Check them again when `tvCompose` in gradle/libs.versions.toml changes.
 */
const MATERIAL_DEFAULTS = [
  ['displaySmall', 36, 400, 0, 44],
  ['headlineSmall', 24, 400, 0, 32],
  ['titleSmall', 14, 500, 0.1, 20],
  ['bodySmall', 12, 400, 0.2, 16],
]

/** The stage is 1920 x 1080 and Android TV draws 1080p at 2 pixels per dp and sp (scripts/postcss-dp.mjs). */
const PX_PER_SP = 2

/**
 * The room Android gives a text, in stage pixels. See "Text: the height of a line" in PORTING.md.
 *
 * A text of ONE line is as tall as its font: `ascent + descent`, each rounded to a whole pixel, whatever the
 * style's line height says (Compose trims a line height at the first line's top and the last line's bottom,
 * and a single line is both). A browser gives a line exactly that with `line-height: normal`.
 *
 * In a text of MORE lines the lines are `pitch` apart (the line height, rounded up to a whole pixel), and the
 * first and the last still end at the font's own ascent and descent. A browser spreads a line height evenly
 * around each line instead, so it adds `above` over the first line and `below` under the last: the two numbers
 * to take off again (negative: to add).
 */
export function textBox(size, lineHeight, metrics) {
  const px = size * PX_PER_SP
  const ascent = Math.round(metrics.ascent * px)
  const descent = Math.round(metrics.descent * px)
  const pitch = Math.ceil(lineHeight * PX_PER_SP - 1e-6)
  const spare = pitch - (ascent + descent)
  const above = Math.floor(spare / 2)
  return { ascent, descent, pitch, above, below: spare - above }
}

export function generateTheme() {
  const file = join(kotlin, 'ui/Theme.kt')
  const src = read(file)

  const ink = src.match(/object Ink \{([\s\S]*?)\n\}/)
  if (!ink) throw new GenError(file, 0, 'object Ink not found')
  const colours = []
  for (const m of ink[1].matchAll(/val (\w+) = Color\((0x[0-9A-Fa-f]+)\)/g)) {
    colours.push([m[1], css(m[2], file, lineOf(src, src.indexOf(m[0])))])
  }
  if (!colours.length) throw new GenError(file, 0, 'no colours found in Ink')

  const fam = /^val Geist = FontFamily\((.*)\)$/m.exec(src)
  if (!fam) throw new GenError(file, 0, 'val Geist = FontFamily(...) not found')
  const weights = [...fam[1].matchAll(/geist\((\d+)\)/g)].map((m) => Number(m[1]))

  const sty = /private fun style\(([^)]*)\)/.exec(src)
  const lh = /lineHeight = if \(line > 0\) line\.sp else \(size \* ([0-9.]+)\)\.sp/.exec(src)
  if (!sty || !lh) throw new GenError(file, 0, 'the style(...) helper changed; update scripts/gen/theme.mjs')
  // The text box above holds for a style with no font padding and the default way of placing a line height.
  // A style that sets either is sized differently on Android: then textBox() has to learn it first.
  const body = src.slice(sty.index, src.indexOf('\n)', sty.index))
  if (/lineHeightStyle|platformStyle|includeFontPadding/.test(body)) {
    throw new GenError(file, lineOf(src, sty.index), 'style(...) now sets lineHeightStyle or platformStyle; update textBox() in scripts/gen/theme.mjs')
  }
  const defaultLine = Number(lh[1])

  const typo = /Typography\(([\s\S]*?)\n\)/.exec(src)
  if (!typo) throw new GenError(file, 0, 'Typography(...) not found')
  const types = []
  for (const m of typo[1].matchAll(/(\w+) = style\(([^)]*)\)/g)) {
    const a = m[2].split(',').map((x) => x.trim())
    const size = Number(a[0]); const weight = Number(a[1])
    const spacing = a[2] === undefined ? 0 : Number(a[2])
    const line = a[3] === undefined ? 0 : Number(a[3])
    if ([size, weight, spacing, line].some(Number.isNaN)) throw new GenError(file, lineOf(src, src.indexOf(m[0])), `cannot read ${m[0]}`)
    types.push({ name: m[1], family: 'Geist', size, weight, letterSpacing: spacing, lineHeight: line > 0 ? line : size * defaultLine })
    if (!weights.includes(weight)) throw new GenError(file, lineOf(src, src.indexOf(m[0])), `weight ${weight} is not in the Geist family`)
  }
  if (!types.length) throw new GenError(file, 0, 'no text styles found')
  // The one style outside the Typography: small text in the app's own font.
  const note = /val NoteStyle = style\((\d+), (\d+), ([\d.]+), (\d+)\)/.exec(src)
  if (!note) throw new GenError(file, 0, 'val NoteStyle = style(...) not found')
  types.push({ name: 'note', family: 'Geist', size: Number(note[1]), weight: Number(note[2]), letterSpacing: Number(note[3]), lineHeight: Number(note[4]) })
  // What the app's Typography(...) does not set keeps the TV Material default on Android. The screens
  // use those too (MaterialTheme.typography.titleSmall), so they are part of the theme here.
  for (const [name, size, weight, letterSpacing, lineHeight] of MATERIAL_DEFAULTS) {
    if (types.some((t) => t.name === name)) continue
    if (!ROBOTO.includes(weight)) throw new GenError(file, 0, `${name} needs Roboto ${weight}: cut it with scripts/gen/cut_roboto.py and add it to ROBOTO in fonts.mjs`)
    types.push({ name, family: 'Roboto', size, weight, letterSpacing, lineHeight })
  }
  const metrics = fontMetrics()
  for (const t of types) t.box = textBox(t.size, t.lineHeight, metrics[t.family])

  const ts = HEADER +
    `export const Ink = ${JSON.stringify(Object.fromEntries(colours), null, 2)} as const\n` +
    `export type InkName = keyof typeof Ink\n\n` +
    `/** Sizes in sp (the same number as dp at 1080p). fontFamily: 'Roboto' for the styles the app's theme leaves to Android. */\n` +
    `export interface TextStyle { fontFamily: 'Geist' | 'Roboto'; fontSize: number; fontWeight: number; lineHeight: number; letterSpacing: number }\n` +
    `export const Type = ${JSON.stringify(Object.fromEntries(types.map((t) => [t.name, { fontFamily: t.family, fontSize: t.size, fontWeight: t.weight, lineHeight: t.lineHeight, letterSpacing: t.letterSpacing }])), null, 2)} as const satisfies Record<string, TextStyle>\n` +
    `export type TypeName = keyof typeof Type\n\n` +
    `export const GeistWeights: readonly number[] = ${JSON.stringify(weights)}\n` +
    `export const GeistFamily = "Geist, Symbols, 'Helvetica Neue', Arial, sans-serif"\n`

  // Symbols: the few glyphs neither font has and the screens use (the rating star), the same on every TV. See fonts.mjs.
  const after = "Symbols, 'Helvetica Neue', Arial, sans-serif"
  const fontOf = (t) => (t.family === 'Roboto' ? `var(--roboto-${t.weight})` : `var(--font-${t.weight})`)
  const cssText = '/* Generated by `npm run gen` from the Android app\'s Theme.kt. Do not edit. */\n' +
    ':root {\n' +
    colours.map(([n, v]) => `  --ink-${kebab(n)}: ${v};`).join('\n') + '\n' +
    `  --font: Geist, ${after};\n` +
    weights.map((w) => `  --font-${w}: 'Geist ${w}', ${after};`).join('\n') + '\n' +
    ROBOTO.map((w) => `  --roboto-${w}: 'Roboto ${w}', ${after};`).join('\n') + '\n' +
    // TEXT_GRID: the three parts of a text's font name until a rule sets them (scripts/postcss-weight.mjs).
    (textGrid() ? '  --f: Geist;\n  --w: W400;\n  --z: Z28;\n' : '') + '}\n\n' +
    '/* A text style. One line of text is as tall as its font (`line-height: normal`), as on Android, whatever the\n' +
    '   style\'s own line height is: that one only counts between the lines of a longer text, see `lines` below. */\n' +
    types.map((t) => `.text-${t.name} {\n  font-family: ${fontOf(t)};\n  font-size: ${num(t.size)}sp;\n  font-weight: ${t.weight};\n` +
      `  line-height: normal;\n  letter-spacing: ${num(t.letterSpacing)}sp;\n}\n`).join('\n') +
    '\n/* `lines`, next to a text style: a text that may run over more lines. The lines are the style\'s line height\n' +
    '   apart (a whole number of pixels), and the room a browser puts over the first line and under the last is taken\n' +
    '   off again (or added, where the font is taller than the line height): Android has none there. Only for a\n' +
    '   block that holds nothing but the text. A text cut after a number of lines is kit/Lines. */\n' +
    `.lines::before,\n.lines::after {\n  content: '';\n  display: table;\n}\n` +
    types.map((t) => `.text-${t.name}.lines {\n  line-height: ${t.box.pitch}px;\n}\n` +
      (t.box.above ? `.text-${t.name}.lines::before {\n  margin-bottom: ${-t.box.above}px;\n}\n` : '') +
      (t.box.below ? `.text-${t.name}.lines::after {\n  margin-top: ${-t.box.below}px;\n}\n` : '')).join('')

  const a = writeIfChanged(join(genDir, 'theme.ts'), ts)
  const b = writeIfChanged(join(genDir, 'theme.css'), cssText)
  return { lines: [`theme: ${colours.length} colours, ${types.length} text styles, weights ${weights.join('/')}`], changed: a || b, weights, types }
}
