import { describe, expect, it } from 'vitest'
import { darkTint, driftScaleAt, DRIFT_MS, tooDarkPixels } from './HeroArt'
import { hslToHex, paletteOf, rgbToHsl } from './Palette'

function pixels(colours: Array<[number, number, number, number]>): number[] {
  const out: number[] = []
  colours.forEach(([r, g, b, n]) => {
    for (let i = 0; i < n; i++) out.push(r, g, b, 255)
  })
  return out
}

describe('tooDark', () => {
  it('a black logo is too dark, a white one is not; see-through pixels do not count', () => {
    expect(tooDarkPixels(pixels([[10, 10, 10, 50]]))).toBe(true)
    expect(tooDarkPixels(pixels([[240, 240, 240, 50]]))).toBe(false)
    expect(tooDarkPixels([255, 255, 255, 0, 0, 0, 0, 255])).toBe(true)
  })
})

describe('darkTint', () => {
  it('takes the vibrant colour, saturation at most 0.6, lightness 0.11', () => {
    const data = pixels([
      [220, 40, 40, 300],
      [90, 90, 100, 600],
    ])
    const c = darkTint(paletteOf(data, data.length / 4, 1))!
    const r = parseInt(c.slice(1, 3), 16)
    const g = parseInt(c.slice(3, 5), 16)
    const b = parseInt(c.slice(5, 7), 16)
    const [h, s, l] = rgbToHsl(r, g, b)
    expect(Math.round(l * 100)).toBe(11)
    expect(s).toBeLessThanOrEqual(0.61)
    expect(h < 15 || h > 345).toBe(true)
  })

  it('nothing to go on: null (the page keeps its night blue)', () => {
    expect(darkTint(paletteOf(pixels([[0, 0, 0, 100]]), 100, 1))).toBe(null)
  })

  it('hsl and back', () => {
    expect(hslToHex(0, 1, 0.5)).toBe('#ff0000')
    expect(rgbToHsl(0, 0, 255)[0]).toBe(240)
  })
})

describe('drift', () => {
  it('grows 7 % over 26 s, then stays', () => {
    expect(driftScaleAt(1000, 1000)).toBe(1)
    expect(driftScaleAt(1000, 1000 + DRIFT_MS / 2)).toBeCloseTo(1.035)
    expect(driftScaleAt(1000, 1000 + DRIFT_MS * 3)).toBeCloseTo(1.07)
  })
})
