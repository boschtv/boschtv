import { describe, it, expect } from 'vitest'
import * as s from './strings'

describe('substring helpers', () => {
  it('substringBefore / After split at the first delimiter', () => {
    expect(s.substringBefore('a.b.c', '.')).toBe('a')
    expect(s.substringAfter('a.b.c', '.')).toBe('b.c')
  })

  it('without the delimiter they return the whole string, or the given default', () => {
    expect(s.substringBefore('abc', '.')).toBe('abc')
    expect(s.substringAfter('abc', '.')).toBe('abc')
    expect(s.substringBefore('abc', '.', '')).toBe('')
    expect(s.substringAfter('abc', '.', 'none')).toBe('none')
  })

  it('substringBeforeLast / AfterLast split at the last delimiter', () => {
    expect(s.substringBeforeLast('a.b.c', '.')).toBe('a.b')
    expect(s.substringAfterLast('a.b.c', '.')).toBe('c')
    expect(s.substringBeforeLast('abc', '.')).toBe('abc')
    expect(s.substringAfterLast('abc', '.', '')).toBe('')
  })

  it('a multi-character delimiter is skipped whole', () => {
    expect(s.substringAfter('a::b', '::')).toBe('b')
    expect(s.substringAfterLast('a::b::c', '::')).toBe('c')
  })

  it('a delimiter at the very start or end', () => {
    expect(s.substringBefore('.a', '.')).toBe('')
    expect(s.substringAfter('a.', '.')).toBe('')
  })
})

describe('removePrefix / Suffix / Surrounding', () => {
  it('removes once, only when present', () => {
    expect(s.removePrefix('foobar', 'foo')).toBe('bar')
    expect(s.removePrefix('foofoo', 'foo')).toBe('foo')
    expect(s.removePrefix('bar', 'foo')).toBe('bar')
    expect(s.removePrefix('bar', '')).toBe('bar')
    expect(s.removeSuffix('foobar', 'bar')).toBe('foo')
    expect(s.removeSuffix('foobar', 'baz')).toBe('foobar')
    expect(s.removeSuffix('x', '')).toBe('x')
  })

  it('removeSurrounding needs both, and enough length', () => {
    expect(s.removeSurrounding('"hi"', '"')).toBe('hi')
    expect(s.removeSurrounding('[hi]', '[', ']')).toBe('hi')
    expect(s.removeSurrounding('"hi', '"')).toBe('"hi')
    expect(s.removeSurrounding('"', '"')).toBe('"') // too short to hold both
    expect(s.removeSurrounding('""', '"')).toBe('')
  })
})

describe('blank checks', () => {
  it('isBlank treats null, undefined, empty and white space as blank', () => {
    expect(s.isBlank(null)).toBe(true)
    expect(s.isBlank(undefined)).toBe(true)
    expect(s.isBlank('')).toBe(true)
    expect(s.isBlank(' \t\n')).toBe(true)
    expect(s.isBlank(' a ')).toBe(false)
    expect(s.isNotBlank('a')).toBe(true)
    expect(s.isNotBlank(null)).toBe(false)
  })

  it('ifBlank and ifEmpty differ on white space', () => {
    expect(s.ifBlank('  ', () => 'x')).toBe('x')
    expect(s.ifBlank('a', () => 'x')).toBe('a')
    expect(s.ifEmpty('  ', () => 'x')).toBe('  ')
    expect(s.ifEmpty('', () => 'x')).toBe('x')
  })
})

describe('ignore-case helpers', () => {
  it('equalsIgnoreCase, with nulls only equal to nulls', () => {
    expect(s.equalsIgnoreCase('AbC', 'aBc')).toBe(true)
    expect(s.equalsIgnoreCase('a', 'b')).toBe(false)
    expect(s.equalsIgnoreCase(null, null)).toBe(true)
    expect(s.equalsIgnoreCase(null, 'a')).toBe(false)
    expect(s.equalsIgnoreCase(undefined, null)).toBe(true)
  })

  it('starts / ends / contains', () => {
    expect(s.startsWithIgnoreCase('Hello', 'HE')).toBe(true)
    expect(s.startsWithIgnoreCase('He', 'hello')).toBe(false)
    expect(s.endsWithIgnoreCase('Hello', 'LLO')).toBe(true)
    expect(s.endsWithIgnoreCase('lo', 'hello')).toBe(false)
    expect(s.endsWithIgnoreCase('abc', '')).toBe(true)
    expect(s.containsIgnoreCase('Hello World', 'O W')).toBe(true)
    expect(s.containsIgnoreCase('Hello', 'xyz')).toBe(false)
    expect(s.containsIgnoreCase('Hello', '')).toBe(true)
  })
})

describe('number parsing', () => {
  it('toIntOrNull accepts digits with an optional sign only', () => {
    expect(s.toIntOrNull('42')).toBe(42)
    expect(s.toIntOrNull('-7')).toBe(-7)
    expect(s.toIntOrNull('+7')).toBe(7)
    expect(s.toIntOrNull('007')).toBe(7)
  })

  it('toIntOrNull rejects everything else: white space, decimals, exponents, hex, empty, signs alone', () => {
    for (const bad of ['', ' 1', '1 ', '1.0', '1e3', '0x10', '-', '+', 'abc', '1,000', '--1', '1_000', 'NaN', 'Infinity']) {
      expect(s.toIntOrNull(bad), JSON.stringify(bad)).toBeNull()
    }
    expect(s.toIntOrNull(null)).toBeNull()
    expect(s.toIntOrNull(undefined)).toBeNull()
  })

  it('toIntOrNull stays inside the 32-bit range', () => {
    expect(s.toIntOrNull('2147483647')).toBe(2147483647)
    expect(s.toIntOrNull('2147483648')).toBeNull()
    expect(s.toIntOrNull('-2147483648')).toBe(-2147483648)
    expect(s.toIntOrNull('-2147483649')).toBeNull()
  })

  it('toIntOrNull of "-0" is a plain zero, not minus zero', () => {
    expect(Object.is(s.toIntOrNull('-0'), 0)).toBe(true)
    expect(Object.is(s.toLongOrNull('-0'), 0)).toBe(true)
  })

  it('toLongOrNull takes what a double holds exactly', () => {
    expect(s.toLongOrNull('9007199254740991')).toBe(9007199254740991)
    expect(s.toLongOrNull('1700000000000')).toBe(1700000000000)
    expect(s.toLongOrNull('9007199254740993')).toBeNull()
    expect(s.toLongOrNull('1.5')).toBeNull()
    expect(s.toLongOrNull('')).toBeNull()
    expect(s.toLongOrNull(null)).toBeNull()
  })

  it('toDoubleOrNull accepts decimals and exponents', () => {
    expect(s.toDoubleOrNull('1.5')).toBe(1.5)
    expect(s.toDoubleOrNull('-.5')).toBe(-0.5)
    expect(s.toDoubleOrNull('5.')).toBe(5)
    expect(s.toDoubleOrNull('1e3')).toBe(1000)
    expect(s.toDoubleOrNull('2E-2')).toBe(0.02)
    expect(s.toDoubleOrNull('7')).toBe(7)
  })

  it('toDoubleOrNull rejects text, empty and blank', () => {
    for (const bad of ['', ' ', 'abc', '1.2.3', '1,5', '.', 'e5', '1e']) {
      expect(s.toDoubleOrNull(bad), JSON.stringify(bad)).toBeNull()
    }
    expect(s.toDoubleOrNull(null)).toBeNull()
  })

  it('toDoubleOrNull reads what Java reads: a trailing f or d, NaN and Infinity', () => {
    expect(s.toDoubleOrNull('1f')).toBe(1)
    expect(s.toDoubleOrNull('2.5D')).toBe(2.5)
    expect(s.toDoubleOrNull(' 7.5 ')).toBe(7.5)
    expect(s.toDoubleOrNull('NaN')).toBeNaN()
    expect(s.toDoubleOrNull('Infinity')).toBe(Infinity)
    expect(s.toDoubleOrNull('-Infinity')).toBe(-Infinity)
    expect(s.toDoubleOrNull('f')).toBeNull()
  })
})

describe('lines, capitalize, pad', () => {
  it('lines splits on \\n, \\r\\n and \\r, and keeps a last empty line like Kotlin', () => {
    expect(s.lines('a\nb\r\nc\rd')).toEqual(['a', 'b', 'c', 'd'])
    expect(s.lines('a\n')).toEqual(['a', ''])
    expect(s.lines('')).toEqual([''])
    expect(s.lines('a\r\n\r\nb')).toEqual(['a', '', 'b'])
  })

  it('capitalize', () => {
    expect(s.capitalize('abc')).toBe('Abc')
    expect(s.capitalize('')).toBe('')
    expect(s.capitalize('Abc')).toBe('Abc')
  })

  it('pad works like "%02d".format', () => {
    expect(s.pad(5)).toBe('05')
    expect(s.pad(12)).toBe('12')
    expect(s.pad(123)).toBe('123')
    expect(s.pad(7, 3)).toBe('007')
    expect(s.pad(-5)).toBe('-05')
    expect(s.pad(0)).toBe('00')
    expect(s.pad(5.9)).toBe('05')
  })
})
