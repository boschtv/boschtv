import { describe, expect, it } from 'vitest'
import postcss from 'postcss'
import { androidLines, inSp } from './postcss-lines.mjs'

const metrics = { Geist: { ascent: 1.005, descent: 0.295 }, Roboto: { ascent: 1900 / 2048, descent: 500 / 2048 } }
// Spaces and line ends do not matter: one space around every brace.
const tidy = (css) => css.replace(/\s*([{}])\s*/g, ' $1 ').replace(/\s+/g, ' ').trim()
const run = (css) => tidy(postcss([androidLines({ metrics })]).process(css, { from: undefined }).css)

describe('inSp', () => {
  it('reads sp, dp and px', () => {
    expect(inSp('14sp')).toBe(14)
    expect(inSp('18.75dp')).toBe(18.75)
    expect(inSp('28px')).toBe(14)
    expect(inSp('1.2')).toBeNull()
    expect(inSp('normal')).toBeNull()
  })
})

describe('android-lines', () => {
  it('gives a text of its own size the line height Android gives it, for the element with the lines class', () => {
    // 14sp is 28 px: the font is 28 + 8 = 36 px tall, the lines 37.5 -> 38 px apart: one pixel more over the first line.
    expect(run('.title { font-size: 14sp; color: red; android-lines: 18.75sp }')).toBe(tidy(
      '.title { font-size: 14sp; color: red } .title.lines { line-height: 38px } .title.lines::before { margin-bottom: -1px } .title.lines::after { margin-top: -1px }'))
  })
  it('takes the size from the value when it is there', () => {
    // bodyLarge's numbers: 44 px from line to line, 2 px off the top and 3 off the bottom.
    expect(run('.plot { android-lines: 15sp 22sp }')).toBe(tidy(
      '.plot { } .plot.lines { line-height: 44px } .plot.lines::before { margin-bottom: -2px } .plot.lines::after { margin-top: -3px }'))
  })
  it('adds room where the font is taller than the line height', () => {
    expect(run('.big { android-lines: 44sp 48sp }')).toContain(tidy('.big.lines::before { margin-bottom: 9px }'))
  })
  it('leaves out an edge that needs nothing', () => {
    // 11sp / 13.75sp: the font is 28 px tall and the lines are 28 px apart.
    expect(run('.small { font-size: 11sp; android-lines: 13.75sp }')).toBe(tidy('.small { font-size: 11sp } .small.lines { line-height: 28px }'))
  })
  it('knows Android\'s own font', () => {
    // titleSmall's numbers: 26 + 7 = 33 px of font in 40 px of line.
    expect(run('.t { android-lines: 14sp 20sp roboto }')).toContain(tidy('.t.lines::before { margin-bottom: -3px } .t.lines::after { margin-top: -4px }'))
  })
  it('writes the rules for every selector of the rule, right after it', () => {
    expect(run('.a, .b[data-x] { font-size: 13sp; android-lines: 18sp } .c { color: red }')).toBe(tidy(
      '.a, .b[data-x] { font-size: 13sp } .a.lines, .b[data-x].lines { line-height: 36px } .a.lines::before, .b[data-x].lines::before { margin-bottom: -1px } ' +
      '.a.lines::after, .b[data-x].lines::after { margin-top: -1px } .c { color: red }'))
  })
  it('refuses what it cannot read', () => {
    expect(() => run('.a { android-lines: 18sp }')).toThrow(/android-lines/)
    expect(() => run('.a { font-size: 13sp; android-lines: tall }')).toThrow(/android-lines/)
    expect(() => run('.a { android-lines: 1sp 2sp 3sp }')).toThrow(/android-lines/)
  })
})
