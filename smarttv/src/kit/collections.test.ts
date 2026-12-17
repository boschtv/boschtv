import { describe, it, expect } from 'vitest'
import * as c from './collections'

describe('compareValues', () => {
  it('null (and undefined) is less than anything and equal to itself', () => {
    expect(c.compareValues(null, 1)).toBe(-1)
    expect(c.compareValues(1, null)).toBe(1)
    expect(c.compareValues(null, null)).toBe(0)
    expect(c.compareValues(undefined, null)).toBe(0)
    expect(c.compareValues(null, -Infinity)).toBe(-1)
    expect(c.compareValues(undefined, '')).toBe(-1)
  })

  it('orders numbers and strings', () => {
    expect(c.compareValues(1, 2)).toBe(-1)
    expect(c.compareValues(2, 1)).toBe(1)
    expect(c.compareValues(2, 2)).toBe(0)
    expect(c.compareValues('a', 'b')).toBe(-1)
  })

  it('compares strings by code unit, so upper case comes before lower case', () => {
    expect(c.compareValues('Z', 'a')).toBe(-1)
    expect(c.compareValues('a', 'B')).toBe(1)
    expect(c.compareValues('10', '9')).toBe(-1)
  })
})

describe('comparators', () => {
  const rows = [
    { a: 2, b: 'x' },
    { a: 1, b: 'z' },
    { a: 1, b: 'y' },
    { a: null as number | null, b: 'q' },
  ]

  it('compareBy goes through the selectors in order', () => {
    const out = c.sortedWith(rows, c.compareBy<(typeof rows)[0]>((r) => r.a, (r) => r.b))
    expect(out.map((r) => r.b)).toEqual(['q', 'y', 'z', 'x'])
  })

  it('compareByDescending and thenBy', () => {
    const cmp = c.thenBy(c.compareByDescending<(typeof rows)[0]>((r) => r.a), (r) => r.b)
    expect(c.sortedWith(rows, cmp).map((r) => r.b)).toEqual(['x', 'y', 'z', 'q'])
  })

  it('thenByDescending, thenWith and reversedOrder', () => {
    const base = c.compareBy<(typeof rows)[0]>((r) => r.a)
    expect(c.sortedWith(rows, c.thenByDescending(base, (r) => r.b)).map((r) => r.b)).toEqual(['q', 'z', 'y', 'x'])
    expect(c.sortedWith(rows, c.thenWith(base, c.compareBy((r) => r.b))).map((r) => r.b)).toEqual(['q', 'y', 'z', 'x'])
    expect(c.sortedWith(rows, c.reversedOrder(c.compareBy<(typeof rows)[0]>((r) => r.a, (r) => r.b))).map((r) => r.b)).toEqual(['x', 'z', 'y', 'q'])
  })
})

describe('stable sorts', () => {
  // Array.prototype.sort is not stable before Chromium 70; Kotlin's sorts are.
  const thousand = Array.from({ length: 1000 }, (_, i) => ({ k: i % 3, id: i }))

  it('sortedBy keeps the order of equal keys', () => {
    const out = c.sortedBy(thousand, (x) => x.k)
    for (let i = 1; i < out.length; i++) {
      const p = out[i - 1]!
      const q = out[i]!
      expect(p.k <= q.k).toBe(true)
      if (p.k === q.k) expect(p.id).toBeLessThan(q.id)
    }
  })

  it('sortedByDescending also keeps the original order among equals', () => {
    const out = c.sortedByDescending(thousand, (x) => x.k)
    expect(out[0]!.k).toBe(2)
    for (let i = 1; i < out.length; i++) {
      const p = out[i - 1]!
      const q = out[i]!
      if (p.k === q.k) expect(p.id).toBeLessThan(q.id)
    }
  })

  it('a thousand equal keys stay exactly as they were', () => {
    const same = Array.from({ length: 1000 }, (_, i) => ({ k: 1, id: i }))
    expect(c.sortedBy(same, (x) => x.k).map((x) => x.id)).toEqual(same.map((x) => x.id))
    expect(c.sortedWith(same, () => 0).map((x) => x.id)).toEqual(same.map((x) => x.id))
    expect(c.sortedByDescending(same, (x) => x.k).map((x) => x.id)).toEqual(same.map((x) => x.id))
  })

  it('does not change the input', () => {
    const input = [3, 1, 2]
    c.sorted(input)
    expect(input).toEqual([3, 1, 2])
  })

  it('sorted and sortedDescending, with nulls first and last', () => {
    expect(c.sorted([3, null, 1, 2])).toEqual([null, 1, 2, 3])
    expect(c.sortedDescending([3, null, 1, 2])).toEqual([3, 2, 1, null])
    expect(c.sorted(['b', 'B', 'a'])).toEqual(['B', 'a', 'b'])
  })
})

describe('grouping and keys', () => {
  it('groupBy keeps first-seen group order and item order', () => {
    const g = c.groupBy([1, 2, 3, 4, 5], (n) => n % 2)
    expect(Array.from(g.keys())).toEqual([1, 0])
    expect(g.get(1)).toEqual([1, 3, 5])
    expect(g.get(0)).toEqual([2, 4])
  })

  it('associateBy: the last item with a key wins, the key keeps its first place', () => {
    const m = c.associateBy([{ k: 'a', v: 1 }, { k: 'b', v: 2 }, { k: 'a', v: 3 }], (x) => x.k)
    expect(m.get('a')!.v).toBe(3)
    expect(Array.from(m.keys())).toEqual(['a', 'b'])
  })

  it('associate and associateWith: last wins', () => {
    expect(Array.from(c.associate([1, 2, 1], (n) => [n, n * 10]))).toEqual([[1, 10], [2, 20]])
    expect(c.associateWith(['a', 'bb'], (s) => s.length).get('bb')).toBe(2)
  })

  it('distinctBy: the first item with a key stays', () => {
    const out = c.distinctBy([{ k: 1, v: 'a' }, { k: 2, v: 'b' }, { k: 1, v: 'c' }], (x) => x.k)
    expect(out.map((x) => x.v)).toEqual(['a', 'b'])
    expect(c.distinct([1, 2, 1, 3, 2])).toEqual([1, 2, 3])
  })

  it('getOrPut makes a value once, also a falsy one', () => {
    const m = new Map<string, number>()
    let made = 0
    expect(c.getOrPut(m, 'a', () => (made++, 0))).toBe(0)
    expect(c.getOrPut(m, 'a', () => (made++, 5))).toBe(0)
    expect(made).toBe(1)
  })
})

describe('slicing', () => {
  it('partition', () => {
    expect(c.partition([1, 2, 3, 4], (n) => n > 2)).toEqual([[3, 4], [1, 2]])
  })

  it('chunked keeps the short last chunk', () => {
    expect(c.chunked([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(c.chunked([], 3)).toEqual([])
  })

  it('zip stops at the shorter list', () => {
    expect(c.zip([1, 2, 3], ['a', 'b'])).toEqual([[1, 'a'], [2, 'b']])
  })

  it('take / takeLast / drop treat negative and big numbers like Kotlin (clamped)', () => {
    expect(c.take([1, 2, 3], 2)).toEqual([1, 2])
    expect(c.take([1, 2, 3], 10)).toEqual([1, 2, 3])
    expect(c.take([1, 2, 3], 0)).toEqual([])
    expect(c.take([1, 2, 3], -1)).toEqual([])
    expect(c.takeLast([1, 2, 3], 2)).toEqual([2, 3])
    expect(c.takeLast([1, 2, 3], 0)).toEqual([])
    expect(c.takeLast([1, 2, 3], 9)).toEqual([1, 2, 3])
    expect(c.drop([1, 2, 3], 1)).toEqual([2, 3])
    expect(c.drop([1, 2, 3], -2)).toEqual([1, 2, 3])
    expect(c.drop([1, 2, 3], 5)).toEqual([])
  })

  it('takeWhile and dropWhile', () => {
    expect(c.takeWhile([1, 2, 5, 1], (n) => n < 3)).toEqual([1, 2])
    expect(c.dropWhile([1, 2, 5, 1], (n) => n < 3)).toEqual([5, 1])
    expect(c.dropWhile([1, 2], (n) => n < 3)).toEqual([])
  })
})

describe('nulls and searching', () => {
  it('mapNotNull and filterNotNull drop null and undefined but keep 0 and empty strings', () => {
    expect(c.mapNotNull([1, 2, 3], (n) => (n === 2 ? null : n === 3 ? undefined : 0))).toEqual([0])
    expect(c.filterNotNull([0, null, '', undefined, false])).toEqual([0, '', false])
  })

  it('mapNotNull passes the index', () => {
    expect(c.mapNotNull(['a', 'b'], (_, i) => i)).toEqual([0, 1])
  })

  it('firstOrNull / lastOrNull', () => {
    expect(c.firstOrNull([])).toBeNull()
    expect(c.firstOrNull([0, 1])).toBe(0)
    expect(c.firstOrNull([1, 2, 3], (n) => n > 1)).toBe(2)
    expect(c.lastOrNull([1, 2, 3], (n) => n < 3)).toBe(2)
    expect(c.lastOrNull([1, 2, 3])).toBe(3)
    expect(c.lastOrNull([])).toBeNull()
  })

  it('count and sumOf', () => {
    expect(c.count([1, 2, 3], (n) => n > 1)).toBe(2)
    expect(c.sumOf([{ n: 1 }, { n: 2.5 }], (x) => x.n)).toBe(3.5)
    expect(c.sumOf([], (x: number) => x)).toBe(0)
  })

  it('maxByOrNull / minByOrNull: the first of the ties', () => {
    const items = [{ id: 1, s: 5 }, { id: 2, s: 9 }, { id: 3, s: 9 }, { id: 4, s: 1 }, { id: 5, s: 1 }]
    expect(c.maxByOrNull(items, (x) => x.s)!.id).toBe(2)
    expect(c.minByOrNull(items, (x) => x.s)!.id).toBe(4)
    expect(c.maxByOrNull([], (x: number) => x)).toBeNull()
  })

  it('maxByOrNull sees a null key as the smallest', () => {
    expect(c.maxByOrNull([{ k: null as number | null, id: 1 }, { k: 0, id: 2 }], (x) => x.k)!.id).toBe(2)
    expect(c.minByOrNull([{ k: 0 as number | null, id: 1 }, { k: null, id: 2 }], (x) => x.k)!.id).toBe(2)
  })

  it('maxOfOrNull / minOfOrNull', () => {
    expect(c.maxOfOrNull([1, 3, 2], (n) => n)).toBe(3)
    expect(c.minOfOrNull([1, 3, 2], (n) => n)).toBe(1)
    expect(c.maxOfOrNull([], (n: number) => n)).toBeNull()
    expect(c.minOfOrNull([-5], (n) => n)).toBe(-5)
  })
})

describe('coerce and shuffled', () => {
  it('coerceIn / AtLeast / AtMost', () => {
    expect(c.coerceIn(5, 0, 3)).toBe(3)
    expect(c.coerceIn(-1, 0, 3)).toBe(0)
    expect(c.coerceIn(2, 0, 3)).toBe(2)
    expect(c.coerceAtLeast(1, 2)).toBe(2)
    expect(c.coerceAtMost(5, 2)).toBe(2)
  })

  it('shuffled returns a copy with the same items and follows the given random', () => {
    const input = [1, 2, 3, 4, 5]
    const out = c.shuffled(input, () => 0)
    expect(input).toEqual([1, 2, 3, 4, 5])
    expect(out.slice().sort()).toEqual(input)
    expect(c.shuffled(input, () => 0)).toEqual(out)
    expect(c.shuffled([], () => 0.5)).toEqual([])
  })

  it('shuffled can produce every position (random just below 1 keeps the order)', () => {
    expect(c.shuffled([1, 2, 3], () => 0.999)).toEqual([1, 2, 3])
  })
})
