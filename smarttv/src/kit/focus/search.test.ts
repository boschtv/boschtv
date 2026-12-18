import { describe, it, expect } from 'vitest'
import { findBestCandidate, isBetterCandidate, type Direction, type Rect } from './search'

const r = (left: number, top: number, w: number, h: number): Rect => ({ left, top, right: left + w, bottom: top + h })
const DIRS: Direction[] = ['left', 'right', 'up', 'down']

/** Picks from named rectangles. */
function pick(items: Record<string, Rect>, from: string, d: Direction): string | null {
  const focused = items[from]!
  const others = Object.keys(items).filter((k) => k !== from)
  return findBestCandidate(others, (k) => items[k]!, focused, d)
}

// ---- Android's FocusFinder, written out again here as a reference (not shared with the code under test) ----
// Source: frameworks/base/core/java/android/view/FocusFinder.java (isBetterCandidate and what it calls).
// Android's rectangles are integers, and its centres use integer division, so the random comparison below
// uses even sizes and whole numbers.
const javaMajor = (d: Direction, s: Rect, t: Rect) =>
  Math.max(0, d === 'left' ? s.left - t.right : d === 'right' ? t.left - s.right : d === 'up' ? s.top - t.bottom : t.top - s.bottom)
const javaFar = (d: Direction, s: Rect, t: Rect) =>
  Math.max(1, d === 'left' ? s.left - t.left : d === 'right' ? t.right - s.right : d === 'up' ? s.top - t.top : t.bottom - s.bottom)
const javaMinor = (d: Direction, s: Rect, t: Rect) =>
  d === 'left' || d === 'right'
    ? Math.abs(s.top + (s.bottom - s.top) / 2 - (t.top + (t.bottom - t.top) / 2))
    : Math.abs(s.left + (s.right - s.left) / 2 - (t.left + (t.right - t.left) / 2))
const javaWeighted = (major: number, minor: number) => 13 * major * major + minor * minor
const javaIsCandidate = (s: Rect, t: Rect, d: Direction) =>
  d === 'left'
    ? (s.right > t.right || s.left >= t.right) && s.left > t.left
    : d === 'right'
      ? (s.left < t.left || s.right <= t.left) && s.right < t.right
      : d === 'up'
        ? (s.bottom > t.bottom || s.top >= t.bottom) && s.top > t.top
        : (s.top < t.top || s.bottom <= t.top) && s.bottom < t.bottom
const javaBeamsOverlap = (d: Direction, a: Rect, b: Rect) =>
  d === 'left' || d === 'right' ? b.bottom > a.top && b.top < a.bottom : b.right > a.left && b.left < a.right
const javaToDirectionOf = (d: Direction, s: Rect, t: Rect) =>
  d === 'left' ? s.left >= t.right : d === 'right' ? s.right <= t.left : d === 'up' ? s.top >= t.bottom : s.bottom <= t.top
function javaBeamBeats(d: Direction, s: Rect, r1: Rect, r2: Rect): boolean {
  if (javaBeamsOverlap(d, s, r2) || !javaBeamsOverlap(d, s, r1)) return false
  if (!javaToDirectionOf(d, s, r2)) return true
  if (d === 'left' || d === 'right') return true
  return javaMajor(d, s, r1) < javaFar(d, s, r2)
}
function javaIsBetter(d: Direction, s: Rect, r1: Rect, r2: Rect): boolean {
  if (!javaIsCandidate(s, r1, d)) return false
  if (!javaIsCandidate(s, r2, d)) return true
  if (javaBeamBeats(d, s, r1, r2)) return true
  if (javaBeamBeats(d, s, r2, r1)) return false
  return javaWeighted(javaMajor(d, s, r1), javaMinor(d, s, r1)) < javaWeighted(javaMajor(d, s, r2), javaMinor(d, s, r2))
}

describe('isBetterCandidate against Android FocusFinder', () => {
  it('gives the same answer on 20000 random rectangles in every direction', () => {
    let seed = 12345
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed % n
    }
    const rect = () => r(rnd(40) * 2, rnd(40) * 2, (1 + rnd(10)) * 2, (1 + rnd(10)) * 2)
    for (let i = 0; i < 20000; i++) {
      const s = rect()
      const a = rect()
      const b = rect()
      const d = DIRS[i % 4]!
      expect(isBetterCandidate(a, b, s, d), JSON.stringify({ s, a, b, d })).toBe(javaIsBetter(d, s, a, b))
    }
  })
})

describe('what counts as a candidate', () => {
  it('only rectangles in the pressed direction', () => {
    const items = { me: r(100, 100, 50, 50), left: r(0, 100, 50, 50), right: r(200, 100, 50, 50), up: r(100, 0, 50, 50), down: r(100, 200, 50, 50) }
    expect(pick(items, 'me', 'left')).toBe('left')
    expect(pick(items, 'me', 'right')).toBe('right')
    expect(pick(items, 'me', 'up')).toBe('up')
    expect(pick(items, 'me', 'down')).toBe('down')
  })

  it('nothing in that direction gives null', () => {
    expect(pick({ me: r(0, 0, 10, 10), other: r(50, 0, 10, 10) }, 'me', 'left')).toBeNull()
    expect(pick({ me: r(0, 0, 10, 10) }, 'me', 'down')).toBeNull()
  })

  it('a rectangle that overlaps and sticks out sideways is a candidate (edges, not centres)', () => {
    // Overlapping horizontally, but its right edge reaches further: still to the right.
    expect(pick({ me: r(0, 0, 100, 50), other: r(50, 0, 100, 50) }, 'me', 'right')).toBe('other')
  })

  it('a rectangle fully inside the source is not a candidate', () => {
    expect(pick({ me: r(0, 0, 100, 100), inner: r(20, 20, 10, 10) }, 'me', 'right')).toBeNull()
  })

  it('items without a position (null) are skipped', () => {
    const focused = r(0, 0, 10, 10)
    const out = findBestCandidate(['a', 'b'], (k) => (k === 'a' ? null : r(20, 0, 10, 10)), focused, 'right')
    expect(out).toBe('b')
  })
})

describe('the beam rule', () => {
  it('a rectangle in the beam beats a nearer one outside it (sideways)', () => {
    // Pressing right: "far" is level with the source, "near" is much higher but closer.
    const items = { me: r(0, 100, 50, 50), near: r(60, 0, 50, 50), far: r(400, 100, 50, 50) }
    expect(pick(items, 'me', 'right')).toBe('far')
  })

  it('without a rectangle in the beam the nearest wins', () => {
    const items = { me: r(0, 100, 50, 50), a: r(60, 0, 50, 50), b: r(300, 0, 50, 50) }
    expect(pick(items, 'me', 'right')).toBe('a')
  })

  it('vertical: a rectangle in the beam beats one outside it', () => {
    // "outside" starts nearer but is tall: its far edge (410 away) is further than inBeam's near edge (250).
    const items = { me: r(100, 0, 50, 50), inBeam: r(100, 300, 50, 50), outside: r(300, 60, 50, 400) }
    expect(pick(items, 'me', 'down')).toBe('inBeam')
  })

  it('vertical: the beam stops winning when the other is completely closer', () => {
    // "outside" lies entirely above the far edge of "inBeam"'s near edge: pressing down goes to "outside".
    const items = { me: r(100, 0, 50, 50), inBeam: r(100, 400, 50, 50), outside: r(300, 60, 50, 50) }
    // major distance of inBeam = 350; far edge of outside = 110 - 50 = 60; 350 < 60 is false, so no beam win.
    expect(pick(items, 'me', 'down')).toBe('outside')
  })

  it('a rectangle that only touches the beam edge is outside the beam', () => {
    const items = { me: r(100, 0, 50, 50), touching: r(150, 100, 50, 50), below: r(100, 500, 50, 50) }
    expect(pick(items, 'me', 'down')).toBe('touching')
  })
})

describe('weighted distance 13 * major^2 + minor^2', () => {
  it('prefers a little more sideways distance over a lot more distance ahead', () => {
    // Pressing right, both out of the beam. A: major 100, minor 100 -> 13*10000 + 10000 = 140000.
    // B: major 50, minor 330 -> 13*2500 + 108900 = 141400. A wins.
    const me = r(0, 500, 50, 50)
    const items = { me, a: r(150, 400, 50, 50), b: r(100, 120, 50, 50) }
    expect(isBetterCandidate(items.a, items.b, me, 'right')).toBe(true)
    expect(pick(items, 'me', 'right')).toBe('a')
  })

  it('the factor is 13, not 12 or 14', () => {
    // Choose two rectangles whose scores are 13*M1^2+m1^2 = 13*M2^2+m2^2 + 1 for the 13 rule.
    const me = r(0, 1000, 10, 10)
    // C1: major 100 (left edge 110), minor 0 shift: centre y = 1005 - 100 => top 905 => minor 100? use heights 10
    const c1 = r(110, 800, 10, 10) // centre diff = 1005 - 805 = 200, major 100 -> 130000 + 40000 = 170000
    const c2 = r(110 + 24, 905 - 140 + 0, 10, 10) // major 124, minor 1005 - 770 = 235 ... only the order matters
    const expected1 = 13 * 100 * 100 + 200 * 200
    const expected2 = 13 * 124 * 124 + (1005 - (c2.top + 5)) ** 2
    expect(isBetterCandidate(c1, c2, me, 'right')).toBe(expected1 < expected2)
  })

  it('a tie goes to the one found first (the proposal must be strictly better)', () => {
    const me = r(0, 100, 50, 50)
    const up = r(100, 40, 50, 50) // minor distance 60 up
    const dn = r(100, 160, 50, 50) // minor distance 60 down
    expect(isBetterCandidate(up, dn, me, 'right')).toBe(false)
    expect(isBetterCandidate(dn, up, me, 'right')).toBe(false)
    const first = findBestCandidate(['up', 'dn'], (k) => (k === 'up' ? up : dn), me, 'right')
    const second = findBestCandidate(['dn', 'up'], (k) => (k === 'up' ? up : dn), me, 'right')
    expect(first).toBe('up')
    expect(second).toBe('dn')
  })

  it('distances are cut to whole numbers before squaring, like Kotlin toLong()', () => {
    const me = r(0, 0, 10, 10)
    // major 10.9 -> 10 for both: the one with less minor distance wins, nothing else.
    const a = r(20.9, 0, 10, 10)
    const b = r(20.1, 0.5, 10, 10)
    // both have major 10 after cutting, minor 0 vs 0 (0.5 -> 0): a tie, so the first proposal does not beat the second
    expect(isBetterCandidate(a, b, me, 'right')).toBe(false)
    expect(isBetterCandidate(b, a, me, 'right')).toBe(false)
  })
})

describe('real layouts', () => {
  // A grid of 4 columns x 3 rows of 100x150 tiles with 20 gaps.
  const grid: Record<string, Rect> = {}
  for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) grid[`${row}${col}`] = r(col * 120, row * 170, 100, 150)

  it('moves one tile at a time through a grid', () => {
    expect(pick(grid, '11', 'right')).toBe('12')
    expect(pick(grid, '11', 'left')).toBe('10')
    expect(pick(grid, '11', 'up')).toBe('01')
    expect(pick(grid, '11', 'down')).toBe('21')
  })

  it('stops at the edges of the grid', () => {
    expect(pick(grid, '00', 'left')).toBeNull()
    expect(pick(grid, '00', 'up')).toBeNull()
    expect(pick(grid, '23', 'right')).toBeNull()
    expect(pick(grid, '23', 'down')).toBeNull()
  })

  it('staggered rows: down goes to the tile with the most overlap in the beam, nearest first', () => {
    const items = {
      me: r(100, 0, 100, 100),
      leftBelow: r(0, 120, 100, 100), // touches the beam edge at x=100: outside
      midBelow: r(60, 120, 100, 100), // overlaps the beam by 60
      rightBelow: r(160, 120, 100, 100), // overlaps by 40... (centre further from 150)
    }
    // midBelow centre x 110, rightBelow centre x 210, me centre 150: minor 40 vs 60.
    expect(pick(items, 'me', 'down')).toBe('midBelow')
  })

  it('a wide tile above narrow ones: down from any narrow tile under it goes up to it, and down from it goes to the narrow tile nearest its centre', () => {
    const wide = r(0, 0, 400, 100)
    const n0 = r(0, 120, 100, 100)
    const n1 = r(100, 120, 100, 100)
    const n2 = r(200, 120, 100, 100)
    const n3 = r(300, 120, 100, 100)
    const items = { wide, n0, n1, n2, n3 }
    // The wide tile's centre x is 200: n1 (centre 150) and n2 (centre 250) tie, the first in the list wins.
    expect(pick(items, 'wide', 'down')).toBe('n1')
    expect(pick(items, 'n0', 'up')).toBe('wide')
    expect(pick(items, 'n3', 'up')).toBe('wide')
    expect(pick(items, 'n2', 'left')).toBe('n1')
  })

  it('pressing left from a tall tile with two short ones beside it picks the one nearest its centre', () => {
    const items = { tall: r(200, 0, 100, 400), top: r(0, 0, 100, 100), mid: r(0, 150, 100, 100), low: r(0, 300, 100, 100) }
    // The tall tile's centre y is 200; mid's centre is 200.
    expect(pick(items, 'tall', 'left')).toBe('mid')
  })

  it('a row of tiles of different heights: right goes along the row', () => {
    const items = { a: r(0, 0, 100, 300), b: r(120, 50, 100, 200), c: r(240, 100, 100, 100) }
    expect(pick(items, 'a', 'right')).toBe('b')
    expect(pick(items, 'b', 'right')).toBe('c')
    expect(pick(items, 'c', 'left')).toBe('b')
  })

  it('leaving a row downwards lands on the nearest rectangle in the beam, not the first drawn', () => {
    const items = { me: r(0, 0, 100, 50), far: r(0, 400, 100, 50), near: r(0, 100, 100, 50) }
    expect(pick(items, 'me', 'down')).toBe('near')
  })

  it('does not choose the focused rectangle itself', () => {
    const me = r(0, 0, 10, 10)
    expect(findBestCandidate([me], (x) => x, me, 'right')).toBeNull()
  })
})
