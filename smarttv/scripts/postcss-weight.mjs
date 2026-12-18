// A text's weight is chosen by the NAME of its font, not only by `font-weight`.
//
// The app's font comes in five weights. A browser normally picks the file from `font-weight`. But
// LG's webOS Simulator adds a rule of its own to every app, `* { font-weight: 400 !important }`, and
// then every heading and button is drawn thin (seen 2026-12-18; whether a TV does the same is not
// known). So each weight also has a font family of its own ("Geist 700", see scripts/gen/fonts.mjs),
// and this plugin gives every rule that sets a weight the family that goes with it:
//
//   font-weight: 700;            ->  font-weight: 700; font-family: var(--font-700);
//   font-family: var(--font);    ->  the family of the weight in the same rule; with no weight in the
//                                    rule the line goes, and the element inherits its parent's family
//                                    (global.css makes every element inherit it)
//
// So nobody writing a screen's CSS has to think of it: write `font-weight` as always.

const NAMED = { normal: 400, bold: 700 }

/** The weight a `font-weight` value names, or null when it names none of the font's five. */
export function weightOf(value) {
  const v = String(value).trim().toLowerCase()
  if (v in NAMED) return NAMED[v]
  if (!/^\d+$/.test(v)) return null
  const n = Number(v)
  return n >= 400 && n <= 800 && n % 100 === 0 ? n : null
}

const PLAIN = /^var\(\s*--font\s*\)$/

export function fontWeights() {
  return {
    postcssPlugin: 'boschtv-font-weights',
    Rule(rule) {
      let weightDecl = null
      const families = []
      rule.each((node) => {
        if (node.type !== 'decl') return
        if (node.prop === 'font-weight') weightDecl = node
        else if (node.prop === 'font-family') families.push(node)
      })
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
    },
  }
}
fontWeights.postcss = true
