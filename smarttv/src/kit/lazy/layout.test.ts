import { describe, expect, it } from 'vitest'
import {
  bringIntoView,
  firstVisibleIndex,
  maxScroll,
  measuredLayout,
  mustRange,
  rangeOver,
  TvBringIntoViewSpec,
  uniformLayout,
  wantRange,
  windowAction,
  type WindowInput,
} from './layout'
import { adaptiveCells } from './LazyVerticalGrid'

// Stage pixels: 1 dp = 2 px. A poster row: 118 dp tiles, 12 dp apart, 48 dp padding each side.
const TILE = 236
const GAP = 24
const EDGE = 96
const SCREEN = 1920

/** Components.kt's PivotSpec at EDGE, without the Holding dependency. */
const pivotAt = (px: number) => ({
  calculateScrollDistance: (offset: number) => (Math.abs(offset - px) < 1 ? 0 : offset - px),
  scrollAnimation: { durationMs: 180, easing: 'x' },
})

describe('uniformLayout', () => {
  it('places tiles 130 dp apart after the start padding', () => {
    const l = uniformLayout(40, TILE, GAP, EDGE, EDGE)
    expect(l.offsetOf(0)).toBe(96)
    expect(l.offsetOf(3)).toBe(96 + 3 * 260)
    expect(l.contentSize).toBe(96 * 2 + 40 * 236 + 39 * 24)
  })

  it('a wide selected tile pushes the ones after it, not the ones before', () => {
    const l = uniformLayout(40, TILE, GAP, EDGE, EDGE, 5, 630)
    expect(l.offsetOf(5)).toBe(96 + 5 * 260)
    expect(l.sizeOf(5)).toBe(630)
    expect(l.offsetOf(6)).toBe(96 + 6 * 260 + (630 - 236))
    expect(l.indexAt(l.offsetOf(6) + 1)).toBe(6)
    expect(l.indexAt(l.offsetOf(5) + 500)).toBe(5)
  })

  it('works for an endless row of 2000 rounds without building anything', () => {
    const l = uniformLayout(41 * 2000, TILE, GAP, EDGE, EDGE)
    expect(l.offsetOf(41 * 1000)).toBe(96 + 41 * 1000 * 260)
    expect(l.indexAt(96 + 41 * 1000 * 260 + 10)).toBe(41 * 1000)
  })
})

describe('bringIntoView with the pivot of a row (EDGE)', () => {
  const spec = pivotAt(EDGE)

  it('slides the focused tile to the left edge, one tile per step', () => {
    const l = uniformLayout(40 * 2000, TILE, GAP, EDGE, EDGE)
    let scroll = 0
    scroll = bringIntoView(spec, scroll, l.offsetOf(1), TILE, SCREEN, l)
    expect(scroll).toBe(260)
    scroll = bringIntoView(spec, scroll, l.offsetOf(2), TILE, SCREEN, l)
    expect(scroll).toBe(520)
    // Back to the first: nothing left of it.
    expect(bringIntoView(spec, scroll, l.offsetOf(0), TILE, SCREEN, l)).toBe(0)
  })

  it('stops at the end of a row that does not loop', () => {
    const l = uniformLayout(12, TILE, GAP, EDGE, EDGE, 11, 630)
    const s = bringIntoView(spec, 0, l.offsetOf(11), 630, SCREEN, l)
    expect(s).toBe(maxScroll(l, SCREEN))
    expect(l.offsetOf(11) - s + 630 + EDGE).toBe(SCREEN)
  })

  it('a row that fits does not scroll', () => {
    const l = uniformLayout(5, TILE, GAP, EDGE, EDGE)
    expect(bringIntoView(spec, 0, l.offsetOf(4), TILE, SCREEN, l)).toBe(0)
  })

  it('less than a pixel away is no scroll at all (abs(d) < 1)', () => {
    const l = uniformLayout(40, TILE, GAP, EDGE, EDGE)
    expect(bringIntoView(spec, 260.5, l.offsetOf(1), TILE, SCREEN, l)).toBe(260.5)
  })

  it('the rows of Home keep the focused row at title + 8 dp from the top', () => {
    // Rows of 221 dp; the focused tile is 34 dp into its row; the pivot is 34 dp.
    const rows = measuredLayout([442, 442, 600, 442, 442, 442], 0, 0, 600)
    const pivot = pivotAt(68)
    let scroll = 0
    for (let r = 1; r < 5; r++) {
      scroll = bringIntoView(pivot, scroll, rows.offsetOf(r) + 68, 354, 1048, rows)
      expect(scroll).toBe(rows.offsetOf(r))
      expect(firstVisibleIndex(rows, scroll)).toBe(r)
    }
  })
})

describe('Compose TV default (a grid without WithPivot)', () => {
  it('puts the focused line at 30 % of the grid', () => {
    expect(TvBringIntoViewSpec.calculateScrollDistance(900, 354, 1000)).toBe(900 - 300)
  })

  it('an item that would not fit below the 30 % line is aligned to the bottom instead', () => {
    expect(TvBringIntoViewSpec.calculateScrollDistance(500, 800, 1000)).toBe(500 - 200)
  })
})

describe('which items are built', () => {
  const row = (focused: number, scroll: number, direction = 0): WindowInput => ({
    layout: uniformLayout(40 * 2000, TILE, GAP, EDGE, EDGE),
    scroll,
    viewport: SCREEN,
    ahead: 800,
    behind: 540,
    focused,
    direction,
    chunk: 4,
  })

  it('the screen, 400 dp ahead and 270 dp behind', () => {
    const w = wantRange(row(10, 2600))
    // 270 dp behind 2600 px is 2060 px: tile 7 reaches past it.
    expect(w.from).toBe(7)
    // The screen ends at 4520 px, plus 800 is 5320: tile 20 starts at 5296 and is in, 21 is out.
    expect(w.to).toBe(21)
  })

  it('always the focused tile and its neighbours', () => {
    const m = mustRange(row(10, 2600))
    expect(m.from).toBeLessThanOrEqual(9)
    expect(m.to).toBeGreaterThanOrEqual(12)
  })

  it('a step inside what is built changes nothing; the next needed tile missing rebuilds at once', () => {
    const built = wantRange(row(10, 2600, 1))
    expect(windowAction(built, row(11, 2860, 1), 8)).not.toBe('now')
    expect(windowAction({ from: 9, to: 12 }, row(11, 2860, 1), 8)).toBe('now')
  })

  it('builds a few extra in the direction of travel', () => {
    const still = wantRange(row(10, 2600, 0))
    const moving = wantRange(row(10, 2600, 1))
    expect(moving.to).toBe(still.to + 4)
    expect(moving.from).toBe(still.from)
  })

  it('rangeOver counts a tile as on screen when any part of it is', () => {
    const l = uniformLayout(10, TILE, GAP, EDGE, EDGE)
    expect(rangeOver(l, 0, 100)).toEqual({ from: 0, to: 1 })
    expect(rangeOver(l, 0, 97)).toEqual({ from: 0, to: 1 })
    expect(rangeOver(l, 333, 600)).toEqual({ from: 1, to: 2 })
    expect(rangeOver(l, 333, 617)).toEqual({ from: 1, to: 3 })
  })
})

describe('GridCells.Adaptive', () => {
  it('as many 118 dp columns as fit, each stretched to share the width', () => {
    // 960 dp screen less 48 dp each side, 12 dp apart: 6 columns.
    const cells = adaptiveCells((960 - 96) * 2, 236, 24)
    expect(cells.length).toBe(6)
    expect(cells.reduce((a, b) => a + b, 0) + 5 * 24).toBe((960 - 96) * 2)
    expect(cells[0]).toBeGreaterThanOrEqual(236)
  })
})
