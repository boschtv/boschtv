import { describe, it, expect } from 'vitest'
import { sameValue } from './equals'

describe('sameValue: Kotlin equals for values kept in state', () => {
  it('plain values', () => {
    expect(sameValue(1, 1)).toBe(true)
    expect(sameValue('a', 'a')).toBe(true)
    expect(sameValue(NaN, NaN)).toBe(true)
    expect(sameValue(1, '1')).toBe(false)
    expect(sameValue(null, undefined)).toBe(false)
    expect(sameValue(null, null)).toBe(true)
    expect(sameValue(0, null)).toBe(false)
  })

  it('lists by content and order', () => {
    expect(sameValue([], [])).toBe(true)
    expect(sameValue([1, 2], [1, 2])).toBe(true)
    expect(sameValue([1, 2], [2, 1])).toBe(false)
    expect(sameValue([1, 2], [1, 2, 3])).toBe(false)
    expect(sameValue([[1], [2]], [[1], [2]])).toBe(true)
    expect(sameValue([], {})).toBe(false)
  })

  it('sets and maps by content, in any order', () => {
    expect(sameValue(new Set(), new Set())).toBe(true)
    expect(sameValue(new Set([1, 2]), new Set([2, 1]))).toBe(true)
    expect(sameValue(new Set([1, 2]), new Set([1, 3]))).toBe(false)
    expect(sameValue(new Map([['a', 1]]), new Map([['a', 1]]))).toBe(true)
    expect(sameValue(new Map([['a', 1]]), new Map([['a', 2]]))).toBe(false)
    expect(sameValue(new Map([['a', 1]]), new Map([['b', 1]]))).toBe(false)
    expect(sameValue(new Map([['a', undefined]]), new Map([['b', undefined]]))).toBe(false)
    expect(sameValue(new Set([1]), new Map([[1, 1]]))).toBe(false)
    expect(sameValue(new Set([1]), [1])).toBe(false)
  })

  it('plain objects by content, like a data class', () => {
    expect(sameValue({ id: 1, name: 'a' }, { id: 1, name: 'a' })).toBe(true)
    expect(sameValue({ id: 1, name: 'a' }, { name: 'a', id: 1 })).toBe(true)
    expect(sameValue({ id: 1 }, { id: 1, name: undefined })).toBe(false)
    expect(sameValue({ id: 1, at: { x: 1 } }, { id: 1, at: { x: 1 } })).toBe(true)
    expect(sameValue({ id: 1, at: { x: 1 } }, { id: 1, at: { x: 2 } })).toBe(false)
    expect(sameValue([{ id: 1 }], [{ id: 1 }])).toBe(true)
  })

  it('an empty object is a mark: only itself', () => {
    const mark = {}
    expect(sameValue(mark, mark)).toBe(true)
    expect(sameValue({}, {})).toBe(false)
    expect(sameValue({ token: {} }, { token: {} })).toBe(false)
  })

  it('functions and instances of a class only equal themselves', () => {
    class Requester {}
    const fn = () => 1
    expect(sameValue(fn, fn)).toBe(true)
    expect(sameValue(() => 1, () => 1)).toBe(false)
    expect(sameValue(new Requester(), new Requester())).toBe(false)
    expect(sameValue({ go: fn }, { go: fn })).toBe(true)
    expect(sameValue({ go: () => 1 }, { go: () => 1 })).toBe(false)
    expect(sameValue(new Date(5), new Date(5))).toBe(false)
  })

  it('a class with equals() decides for itself, among its own kind', () => {
    class Track {
      constructor(readonly id: string, readonly label: string) {}
      equals(other: unknown): boolean {
        return other instanceof Track && other.id === this.id && other.label === this.label
      }
    }
    class Other {
      constructor(readonly id: string) {}
      equals(): boolean {
        return true
      }
    }
    expect(sameValue(new Track('a', 'A'), new Track('a', 'A'))).toBe(true)
    expect(sameValue(new Track('a', 'A'), new Track('a', 'B'))).toBe(false)
    expect(sameValue(new Other('a'), new Track('a', 'A'))).toBe(false)
    expect(sameValue([new Track('a', 'A')], [new Track('a', 'A')])).toBe(true)
  })

  it('a circle of objects ends as "not the same" instead of never ending', () => {
    const a: Record<string, unknown> = { n: 1 }
    a.self = a
    const b: Record<string, unknown> = { n: 1 }
    b.self = b
    expect(sameValue(a, b)).toBe(false)
  })
})
