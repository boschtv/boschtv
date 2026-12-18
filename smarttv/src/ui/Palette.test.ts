import { describe, expect, it } from 'vitest'
import { coilSize, darkTint } from './HeroArt'
import { hslToHex, hslToRgb, paletteOf, paletteOfSmall, rgbToHsl, scaleBitmapDown, scaledSize } from './Palette'
import { PICTURES } from './Palette.fixtures'

/** The pixels a fixture stands for: every colour as often as the picture has it (their order does not matter). */
function pixelsOf(histogram: string): Uint8Array {
  const pairs = histogram.split(' ').map((pair) => pair.split('.').map((n) => parseInt(n, 36)))
  const total = pairs.reduce((sum, [, n]) => sum + n, 0)
  const px = new Uint8Array(total * 4)
  let at = 0
  for (const [c, n] of pairs) {
    for (let i = 0; i < n; i++) {
      px[at++] = ((c >> 10) & 31) << 3
      px[at++] = ((c >> 5) & 31) << 3
      px[at++] = (c & 31) << 3
      px[at++] = 255
    }
  }
  return px
}

function solid(colours: Array<[number, number, number, number]>): Uint8Array {
  const out: number[] = []
  for (const [r, g, b, n] of colours) for (let i = 0; i < n; i++) out.push(r, g, b, 255)
  return new Uint8Array(out)
}

describe('the page colour of real pictures, as the Android app shows it', () => {
  for (const picture of PICTURES) {
    it(picture.title, () => {
      expect(darkTint(paletteOfSmall(pixelsOf(picture.histogram)))).toBe(picture.android)
    })
  }
})

describe('Palette', () => {
  it('makes a large picture small before counting: at most 112 x 112 in area, sizes rounded up', () => {
    expect(scaledSize(300, 169)).toEqual([150, 85])
    expect(scaledSize(113, 169)).toEqual([92, 137])
    expect(scaledSize(46, 69)).toEqual([46, 69])
    expect(scaledSize(112, 112)).toEqual([112, 112])
  })

  it('keeps the first of every two columns of a picture made half as wide, as Skia does', () => {
    // Columns 0, 2, 4... are blue and the others red: only blue is left.
    const px = new Uint8Array(300 * 169 * 4)
    for (let y = 0; y < 169; y++) {
      for (let x = 0; x < 300; x++) px.set(x % 2 === 0 ? [20, 40, 200, 255] : [200, 40, 20, 255], (y * 300 + x) * 4)
    }
    const small = scaleBitmapDown(px, 300, 169)
    expect(small.length).toBe(150 * 85 * 4)
    for (let i = 0; i < small.length; i += 4) expect(small[i]).toBe(20)
    expect(paletteOf(px, 300, 169).swatches.map((s) => s.rgb)).toEqual([[16, 40, 200]])
  })

  it('leaves near black, near white and skin-like colours out', () => {
    const p = paletteOfSmall(solid([[4, 4, 4, 50], [250, 250, 250, 50], [200, 150, 120, 50], [30, 90, 220, 10]]))
    expect(p.swatches.map((s) => s.rgb)).toEqual([[24, 88, 216]])
    expect(p.dominantSwatch!.population).toBe(10)
  })

  it('gives a colour to one target only: light vibrant is filled before vibrant', () => {
    // One bright, strong colour fits both; light vibrant comes first and takes it.
    const p = paletteOfSmall(solid([[120, 160, 250, 100]]))
    expect(p.lightVibrantSwatch).not.toBeNull()
    expect(p.vibrantSwatch).toBeNull()
    expect(p.dominantSwatch).toBe(p.lightVibrantSwatch)
  })

  it('a few colours are kept as they are; many are boxed into at most the number asked for', () => {
    const few = paletteOfSmall(solid([[220, 40, 40, 300], [88, 88, 96, 600]]))
    expect(few.swatches.map((s) => [s.rgb, s.population])).toEqual([[[88, 88, 96], 600], [[216, 40, 40], 300]])
    const many: Array<[number, number, number, number]> = []
    for (let r = 0; r < 8; r++) for (let b = 0; b < 8; b++) many.push([40 + r * 24, 60, 40 + b * 24, 1 + ((r * 7 + b * 3) % 5)])
    const boxed = paletteOfSmall(solid(many), 12)
    expect(boxed.swatches.length).toBeLessThanOrEqual(12)
    expect(boxed.swatches.reduce((n, s) => n + s.population, 0)).toBeLessThanOrEqual(many.reduce((n, c) => n + c[3], 0))
  })

  it('nothing to go on: no swatches at all', () => {
    const p = paletteOfSmall(solid([[0, 0, 0, 100]]))
    expect(p.swatches).toEqual([])
    expect(p.dominantSwatch).toBeNull()
    expect(darkTint(p)).toBeNull()
  })
})

describe('ColorUtils', () => {
  it('RGBToHSL and HSLToColor, with the rounding of 32-bit floats', () => {
    expect(rgbToHsl(0, 0, 255)).toEqual([240, 1, 0.5])
    expect(rgbToHsl(88, 96, 96)[0]).toBe(180)
    expect(hslToRgb(0, 1, 0.5)).toEqual([255, 0, 0])
    expect(hslToHex(180, Math.fround(0.6), Math.fround(0.11))).toBe('#0b2d2d')
    expect(hslToHex(359.9, 1, 0.5)).toBe('#ff0000')
  })
})

describe('coilSize', () => {
  it('a picture of the asked size stays; a larger one is halved first and then fitted', () => {
    expect(coilSize(300, 169, 300, 169)).toEqual([300, 169, 300, 169])
    expect(coilSize(300, 450, 300, 169)).toEqual([150, 225, 113, 169])
    expect(coilSize(92, 138, 46, 69)).toEqual([46, 69, 46, 69])
    expect(coilSize(1280, 720, 300, 169)).toEqual([320, 180, 300, 169])
  })
})
