import { describe, expect, it } from 'vitest'
import postcss from 'postcss'
import { GRID_FAMILY, fontWeights, sizeName, sizeOf, weightOf } from './postcss-weight.mjs'
import { GRID_FAMILY as KIT_FAMILY, fontSize } from '../src/kit/text'

const run = (css) => postcss([fontWeights()]).process(css, { from: undefined }).css.replace(/\s+/g, ' ').trim()

describe('weightOf', () => {
  it('reads the five weights of the font, by number or by name', () => {
    expect([400, 500, 600, 700, 800].map((w) => weightOf(String(w)))).toEqual([400, 500, 600, 700, 800])
    expect(weightOf('normal')).toBe(400)
    expect(weightOf('bold')).toBe(700)
    expect(weightOf(' 600 ')).toBe(600)
  })
  it('names no font for anything else', () => {
    for (const v of ['inherit', 'lighter', '300', '900', '650', 'var(--w)']) expect(weightOf(v)).toBeNull()
  })
})

describe('fontWeights', () => {
  it('gives a rule that sets a weight the font family of that weight', () => {
    expect(run('.a { color: red; font-weight: 700; font-size: 3px }')).toBe('.a { color: red; font-weight: 700; font-family: var(--font-700); font-size: 3px }')
    expect(run('.a { font-weight: bold }')).toBe('.a { font-weight: bold; font-family: var(--font-700) }')
  })
  it('turns the plain family into the one of the weight, wherever it stands in the rule', () => {
    expect(run('.a { font-family: var(--font); font-size: 3px; font-weight: 500 }')).toBe('.a { font-family: var(--font-500); font-size: 3px; font-weight: 500 }')
  })
  it('lets an element with no weight of its own inherit the family', () => {
    expect(run('.a { font-family: var(--font); font-size: 3px }')).toBe('.a { font-size: 3px }')
  })
  it('keeps another font that a rule names itself', () => {
    expect(run('.a { font-family: monospace; font-weight: 700 }')).toBe('.a { font-family: monospace; font-weight: 700 }')
    expect(run('.a { font-family: inherit }')).toBe('.a { font-family: inherit }')
  })
  it('leaves a weight alone that names none of the five', () => {
    expect(run('.a { font-weight: inherit }')).toBe('.a { font-weight: inherit }')
  })
  it('takes the last weight when a rule sets it twice', () => {
    expect(run('.a { font-weight: 400; font-weight: 800 }')).toBe('.a { font-weight: 400; font-weight: 800; font-family: var(--font-800) }')
  })
  it('works rule by rule, also inside a media query', () => {
    expect(run('@media (min-width: 1px) { .a { font-weight: 600 } } .b { font-weight: 400 }')).toBe(
      '@media (min-width: 1px) { .a { font-weight: 600; font-family: var(--font-600) } } .b { font-weight: 400; font-family: var(--font-400) }',
    )
  })
})

const grid = (css) => postcss([fontWeights({ grid: true })]).process(css, { from: undefined }).css.replace(/\s+/g, ' ').trim()
const F = GRID_FAMILY

describe('sizeOf and sizeName', () => {
  it('reads a size in sp, dp or px as stage pixels and names it', () => {
    expect([sizeOf('15sp'), sizeOf('15dp'), sizeOf('30px'), sizeOf(' 13.5sp ')]).toEqual([30, 30, 30, 27])
    expect(sizeName(30)).toBe('Z30')
  })
  it('gives a size it cannot read, or a fraction of a pixel, a name no font has', () => {
    for (const v of ['1.2em', '80%', 'larger', 'var(--s)', 'calc(1px + 2px)']) expect(sizeOf(v)).toBeNull()
    expect(sizeName(null)).toBe('Zx')
    expect(sizeName(49.7)).toBe('Zx')
  })
})

describe('fontWeights, TEXT_GRID', () => {
  it('names the weight and writes the family, for a rule that sets a weight', () => {
    expect(grid('.a { font-weight: 700 }')).toBe(`.a { font-weight: 700; --f: Geist; --w: W700; font-family: ${F} }`)
    expect(grid('.a { font-weight: bold }')).toBe(`.a { font-weight: bold; --f: Geist; --w: W700; font-family: ${F} }`)
  })
  it('names the size and writes the family, for a rule that sets a size', () => {
    expect(grid('.a { font-size: 15sp }')).toBe(`.a { font-size: 15sp; --z: Z30; font-family: ${F} }`)
    expect(grid('.a { font-size: 1.2em }')).toBe(`.a { font-size: 1.2em; --z: Zx; font-family: ${F} }`)
  })
  it('names both for a rule that sets both, whatever their order', () => {
    expect(grid('.a { font-size: 11sp; color: red; font-weight: 600 }')).toBe(`.a { font-size: 11sp; --f: Geist; --w: W600; --z: Z22; color: red; font-weight: 600; font-family: ${F} }`)
  })
  it('turns the theme\'s families into the parts of the name', () => {
    expect(grid('.a { font-family: var(--font-800); font-size: 44sp; font-weight: 800 }')).toBe(`.a { font-family: ${F}; font-size: 44sp; --f: Geist; --w: W800; --z: Z88; font-weight: 800 }`)
    expect(grid('.a { font-family: var(--roboto-500); font-size: 14sp; font-weight: 500 }')).toBe(`.a { font-family: ${F}; font-size: 14sp; --f: Roboto; --w: W500; --z: Z28; font-weight: 500 }`)
    expect(grid('.a { font-family: var(--roboto-400); font-size: 16sp }')).toBe(`.a { font-family: ${F}; font-size: 16sp; --f: Roboto; --w: W400; --z: Z32 }`)
    expect(grid('.a { font-family: var(--font) }')).toBe(`.a { font-family: ${F}; --f: Geist }`)
  })
  it('takes the parent\'s part again for inherit', () => {
    expect(grid('.a { font-weight: inherit }')).toBe(`.a { font-weight: inherit; --f: inherit; --w: inherit; font-family: ${F} }`)
    expect(grid('.a { font-size: inherit }')).toBe(`.a { font-size: inherit; --z: inherit; font-family: ${F} }`)
  })
  it('keeps another font a rule names itself, and still tells the children its size', () => {
    expect(grid('.a { font-family: monospace; font-size: 10px }')).toBe('.a { font-family: monospace; font-size: 10px; --z: Z10 }')
    expect(grid('.a { font-family: inherit }')).toBe('.a { font-family: inherit }')
  })
  it('leaves a rule alone that sets neither', () => {
    expect(grid('.a { color: red; font-weight: 300 }')).toBe('.a { color: red; font-weight: 300 }')
  })
  it('is the family a size set in code writes too', () => {
    expect(KIT_FAMILY).toBe(GRID_FAMILY)
    expect(fontSize(15)).toEqual({ fontSize: '30px', '--z': 'Z30', fontFamily: GRID_FAMILY })
    expect(fontSize(24.85)).toEqual({ fontSize: '49.7px', '--z': 'Zx', fontFamily: GRID_FAMILY })
  })
})
