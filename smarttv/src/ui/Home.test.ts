import { describe, expect, it } from 'vitest'
import { Service } from '../core/Taxonomy'
import { Card, TitleQuery } from '../data/Catalog'
import { HomeRow, RowStyle } from '../data/Recommender'
import { BrowseArgs, holds, INTRO_SKIP_MS, letterbox, Nav, serviceLogoOf } from './Home'

const card = (key: string) => new Card(key, 0, 'T ' + key, 2020, null, null, 7, 0, 0, 0, 0, 0, null)

describe('BrowseArgs and Nav', () => {
  it('have the Kotlin defaults', () => {
    const a = new BrowseArgs('Genres', new TitleQuery())
    expect(a.filters).toBe(false)
    expect(a.person).toBeNull()
    const nav = new Nav(() => {}, () => {}, () => {}, () => {}, () => {})
    expect(() => nav.openProgramme({} as never, {} as never)).not.toThrow()
  })
})

describe('holds', () => {
  const rows = [
    new HomeRow('continue', 'Continue', [card('a'), card('b')], RowStyle.WIDE),
    new HomeRow('services', 'Services', [], RowStyle.SERVICES, [Service.NETFLIX]),
  ]
  it('finds a tile by row and key', () => {
    expect(holds(rows, 'continue/b')).toBe(true)
    expect(holds(rows, 'services/NETFLIX')).toBe(true)
  })
  it('a tile that left, another row or nothing is not held', () => {
    expect(holds(rows, 'continue/z')).toBe(false)
    expect(holds(rows, 'popular/a')).toBe(false)
    expect(holds(rows, 'services/PRIME')).toBe(false)
    expect(holds(rows, null)).toBe(false)
  })
})

/** A 96 x 54 frame: rows [0, top) and [h - bottom, h) black, the rest [level] grey. */
function frame(top: number, bottom: number, level = 120, w = 96, h = 54): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    const v = y < top || y >= h - bottom ? 0 : level
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      px[i] = v
      px[i + 1] = v
      px[i + 2] = v
      px[i + 3] = 255
    }
  }
  return px
}

describe('letterbox', () => {
  it('measures equal bars at top and bottom', () => {
    expect(letterbox(frame(6, 6), 96, 54)).toBeCloseTo(6 / 54)
    expect(letterbox(frame(6, 8), 96, 54)).toBeCloseTo(6 / 54)
  })
  it('no bars, uneven bars, or a dark scene: none', () => {
    expect(letterbox(frame(0, 0), 96, 54)).toBeNull()
    expect(letterbox(frame(2, 2), 96, 54)).toBeNull()
    expect(letterbox(frame(4, 10), 96, 54)).toBeNull()
    expect(letterbox(frame(6, 6, 10), 96, 54)).toBeNull()
  })
  it('never more than a fifth', () => {
    expect(letterbox(frame(17, 17), 96, 54)).toBeCloseTo(0.2)
  })
})

describe('the rest', () => {
  it('a preview starts four minutes in', () => expect(INTRO_SKIP_MS).toBe(240_000))
  it('serviceLogoOf takes TMDB logos at the asked width', () => {
    const c = { trends: { logos: { value: new Map([[Service.NETFLIX, '/n.png']]) } } }
    expect(serviceLogoOf(c, Service.NETFLIX, 'w92')).toBe('https://image.tmdb.org/t/p/w92/n.png')
    expect(serviceLogoOf(c, Service.PRIME)).toBeNull()
    expect(serviceLogoOf(c, null)).toBeNull()
  })
})
