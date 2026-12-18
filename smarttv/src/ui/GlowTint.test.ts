import { describe, expect, it } from 'vitest'
import { colourOf, glowOf, GlowTintObject } from './GlowTint'
import { rgbToHsl } from './Palette'
import { Ink } from './Theme'

function solid(r: number, g: number, b: number, n = 46 * 69): Uint8ClampedArray {
  const px = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) px.set([r, g, b, 255], i * 4)
  return px
}

describe('glowOf', () => {
  it('a grey picture gives the soft blue', () => {
    expect(glowOf('#808080')).toBe(Ink.AccentSoft)
  })
  it('a colour is made bright: lightness 0.6, saturation 0.6..0.95', () => {
    // Pure red: saturation 1 is held at 0.95, lightness set to 0.6.
    expect(glowOf('#ff0000')).toBe('#fa3838')
    expect(glowOf('rgba(255, 0, 0, 0.5)')).toBe('#fa3838')
  })
})

describe('colourOf', () => {
  it('a vibrant picture gives its own colour made bright', () => {
    const out = colourOf(solid(30, 90, 220), 46, 69)
    const n = parseInt(out.slice(1), 16)
    const [h, s, l] = rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255)
    expect(Math.abs(h - 220)).toBeLessThan(4)
    expect(s).toBeGreaterThanOrEqual(0.6 - 0.01)
    expect(l).toBeCloseTo(0.6, 1)
  })
  it('a picture with no colour at all: the soft blue', () => {
    expect(colourOf(solid(0, 0, 0), 46, 69)).toBe(Ink.AccentSoft)
  })
})

describe('GlowTint', () => {
  it('does nothing while off', () => {
    const g = new GlowTintObject()
    let asked = 0
    g.read = async () => {
      asked++
      return null
    }
    g.select('http://x/p.jpg')
    expect(asked).toBe(0)
    expect(g.color.value).toBe(Ink.AccentSoft)
  })
  it('works a poster out once, and a refused read falls back to the soft blue', async () => {
    const g = new GlowTintObject()
    g.enabled = true
    let asked = 0
    g.read = async (url) => {
      asked++
      return url.indexOf('red') >= 0 ? { data: solid(230, 20, 20), width: 46, height: 69 } : null
    }
    g.select('http://x/red.jpg')
    await new Promise((r) => setTimeout(r, 0))
    const red = g.color.value
    expect(red).not.toBe(Ink.AccentSoft)
    g.select('http://x/blocked.jpg')
    await new Promise((r) => setTimeout(r, 0))
    expect(g.color.value).toBe(Ink.AccentSoft)
    g.select('http://x/red.jpg')
    expect(g.color.value).toBe(red)
    expect(asked).toBe(2)
    g.selectFixed('#808080')
    expect(g.color.value).toBe(Ink.AccentSoft)
  })
})
