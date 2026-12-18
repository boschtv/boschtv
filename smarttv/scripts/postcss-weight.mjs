// A text's font file is chosen by the NAME of its font, not by `font-weight` and `font-size` alone.
//
// WEIGHT. The app's font comes in five weights. A browser normally picks the file from `font-weight`. But
// LG's webOS Simulator adds a rule of its own to every app, `* { font-weight: 400 !important }`, and
// then every heading and button is drawn thin (seen 2026-12-18; whether a TV does the same is not
// known). So each weight also has a font family of its own, and this plugin gives every rule that sets a
// weight the family that goes with it. Nobody writing a screen's CSS has to think of it: write
// `font-weight` as always.
//
// SIZE (TEXT_GRID, on unless the build runs with TEXT_GRID=0). Android rounds the width of every letter to a
// whole pixel at the size it is drawn, so a line of text there is a few pixels wider or narrower than in a
// browser. scripts/gen/fonts.mjs therefore makes one file per weight AND size, with the rounded widths in it
// ("Text: the width of a line" in PORTING.md). The family then has to name the size too, while size and
// weight are often set by different rules, or inherited. Three custom properties carry the parts of the name,
// and every rule that changes one of them writes the family again from all three:
//
//   font-weight: 700;          ->  --f: Geist; --w: W700;                        + the family below
//   font-size: 15sp;           ->  --z: Z30;                                      + the family below
//   font-family: var(--roboto-500)  ->  --f: Roboto; --w: W500;                  + the family below
//
//   font-family: var(--f) var(--w) var(--z), Symbols var(--z), var(--f) var(--w), Symbols, ...
//
// A custom property is inherited and is filled in on the element whose rule names it, so the family always
// ends up as "Geist W700 Z30" for the element's own weight and size, wherever each of the two was set: on the
// element itself, by two classes, or on two different parents. A size there is no file for (one worked out
// in code, a fraction of a pixel) finds no "Geist W700 Z27_5" and takes the next name, the weight's file of
// every size: the text is then as wide as before this was made. `inherit` in either declaration takes the
// parent's part again. Sizes set in code: fontSize(sp) from src/kit/text.ts gives the same three.
//
// With TEXT_GRID=0 only the weight is handled, as before:
//
//   font-weight: 700;            ->  font-weight: 700; font-family: var(--font-700);
//   font-family: var(--font);    ->  the family of the weight in the same rule; with no weight in the
//                                    rule the line goes, and the element inherits its parent's family
//                                    (global.css makes every element inherit it)

const NAMED = { normal: 400, bold: 700 }

/** The weight a `font-weight` value names, or null when it names none of the font's five. */
export function weightOf(value) {
  const v = String(value).trim().toLowerCase()
  if (v in NAMED) return NAMED[v]
  if (!/^\d+$/.test(v)) return null
  const n = Number(v)
  return n >= 400 && n <= 800 && n % 100 === 0 ? n : null
}

/** A `font-size` value in stage pixels (`15sp` and `15dp` are 30, `30px` is 30), or null for any other kind of value. */
export function sizeOf(value) {
  const m = /^(\d+\.?\d*|\.\d+)(sp|dp|px)$/.exec(String(value).trim())
  if (!m) return null
  return m[2] === 'px' ? Number(m[1]) : Math.round(Number(m[1]) * 2 * 1000) / 1000
}

/** The size part of a family name: Z30 for 30 px. A size that is not a whole pixel gets a name no file has. */
export const sizeName = (px) => (px !== null && Number.isInteger(px) ? 'Z' + px : 'Zx')

/** What a `font-family` value of the theme asks for: { family: 'Geist' | 'Roboto', weight } or null for another value. */
export function familyOf(value) {
  const v = String(value).trim()
  if (/^var\(\s*--font\s*\)$/.test(v)) return { family: 'Geist', weight: null }
  const m = /^var\(\s*--(font|roboto)-(\d+)\s*\)$/.exec(v)
  if (m) return { family: m[1] === 'font' ? 'Geist' : 'Roboto', weight: Number(m[2]) }
  return null
}

/** The family every rule that changes weight or size writes, in TEXT_GRID. Kept in one place for src/kit/text.ts too. */
export const GRID_FAMILY = "var(--f) var(--w) var(--z), Symbols var(--z), var(--f) var(--w), Symbols, 'Helvetica Neue', Arial, sans-serif"

const PLAIN = /^var\(\s*--font\s*\)$/

export function fontWeights({ grid = false } = {}) {
  return {
    postcssPlugin: 'boschtv-font-weights',
    Rule(rule) {
      let weightDecl = null
      let sizeDecl = null
      const families = []
      rule.each((node) => {
        if (node.type !== 'decl') return
        if (node.prop === 'font-weight') weightDecl = node
        else if (node.prop === 'font-size') sizeDecl = node
        else if (node.prop === 'font-family') families.push(node)
      })
      if (grid) gridRule(rule, weightDecl, sizeDecl, families)
      else weightRule(weightDecl, families)
    },
  }
}
fontWeights.postcss = true

function weightRule(weightDecl, families) {
  const weight = weightDecl ? weightOf(weightDecl.value) : null
  const plain = families.filter((d) => PLAIN.test(d.value.trim()))
  if (weight === null) {
    // No weight here: the family comes from the parent, which carries the weight in its name.
    for (const d of plain) d.remove()
    return
  }
  const family = `var(--font-${weight})`
  if (plain.length) for (const d of plain) d.value = family
  // A rule that names another font altogether (monospace, inherit) keeps it.
  else if (!families.length) weightDecl.cloneAfter({ prop: 'font-family', value: family })
}

function gridRule(rule, weightDecl, sizeDecl, families) {
  // PostCSS visits a rule again after it was changed: a rule that names a part already was done.
  if (rule.some((n) => n.type === 'decl' && (n.prop === '--f' || n.prop === '--w' || n.prop === '--z'))) return
  const vars = {}
  const theme = families.map((d) => ({ d, of: familyOf(d.value) }))
  const named = theme.filter((t) => t.of !== null)
  // A rule that names another font altogether (monospace, inherit) keeps it, but still tells its children its size.
  const other = theme.length > named.length
  const last = named.length ? named[named.length - 1].of : null
  if (weightDecl) {
    const v = weightDecl.value.trim().toLowerCase()
    const w = weightOf(v)
    if (w !== null) { vars['--f'] = 'Geist'; vars['--w'] = 'W' + w }
    else if (v === 'inherit') { vars['--f'] = 'inherit'; vars['--w'] = 'inherit' }
  }
  if (last) {
    vars['--f'] = last.family
    if (last.weight !== null) vars['--w'] = 'W' + last.weight
  }
  if (sizeDecl) {
    const v = sizeDecl.value.trim().toLowerCase()
    vars['--z'] = v === 'inherit' ? 'inherit' : sizeName(sizeOf(v))
  }
  if (!Object.keys(vars).length) return
  const anchor = sizeDecl ?? weightDecl ?? named[named.length - 1].d
  for (const [prop, value] of Object.entries(vars).reverse()) anchor.cloneAfter({ prop, value })
  if (other) { for (const t of named) t.d.remove(); return }
  if (named.length) {
    named[0].d.value = GRID_FAMILY
    for (const t of named.slice(1)) t.d.remove()
  } else {
    rule.append({ prop: 'font-family', value: GRID_FAMILY })
  }
}
