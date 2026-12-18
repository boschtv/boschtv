// The `dp` and `sp` units in CSS.
//
// Android TV draws a 1080p screen at 2 pixels per dp, and the app's stage is 1920 x 1080 pixels, so
// the Android numbers can be copied as they are: `width: 118dp` becomes `width: 236px`.

const UNIT = /(^|[^\w.#-])(-?(?:\d+\.?\d*|\.\d+))(dp|sp)\b/g

export function convert(value, scale = 2) {
  const px = value.indexOf('dp') < 0 && value.indexOf('sp') < 0 ? value : value.replace(UNIT, (_, before, number) => {
    const n = Math.round(parseFloat(number) * scale * 1000) / 1000
    return before + (n === 0 ? '0' : n + 'px')
  })
  return px.indexOf('whole(') < 0 ? px : whole(px)
}

// `whole(<sum>)`: a share of a size, as Compose makes it.
//
// `fillMaxWidth(0.52f)` of 912 dp is 948.48 pixels, and Compose lays the box out 948 wide: it rounds every size
// it works out to a whole pixel. CSS keeps the fraction, and a text that wraps in such a box then breaks at
// another word once in a while. So write the sum as Kotlin has it and let the build round it:
//
//   width: whole((960dp - 48dp) * 0.52);     ->  width: 948px;
//
// Inside: numbers, lengths in dp or px, + - * / and brackets. Nothing the browser has to work out (no %).

/** The value of a sum of plain numbers and pixel lengths, or null when it holds anything else. */
export function sum(text) {
  let at = 0
  const space = () => { while (text[at] === ' ') at++ }
  const number = () => {
    space()
    if (text[at] === '(') {
      at++
      const v = add()
      space()
      if (text[at] !== ')') throw new Error('bracket')
      at++
      return v
    }
    const m = /^-?(?:\d+\.?\d*|\.\d+)(?:px)?/.exec(text.slice(at))
    if (!m) throw new Error('number')
    at += m[0].length
    return parseFloat(m[0])
  }
  const times = () => {
    let v = number()
    for (;;) {
      space()
      if (text[at] === '*') { at++; v *= number() }
      else if (text[at] === '/') { at++; v /= number() }
      else return v
    }
  }
  const add = () => {
    let v = times()
    for (;;) {
      space()
      // A minus sign needs a space after it, as in CSS: `10px -4px` is two values.
      if (text[at] === '+') { at++; v += times() }
      else if (text[at] === '-' && text[at + 1] === ' ') { at++; v -= times() }
      else return v
    }
  }
  try {
    const v = add()
    space()
    return at === text.length && Number.isFinite(v) ? v : null
  } catch {
    return null
  }
}

function whole(value) {
  let from = value.indexOf('whole(')
  while (from >= 0) {
    let depth = 0
    let end = -1
    for (let i = from + 5; i < value.length; i++) {
      if (value[i] === '(') depth++
      else if (value[i] === ')' && --depth === 0) { end = i; break }
    }
    if (end < 0) throw new Error('whole( without its closing bracket in: ' + value)
    const v = sum(value.slice(from + 6, end))
    if (v === null) throw new Error('whole() takes numbers, dp or px lengths, + - * / and brackets, not: ' + value.slice(from, end + 1))
    // Kotlin's roundToInt(): a half goes up.
    const px = Math.round(v)
    value = value.slice(0, from) + (px === 0 ? '0' : px + 'px') + value.slice(end + 1)
    from = value.indexOf('whole(')
  }
  return value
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
