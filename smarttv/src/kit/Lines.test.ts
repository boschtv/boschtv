import { describe, expect, it } from 'vitest'
import { lineStart, lineTops } from './Lines'

describe('Lines: where the last line starts', () => {
  // "aaaa bbbb cccc dddd" in lines of five characters: a line per word.
  const lineOf = (index: number): number => Math.floor(index / 5)

  it('finds the first character of a line', () => {
    expect(lineStart(19, lineOf, 0)).toBe(0)
    expect(lineStart(19, lineOf, 1)).toBe(5)
    expect(lineStart(19, lineOf, 3)).toBe(15)
  })

  it('says so when the text has no such line', () => {
    expect(lineStart(19, lineOf, 4)).toBeNull()
    expect(lineStart(0, lineOf, 0)).toBeNull()
  })

  it('asks about few characters of a long text', () => {
    let asked = 0
    const at = lineStart(5000, (i) => { asked++; return i < 3210 ? 0 : 1 }, 1)
    expect(at).toBe(3210)
    expect(asked).toBeLessThan(20)
  })

  it('counts the lines of pieces of text by their tops', () => {
    expect(lineTops([{ top: 10, width: 300 }, { top: 54.2, width: 280 }, { top: 54, width: 20 }, { top: 98, width: 100 }])).toEqual([10, 54.2, 98])
    expect(lineTops([])).toEqual([])
  })
})
