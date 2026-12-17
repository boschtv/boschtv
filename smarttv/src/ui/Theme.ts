// ui/Theme.kt: the colours and the type scale come from the Android file (npm run gen).
export { Ink, Type, GeistFamily, GeistWeights } from '../gen/theme'
export type { InkName, TextStyle, TypeName } from '../gen/theme'

/**
 * `Ink.Bg.copy(alpha = 0.8f)`: the colour with another opacity, as an rgba() string.
 * Takes the colours of `Ink` (#RRGGBB or rgba(r, g, b, a)); the alpha replaces any the colour had.
 */
export function alpha(colour: string, a: number): string {
  const hex = /^#([0-9a-fA-F]{6})$/.exec(colour)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${round(a)})`
  }
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*[0-9.]+\s*)?\)$/.exec(colour)
  if (rgba) return `rgba(${rgba[1]}, ${rgba[2]}, ${rgba[3]}, ${round(a)})`
  throw new Error(`alpha(): cannot read the colour "${colour}"`)
}

/**
 * `Color(0xFFE50914)`: a colour written the Android way (alpha, red, green, blue in one number), as a
 * CSS colour. The data layer keeps such numbers as they are in Kotlin (a streaming service's colour).
 */
export function argb(colour: number): string {
  const a = Math.floor(colour / 0x1000000) % 256
  const rgb = colour % 0x1000000
  if (a === 255) return '#' + ('000000' + rgb.toString(16)).slice(-6)
  return `rgba(${Math.floor(rgb / 0x10000)}, ${Math.floor(rgb / 0x100) % 256}, ${rgb % 256}, ${round(a / 255)})`
}

const round = (a: number): string => String(Math.round(Math.min(1, Math.max(0, a)) * 1000) / 1000)
