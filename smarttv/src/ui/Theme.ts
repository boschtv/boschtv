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

const round = (a: number): string => String(Math.round(Math.min(1, Math.max(0, a)) * 1000) / 1000)
