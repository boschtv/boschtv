// The `dp` and `sp` units in CSS.
//
// Android TV draws a 1080p screen at 2 pixels per dp, and the app's stage is 1920 x 1080 pixels, so
// the Android numbers can be copied as they are: `width: 118dp` becomes `width: 236px`.

const UNIT = /(^|[^\w.#-])(-?(?:\d+\.?\d*|\.\d+))(dp|sp)\b/g

export function convert(value, scale = 2) {
  if (value.indexOf('dp') < 0 && value.indexOf('sp') < 0) return value
  return value.replace(UNIT, (_, before, number) => {
    const px = Math.round(parseFloat(number) * scale * 1000) / 1000
    return before + (px === 0 ? '0' : px + 'px')
  })
}

export function dpUnits({ scale = 2 } = {}) {
  return {
    postcssPlugin: 'boschtv-dp-units',
    Declaration(decl) {
      const value = convert(decl.value, scale)
      if (value !== decl.value) decl.value = value
    },
  }
}
dpUnits.postcss = true
