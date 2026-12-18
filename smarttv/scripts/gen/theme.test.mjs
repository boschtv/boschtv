import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fontHeights, fontMetrics } from './fonts.mjs'
import { textBox } from './theme.mjs'
import { res } from './util.mjs'

describe('the height of a line of text', () => {
  const { Geist, Roboto } = fontMetrics()

  it('reads how far Geist reaches above and below the line from the font itself', () => {
    expect(fontHeights(join(res, 'font/geist.ttf'))).toEqual({ ascent: 1.005, descent: 0.295 })
  })

  // Each row: a style's size and line height (sp), and what was measured on the Android TV emulator at 1080p.
  it('gives one line the height Android gives it: the font, whatever the line height says', () => {
    const oneLine = (size, line, m) => { const b = textBox(size, line, m); return [b.ascent, b.ascent + b.descent] }
    expect(oneLine(15, 22, Geist)).toEqual([30, 39])       // bodyLarge: 39 px, not the 44 of its line height
    expect(oneLine(15, 18.75, Geist)).toEqual([30, 39])    // titleMedium: 39 px, not 37.5
    expect(oneLine(11, 13.75, Geist)).toEqual([22, 28])    // labelSmall
    expect(oneLine(13, 18, Geist)).toEqual([26, 34])       // bodyMedium
    expect(oneLine(44, 48, Geist)).toEqual([88, 114])      // displayLarge: 114 px, not 96
    expect(oneLine(12, 16, Roboto)).toEqual([22, 28])      // bodySmall, Android's own font
  })

  it('puts the lines of a longer text a whole number of pixels apart', () => {
    expect(textBox(15, 18.75, Geist).pitch).toBe(38)       // 37.5 rounded up
    expect(textBox(15, 22, Geist).pitch).toBe(44)
    expect(textBox(11, 13.75, Geist).pitch).toBe(28)
  })

  it('knows what a browser adds over the first and under the last line', () => {
    const edges = (size, line, m) => { const b = textBox(size, line, m); return [b.above, b.below] }
    expect(edges(15, 22, Geist)).toEqual([2, 3])           // 44 - 39 = 5: a browser puts 2 above and 3 below
    expect(edges(13, 18, Geist)).toEqual([1, 1])
    expect(edges(15, 18.75, Geist)).toEqual([-1, 0])       // 38 - 39: it takes one off the top
    expect(edges(11, 13.75, Geist)).toEqual([0, 0])
    expect(edges(44, 48, Geist)).toEqual([-9, -9])
    expect(edges(14, 20, Roboto)).toEqual([3, 4])          // titleSmall: 40 - 33
  })

  it('keeps first line, pitch and last line adding up to the text Android draws', () => {
    // Three lines of bodyLarge on Android: 30 above the first line, 44 + 44 between, 9 under the last.
    const b = textBox(15, 22, Geist)
    expect(3 * b.pitch - b.above - b.below).toBe(30 + 44 + 44 + 9)
  })
})
