import { describe, expect, it } from 'vitest'
import postcss from 'postcss'
import { fontWeights, weightOf } from './postcss-weight.mjs'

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
