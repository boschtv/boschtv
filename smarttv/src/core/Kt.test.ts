import { describe, expect, it } from 'vitest'
import { BE, BS, Regex, bit, formatFixed, isBlank, isLetter, javaDoubleToString, longToInt, maskAnd, maskHas, maskOr, toIntOrNull, toLongOrNull, trim } from './Kt'

describe('Kt', () => {
  it('masks work beyond 32 bits', () => {
    const a = maskOr(bit(3), bit(40))
    expect(maskHas(a, bit(40))).toBe(true)
    expect(maskHas(a, bit(41))).toBe(false)
    expect(maskAnd(a, bit(3))).toBe(8)
    expect(maskOr(bit(31), bit(32))).toBe(Math.pow(2, 31) + Math.pow(2, 32))
  })

  it('trims what Kotlin trims', () => {
    expect(trim('\u00a0 x \u001f')).toBe('x')
    expect(trim('\ufeffx')).toBe('\ufeffx') // Kotlin keeps the byte order mark; JavaScript would not
    expect(isBlank(' \u2003 ')).toBe(true)
    expect(isLetter('é')).toBe(true)
    expect(isLetter('1')).toBe(false)
  })

  it('reads numbers like Kotlin', () => {
    expect(toIntOrNull('٣')).toBe(3)
    expect(toIntOrNull('2147483648')).toBeNull()
    expect(toLongOrNull('+7')).toBe(7)
    expect(toLongOrNull('7.5')).toBeNull()
    expect(longToInt(4294967297)).toBe(1)
    expect(javaDoubleToString(1e-5)).toBe('1.0E-5')
    expect(javaDoubleToString(1e7)).toBe('1.0E7')
    expect(javaDoubleToString(100.25)).toBe('100.25')
    expect(formatFixed(4.55, 1)).toBe('4.6') // toFixed would say 4.5
  })

  it('\\b is the ICU one: accents are letters', () => {
    const re = new Regex(`${BS}(act)${BE}`, true)
    expect(re.containsMatchIn('an ACT here')).toBe(true)
    expect(re.containsMatchIn('éact')).toBe(false)
    expect(re.containsMatchIn('actés')).toBe(false)
    expect(re.find('x act')?.start).toBe(2)
  })

  it('\\p{N} is every number: digits, fractions, Roman numerals, superscripts', () => {
    const n = new Regex('^\\p{N}$')
    for (const c of ['7', '٣', '½', 'Ⅳ', '²', '𝟘']) expect(n.containsMatchIn(c)).toBe(true)
    for (const c of ['a', ' ', '-', 'é']) expect(n.containsMatchIn(c)).toBe(false)
    // Inside a class, with letters.
    expect(new Regex('^[\\p{L}\\p{N}]+$').containsMatchIn('Ajax½')).toBe(true)
    expect(new Regex('^[\\p{L}\\p{N}]+$').containsMatchIn('Ajax-1')).toBe(false)
  })

  it('does not share a global expression between calls', () => {
    const re = new Regex('a')
    expect(re.findAll('aXa').length).toBe(2)
    expect(re.findAll('aXa').length).toBe(2)
    expect(re.replace('aXa', 'b')).toBe('bXb')
  })
})
