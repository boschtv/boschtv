import { describe, expect, it } from 'vitest'
import { Key, type KeyEvent } from '../kit/keys'
import {
  EDGE,
  FOCUS_WIDE_W,
  HOLD_ROW_MS,
  HOLD_SCROLL_MS,
  HOLD_STEP_MS,
  HoldPacer,
  Holding,
  PivotSpec,
  POSTER_W,
  pictureFades,
  railEdge,
  ringTarget,
  RingRowState,
  SCROLL_MS,
  sized,
  wideArtUrls,
  Card,
} from './Components'
import { Cancel } from '../kit/focus/engine'

const key = (k: Key, action: 'down' | 'up', repeatCount: number, eventTime: number): KeyEvent => ({ key: k, action, repeatCount, eventTime, keyCode: 0, native: null })

describe('the Kotlin numbers', () => {
  it('are the ones of Components.kt', () => {
    expect([SCROLL_MS, HOLD_SCROLL_MS, HOLD_STEP_MS, HOLD_ROW_MS]).toEqual([180, 120, 150, 220])
    expect([EDGE, POSTER_W, FOCUS_WIDE_W]).toEqual([48, 118, 315])
  })
})

describe('HoldPacer (MainActivity: held arrows)', () => {
  it('never drops a first press, and lets a held left/right through once every 150 ms', () => {
    const p = new HoldPacer()
    expect(p.onPreviewKey(key(Key.DPAD_RIGHT, 'down', 0, 1000))).toBe(false)
    expect(Holding.active).toBe(false)
    // Repeats every 40 ms, starting 400 ms in: kept are those at least 150 ms after the last kept one.
    const kept: number[] = []
    for (let t = 1400, n = 1; t <= 2400; t += 40, n++) {
      if (!p.onPreviewKey(key(Key.DPAD_RIGHT, 'down', n, t))) kept.push(t)
    }
    expect(Holding.active).toBe(true)
    for (let i = 1; i < kept.length; i++) expect(kept[i] - kept[i - 1]).toBeGreaterThanOrEqual(150)
    expect(kept.length).toBe(7)
    p.onPreviewKey(key(Key.DPAD_RIGHT, 'up', 0, 2450))
    expect(Holding.active).toBe(false)
  })

  it('paces up/down at 220 ms', () => {
    const p = new HoldPacer()
    const kept: number[] = []
    for (let t = 0, n = 1; t <= 1000; t += 50, n++) {
      if (!p.onPreviewKey(key(Key.DPAD_DOWN, 'down', n, 10_000 + t))) kept.push(t)
    }
    for (let i = 1; i < kept.length; i++) expect(kept[i] - kept[i - 1]).toBeGreaterThanOrEqual(220)
    expect(kept).toEqual([0, 250, 500, 750, 1000])
    Holding.active = false
  })

  it('leaves other keys alone', () => {
    const p = new HoldPacer()
    expect(p.onPreviewKey(key(Key.DPAD_CENTER, 'down', 3, 5))).toBe(false)
    Holding.active = false
  })
})

describe('PivotSpec', () => {
  it('scrolls by the distance from the pivot, quicker while held', () => {
    const s = new PivotSpec(96)
    expect(s.calculateScrollDistance(356, 236, 1920)).toBe(260)
    expect(s.calculateScrollDistance(96.5, 236, 1920)).toBe(0)
    expect(s.scrollAnimation).toEqual({ durationMs: 180, easing: 'cubic-bezier(0, 0, 0.2, 1)' })
    Holding.active = true
    expect(s.scrollAnimation.durationMs).toBe(120)
    Holding.active = false
  })
})

describe('RingRow', () => {
  it('in an endless row the ring stays at the edge; the fade shows once a tile has slid out', () => {
    expect(ringTarget(true, 0, 41, 118, 315, 960)).toEqual({ x: 48, slid: 0 })
    expect(ringTarget(true, 7, 41, 118, 315, 960)).toEqual({ x: 48, slid: 1 })
  })

  it('in a short row the ring moves along to the tile; at a row end it moves for what cannot scroll', () => {
    // Five tiles that fit: no scroll, the ring is on the tile itself.
    expect(ringTarget(false, 3, 5, 118, 118, 960)).toEqual({ x: 48 + 3 * 130, slid: 0 })
    // Six tiles with a wide selected one: 1061 dp on a 960 dp screen.
    expect(ringTarget(false, 5, 6, 118, 315, 960)).toEqual({ x: 48 + 650 - 101, slid: 101 })
    // Twelve tiles, in the middle: the ring stays at the edge.
    expect(ringTarget(false, 4, 12, 118, 315, 960)).toEqual({ x: 48, slid: 520 })
  })

  it('hands each tile one requester for life', () => {
    const s = new RingRowState()
    expect(s.requesterFor(3)).toBe(s.requesterFor(3))
    expect(s.requesterFor(3)).not.toBe(s.requesterFor(4))
    expect(s.enterHeld).toBe(false)
  })

  it('railEdge: nothing left of the first tile, nothing right of the last', () => {
    expect(railEdge(0, 5).left).toBe(Cancel)
    expect(railEdge(4, 5).right).toBe(Cancel)
    expect(railEdge(2, 5)).toEqual({})
  })
})

describe('artwork', () => {
  it('asks TMDB for a size that fits', () => {
    expect(sized('https://image.tmdb.org/t/p/original/abc.jpg', 'w342')).toBe('https://image.tmdb.org/t/p/w342/abc.jpg')
    expect(sized('http://provider/x.jpg', 'w342')).toBe('http://provider/x.jpg')
    expect(sized(null, 'w342')).toBe(null)
  })

  it('wide tiles: key art first, else another backdrop with the logo, else nothing', () => {
    const card = (f: { backdrop?: string | null; logo?: string | null; keyArt?: string | null; altBackdrop?: string | null }) =>
      new Card('a', 0, 'A', 2020, 'p', f.backdrop ?? null, 0, 0, 0, 0, 0, 0, null, null, null, null, f.logo ?? null, f.keyArt ?? null, f.altBackdrop ?? null)
    expect(wideArtUrls(card({ keyArt: 'k' }))).toEqual(['k', null])
    expect(wideArtUrls(card({ keyArt: '', altBackdrop: 'alt', backdrop: 'b', logo: 'l' }))).toEqual(['alt', 'l'])
    expect(wideArtUrls(card({ keyArt: null, backdrop: 'b', logo: '' }))).toEqual(['b', null])
    expect(wideArtUrls(card({}))).toBe(null)
  })

  it('pictureFades maps the screen-wide stops onto the picture box, and reaches two pixels past it', () => {
    const s = pictureFades(0.5, 0.5, [[0.5, 'red'], [1, 'blue']], [[0, 'red'], [0.5, 'blue']])
    // The box: the right half and top half of 1920 x 1080, and 2 px more to the left and at the bottom.
    expect([s.position, s.right, s.top, s.width, s.height]).toEqual(['absolute', 0, 0, 962, 542])
    // The stops, counted from the box's left edge: the picture starts 2 px in.
    expect(s.backgroundImage).toBe('linear-gradient(to right, red 2px, blue 962px), linear-gradient(to bottom, red 0px, blue 540px)')
  })

  it('pictureFades lays the stops where Kotlin lays them for the 66 % by 66.5 % picture', () => {
    const s = pictureFades(0.66, 0.665, [[0, 'a'], [0.34, 'b'], [0.62, 'c'], [1, 'd']], [[0, 'e'], [0.665, 'f']])
    // Compose lays the box out 1267 by 718 (1267.2 and 718.2 rounded).
    expect([s.width, s.height]).toEqual([1269, 720])
    // Kotlin: screenW = 1267 / 0.66 = 1919.697, left = 652.697; a stop f is at f * screenW - left in the
    // picture, so 0.34 of the screen is the picture's left edge and 1 its right edge. Here 2 px further.
    expect(s.backgroundImage).toBe('linear-gradient(to right, a -650.697px, b 2px, c 539.515px, d 1269px), linear-gradient(to bottom, e 0px, f 718px)')
  })
})
