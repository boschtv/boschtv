import { describe, expect, it } from 'vitest'
import { glideOf, landing, nearest, nextSet, placeOf, type RowSize } from './rowSwipe'

/** [count] tiles of [width] with 8 between them, on a phone 390 wide with 16 at its edges. */
function row(count: number, width: number): RowSize {
  const starts = Array.from({ length: count }, (_, i) => i * (width + 8))
  const ends = starts.map((x) => x + width)
  return { starts, ends, seen: 374, max: Math.max(0, (ends[count - 1] ?? 0) + 32 - 390) }
}
const posters = row(20, 109)
const wide = row(10, 242)
const x = (i: number) => placeOf(posters, i)

describe('a row under a finger', () => {
  it('goes one set further for any swipe, however hard', () => {
    for (const speed of [400, 1500, 9000]) {
      expect(landing(posters, 0, 60, speed)).toBe(3)
      expect(landing(posters, 6, x(6) - 60, -speed)).toBe(3)
      expect(landing(wide, 2, placeOf(wide, 2) + 60, speed)).toBe(3)
      expect(landing(wide, 2, placeOf(wide, 2) - 60, -speed)).toBe(1)
    }
    // Also when the finger itself went far.
    expect(landing(posters, 3, x(3) + 340, 2000)).toBe(6)
  })

  it('stops at the nearest tile when it is let go slowly', () => {
    expect(landing(posters, 3, x(3) + 30, 0)).toBe(3)
    expect(landing(posters, 3, x(3) + 60, 100)).toBe(4)
    expect(landing(posters, 3, x(5) + 10, 0)).toBe(5)
    expect(landing(posters, 3, x(2) - 60, 0)).toBe(1)
  })

  it('stays between its ends', () => {
    const end = nearest(posters, posters.max)
    expect(placeOf(posters, end)).toBe(posters.max)
    expect(nextSet(posters, end, true)).toBe(end)
    expect(nextSet(posters, 1, false)).toBe(0)
    expect(landing(posters, 0, -40, 0)).toBe(0)
    expect(landing(posters, end, posters.max + 40, 0)).toBe(end)
    // All on the screen, or empty.
    expect(landing(row(2, 109), 0, 0, 2000)).toBe(0)
    expect(landing(row(0, 109), 0, 0, 2000)).toBe(0)
  })

  it('misses no tile on the way there or back', () => {
    for (const r of [posters, wide]) {
      for (const on of [true, false]) {
        let i = on ? 0 : nearest(r, r.max)
        for (;;) {
          const to = nextSet(r, i, on)
          if (to === i) break
          const [front, back] = on ? [i, to] : [to, i]
          // The first tile of the one is at most just past the last whole tile of the other.
          expect(r.starts[back]! - 8).toBeLessThanOrEqual(placeOf(r, front) + r.seen)
          i = to
        }
        expect(placeOf(r, i)).toBe(on ? r.max : 0)
      }
    }
  })
})

describe('the glide', () => {
  it('ends on its tile and never goes past it', () => {
    for (const [off, speed] of [[-300, 0], [-300, 800], [-300, 9000], [250, -3000], [40, 500]] as const) {
      const way = glideOf(off, speed)
      expect(way[0]).toBe(off)
      expect(way[way.length - 1]).toBe(0)
      for (let i = 1; i < way.length; i++) expect(Math.abs(way[i]!)).toBeLessThan(Math.abs(way[i - 1]!))
      expect(way.every((it) => it === 0 || Math.sign(it) === Math.sign(off))).toBe(true)
      expect(way.length).toBeLessThan(60)
    }
  })

  it('goes on at the speed of the finger, and is sooner there after a hard swipe', () => {
    const way = glideOf(-300, 1500)
    const first = (way[1]! - way[0]!) * 60
    expect(first).toBeGreaterThan(1200)
    expect(first).toBeLessThan(1700)
    expect(glideOf(-300, 4000).length).toBeLessThan(glideOf(-300, 600).length)
  })
})
