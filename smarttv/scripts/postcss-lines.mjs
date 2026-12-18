// `android-lines`: the line height of a text that sets its own size and can run over more lines.
//
// A text style of the theme knows this by itself (`text-bodyLarge lines`, see gen/theme.css). A text whose size
// a screen sets in its own CSS (Kotlin: `style.copy(fontSize = 14.sp)`, `Text(..., fontSize = 11.sp)`) says
// here which line height the Kotlin text ends up with, and gets the same treatment:
//
//   .title { font-size: 14sp; android-lines: 18.75sp; }
//
// becomes
//
//   .title { font-size: 14sp; }
//   .title.lines { line-height: 38px; }                /* 18.75sp, rounded up to a whole pixel, as Android does */
//   .title.lines::before { margin-bottom: 1px; }       /* the first line starts at the font's own top ... */
//   .title.lines::after { margin-top: ...; }           /* ... and the last ends at its own bottom */
//
// so it only works on an element that also has the `lines` class (kit/Lines gives it; a text of more lines with
// no maximum gets it in the markup). One line of text needs none of this: it is as tall as its font.
//
// Values: `android-lines: <line height>` with `font-size` in the same rule, or `android-lines: <size> <line height>`;
// a last word `roboto` for a text in Android's own font. Sizes in sp or dp (the same thing here), or px.
// The sums are textBox() in scripts/gen/theme.mjs; see "Text: the height of a line" in PORTING.md.
import { fontMetrics } from './gen/fonts.mjs'
import { textBox } from './gen/theme.mjs'

const SIZE = /^(-?(?:\d+\.?\d*|\.\d+))(sp|dp|px)$/

/** A size in sp: "14sp" and "14dp" are 14, "28px" is 14. null when it is no size. */
export function inSp(value) {
  const m = SIZE.exec(value.trim())
  if (!m) return null
  return m[2] === 'px' ? Number(m[1]) / 2 : Number(m[1])
}

export function androidLines({ metrics = fontMetrics() } = {}) {
  return {
    postcssPlugin: 'boschtv-android-lines',
    Rule(rule) {
      let decl = null
      let fontSize = null
      rule.each((node) => {
        if (node.type !== 'decl') return
        if (node.prop === 'android-lines') decl = node
        else if (node.prop === 'font-size') fontSize = node.value
      })
      if (!decl) return
      const words = decl.value.trim().split(/\s+/)
      const family = words[words.length - 1].toLowerCase() === 'roboto' ? (words.pop(), 'Roboto') : 'Geist'
      const sizes = words.map(inSp)
      const size = sizes.length === 2 ? sizes[0] : sizes.length === 1 && fontSize !== null ? inSp(fontSize) : null
      const line = sizes[sizes.length - 1]
      if (sizes.length < 1 || sizes.length > 2 || size == null || line == null) {
        throw decl.error('android-lines: <line height> (with font-size in the same rule) or <size> <line height>, in sp, dp or px; optionally "roboto" last')
      }
      const box = textBox(size, line, metrics[family])
      const with_ = (suffix) => rule.selectors.map((s) => s + '.lines' + suffix).join(', ')
      let last = rule
      const add = (suffix, prop, value) => {
        last = last.cloneAfter({ selector: with_(suffix), nodes: [] })
        last.append({ prop, value: value + 'px' })
      }
      add('', 'line-height', box.pitch)
      if (box.above) add('::before', 'margin-bottom', -box.above)
      if (box.below) add('::after', 'margin-top', -box.below)
      decl.remove()
    },
  }
}
androidLines.postcss = true
