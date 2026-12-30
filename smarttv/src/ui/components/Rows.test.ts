// @vitest-environment jsdom
// Kotlin has no test for FetchAhead, warmRow, Warm and WideWarm (2.32.1 to 2.32.3, pictures fetched ahead):
// these check the rules of its code and comments. Which pictures, in which order, how many, where it
// stops, and that a picture is never asked for twice.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Card } from '../../data/Catalog'
import { HomeRow, RowStyle } from '../../data/Recommender'
import { cachedPicture, Warm, WideWarm } from './Cards'
import { AHEAD, BEHIND, fetchAhead, RingRowState, warmRow } from './Rows'
import { GuideImages } from '../GuideImage'
import { FocusNode, focusEngine } from '../../kit/focus/engine'

/** Every picture asked of the network, in order; [finish] answers one (loaded or failed). */
let asked: string[] = []
let pending = new Map<string, FakeImage[]>()
class FakeImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  decoding = ''
  private s = ''
  set src(v: string) {
    this.s = v
    asked.push(v)
    pending.set(v, [...(pending.get(v) ?? []), this])
  }
  get src(): string {
    return this.s
  }
}
function finish(url: string, ok = true): void {
  const list = pending.get(url) ?? []
  pending.delete(url)
  list.forEach((i) => (ok ? i.onload?.() : i.onerror?.()))
}
function finishAll(): void {
  Array.from(pending.keys()).forEach((u) => finish(u))
}
/** Everything that waits its turn (kit/pictureQueue) asked and answered. */
async function drain(): Promise<void> {
  await Promise.resolve()
  while (pending.size > 0) {
    finishAll()
    await Promise.resolve()
  }
}

const real = window.Image
let n = 0
beforeEach(() => {
  asked = []
  pending = new Map()
  ;(window as unknown as { Image: unknown }).Image = FakeImage
  n++
})
afterEach(async () => {
  await drain()
  ;(window as unknown as { Image: unknown }).Image = real
})

/** A card whose pictures are unique to this test (the memory of fetched pictures lasts the whole file). */
const card = (i: number, o: Partial<{ backdrop: string | null; wide: string | null; logo: string | null; keyArt: string | null }> = {}) =>
  new Card(`m:t${i}`, 0, `T${i}`, 2020, `https://image.tmdb.org/t/p/w500/p${n}-${i}.jpg`, o.backdrop === undefined ? `https://image.tmdb.org/t/p/w1280/b${n}-${i}.jpg` : o.backdrop,
    7, 0, 0, 0, 0, 0, null, null, null, o.wide ?? null, o.logo ?? null, o.keyArt ?? null, null)
const posterOf = (i: number) => `https://image.tmdb.org/t/p/w342/p${n}-${i}.jpg`
const row = (count: number, style: RowStyle = RowStyle.POSTER) => new HomeRow('r', 'R', Array.from({ length: count }, (_, i) => card(i)), style)
const at = (pos: number, focused = true) => {
  const s = new RingRowState()
  s.pos = pos
  s.focused = focused
  return s
}

describe('fetchAhead (FetchAhead)', () => {
  it('asks for the posters 5 behind and 12 ahead of the ring, round the seam in a row that loops', async () => {
    const r = row(30)
    fetchAhead(at(2), r, false, false, true, null)
    await drain()
    const want = [...[-5, -4, -3, -2, -1].map((s) => (2 + s + 30) % 30), ...Array.from({ length: AHEAD }, (_, k) => 3 + k)].map(posterOf)
    expect(BEHIND).toBe(5)
    expect(AHEAD).toBe(12)
    expect(asked).toEqual(want)
  })

  it('asks for nothing past the ends of a row that does not loop, and nothing for the tile under the ring', async () => {
    fetchAhead(at(1), row(6), false, false, false, null)
    await drain()
    expect(asked).toEqual([0, 2, 3, 4, 5].map(posterOf))
  })

  it('asks for no posters while the remote is in another row', async () => {
    fetchAhead(at(3, false), row(30), false, false, true, null)
    await drain()
    expect(asked).toEqual([])
  })

  it('asks for a picture once: not while it is on its way, not when it came in', async () => {
    const r = row(30)
    fetchAhead(at(2), r, false, false, true, null)
    fetchAhead(at(2), r, false, false, true, null)
    await drain()
    const first = asked.length
    expect(first).toBe(BEHIND + AHEAD)
    fetchAhead(at(3), r, false, false, true, null)
    await Promise.resolve()
    // One step on: the tile the ring left (it was under the ring, so not asked) and the new one 12 ahead.
    expect(asked.slice(first)).toEqual([posterOf(2), posterOf(15)])
    finishAll()
    expect(cachedPicture(posterOf(15))).toBe(true)
    fetchAhead(at(2), r, false, false, true, null)
    await drain()
    expect(asked.length).toBe(first + 2)
  })

  it('a wide row asks for the wide pictures, at w500', async () => {
    const r = new HomeRow('continue', 'C', [card(0, { wide: 'https://image.tmdb.org/t/p/w300/wide.jpg' }), card(1), card(2, { backdrop: null })], RowStyle.WIDE)
    fetchAhead(at(0), r, true, false, false, null)
    await drain()
    expect(asked).toEqual([`https://image.tmdb.org/t/p/w500/b${n}-1.jpg`, `https://image.tmdb.org/t/p/w500/p${n}-2.jpg`])
  })

  it('the wide look holds the wide pictures 5 behind to 8 ahead while the remote is in the row, 0 to 1 otherwise', async () => {
    const r = row(30)
    const ring = at(10)
    fetchAhead(ring, r, false, true, true, null)
    const wide = (i: number) => `https://image.tmdb.org/t/p/w780/b${n}-${i}.jpg`
    await drain()
    const wideAsked = asked.filter((u) => u.indexOf('/w780/') >= 0)
    // The tile the ring is on and the next one first, then the posters, then the other wide ones.
    expect(asked.slice(0, 2)).toEqual([wide(10), wide(11)])
    expect(wideAsked).toEqual([10, 11, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 17, 18].map(wide))
    expect(asked.indexOf(wide(5))).toBe(2 + BEHIND + AHEAD)
    expect(WideWarm.wanted.get(ring)!.size).toBe(14)
    expect(WideWarm.held.get(ring)!.size).toBe(14)
    // Out of the row: only the tile it stands on and the next stay held.
    ring.focused = false
    fetchAhead(ring, r, false, true, true, null)
    expect(Array.from(WideWarm.held.get(ring)!.keys())).toEqual([wide(10), wide(11)])
    WideWarm.release(ring)
    expect(WideWarm.held.has(ring)).toBe(false)
  })
})

describe('fetchAhead and TMDB key art', () => {
  it('asks TMDB soon for the key art of the tiles around the ring, and holds the key art it already found', () => {
    const r = row(30)
    const keyArt = `https://image.tmdb.org/t/p/original/k${n}.jpg`
    const filled = new Map([[r.cards[11].key, r.cards[11].copy({ keyArt, poster: null })]])
    const needed: Array<[string, boolean]> = []
    const prefetch = { filled: { value: filled }, needArt: (k: string, soon = false) => needed.push([k, soon]) }
    const ring = at(10)
    fetchAhead(ring, r, false, true, true, null, prefetch)
    // Every tile from 5 behind to 8 ahead without known key art, the one filled in not.
    expect(needed.map((x) => x[0])).toEqual([5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18].map((i) => `m:t${i}`))
    expect(needed.every((x) => x[1])).toBe(true)
    expect(WideWarm.wanted.get(ring)!.has(`https://image.tmdb.org/t/p/w780/k${n}.jpg`)).toBe(true)
    WideWarm.release(ring)
  })
})

describe('warmRow', () => {
  it('a poster row about to come on screen: one before where it stands, it and seven after, and the wide picture of that tile', async () => {
    warmRow(row(30), true, 4)
    await drain()
    expect(asked).toEqual([...[3, 4, 5, 6, 7, 8, 9, 10, 11].map(posterOf), `https://image.tmdb.org/t/p/w780/b${n}-4.jpg`])
  })

  it('a row not been to starts at its first tile, the one before is its last; a short row asks each once', async () => {
    warmRow(row(5), false)
    await drain()
    expect(asked).toEqual([4, 0, 1, 2, 3].map(posterOf))
  })

  it('a wide row: one before and five from where it stands, at w500, no wide look', async () => {
    warmRow(row(20, RowStyle.WIDE), true, 0)
    await drain()
    expect(asked).toEqual([19, 0, 1, 2, 3, 4].map((i) => `https://image.tmdb.org/t/p/w500/b${n}-${i}.jpg`))
  })

  it('a row of services has no pictures to fetch', () => {
    warmRow(new HomeRow('services', 'S', [], RowStyle.SERVICES), true)
    expect(asked).toEqual([])
  })
})

describe('Warm and GuideImages.warm', () => {
  it('Warm.picture skips nothing and blanks, and tells a failure', async () => {
    let failed = 0
    Warm.picture(null)
    Warm.picture('  ')
    Warm.picture(`https://x/${n}.jpg`, () => failed++)
    Warm.picture(`https://x/${n}.jpg`, () => failed++)
    await Promise.resolve()
    expect(asked).toEqual([`https://x/${n}.jpg`])
    finish(`https://x/${n}.jpg`, false)
    expect(failed).toBe(1)
    // A failed one is not in memory: asked again next time.
    Warm.picture(`https://x/${n}.jpg`)
    await Promise.resolve()
    expect(asked.length).toBe(2)
  })

  it('a guide tile asks for the wide versions first, and the picture itself only when those are not there; never those again', async () => {
    const poster = `https://staticqbr-prod-nl.gnp.cloud.ziggogo.tv/image-service/ImagesEPG/EventImages/p${n}_b_v12_aa.jpg`
    const [first, second] = GuideImages.wide(poster, 640) as [string, string]
    GuideImages.warm(poster, true, 640)
    await Promise.resolve()
    expect(asked).toEqual([first])
    finish(first, false)
    await Promise.resolve()
    expect(asked).toEqual([first, second])
    finish(second, false)
    await Promise.resolve()
    expect(asked).toEqual([first, second, GuideImages.sized(poster, 640)])
    expect(GuideImages.choices(poster, true, 640)).toEqual([GuideImages.sized(poster, 640)])
    GuideImages.warm(poster, true, 640)
    await drain()
    expect(asked.length).toBe(3)
  })
})

describe('RingRowState.entryShown', () => {
  /** A tile at [left]..[left + 118] that is built (attached). */
  const tile = (s: RingRowState, pos: number, left: number, attached = true) => {
    const node = new FocusNode(focusEngine, false)
    node.attached = attached
    node.measure = () => ({ left, top: 0, right: left + 118, bottom: 177 })
    s.requesterFor(pos).nodes.push(node)
  }
  const box = { left: 0, right: 1920 }

  it('lands on the tile it was on when that tile is on screen, even partly', () => {
    const s = new RingRowState()
    s.pos = 3
    tile(s, 3, -60)
    expect(s.entryShown(box)).toBe(true)
  })

  it('a row that comes back slid along has no tile 0 on screen: the remote goes to the nearest tile', () => {
    // Compose builds only the tiles on screen when a row comes back, so a tile that lies off screen is not there to land on.
    const s = new RingRowState()
    tile(s, 0, -260)
    expect(s.entryShown(box)).toBe(false)
  })

  it('a tile that is not built is no place to land', () => {
    const s = new RingRowState()
    tile(s, 0, 96, false)
    expect(s.entryShown(box)).toBe(false)
    expect(new RingRowState().entryShown(box)).toBe(false)
  })
})
