import { describe, expect, it } from 'vitest'
import type { ProgrammeEntity } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import { HALF_HOUR } from '../player/TimelineClock'
import { blockBox, guideWindow, MIN_BLOCK, nowAndNext, PX_PER_MS, rulerMarks, Schedules, visibleRows, xOf } from './Guide'

const MIN = 60_000
const prog = (start: number, stop: number, title = 'x') => ({ channelId: 1, start, stop, title, description: null }) as ProgrammeEntity
const ch = (family: string) => ({ family, name: family }) as LiveChannel

describe('guideWindow', () => {
  it('starts on a half hour two hours back and ends a day ahead', () => {
    const now = Date.UTC(2026, 0, 5, 20, 47)
    const w = guideWindow(now)
    expect(w.start % HALF_HOUR).toBe(0)
    expect(w.start).toBeLessThanOrEqual(now - 2 * 3_600_000)
    expect(now - 2 * 3_600_000 - w.start).toBeLessThan(HALF_HOUR)
    expect(w.end).toBe(now + 24 * 3_600_000)
  })
})

describe('blockBox', () => {
  const ws = 1_000_000 * MIN
  const we = ws + 26 * 60 * MIN
  it('places a block by its time, four pixels a minute', () => {
    const b = blockBox(ws + 30 * MIN, ws + 90 * MIN, ws, we)
    expect(b.left).toBeCloseTo(120)
    expect(b.width).toBeCloseTo(240)
  })
  it('cuts what started before the window at its edge', () => {
    const b = blockBox(ws - 30 * MIN, ws + 30 * MIN, ws, we)
    expect(b.left).toBe(0)
    expect(b.width).toBeCloseTo(120)
  })
  it('cuts what ends after the window', () => {
    const b = blockBox(we - 30 * MIN, we + 50 * MIN, ws, we)
    expect(b.width).toBeCloseTo(120)
  })
  it('keeps a short programme tappable', () => {
    expect(blockBox(ws, ws + 2 * MIN, ws, we).width).toBe(MIN_BLOCK)
  })
  it('agrees with xOf', () => {
    expect(xOf(ws + 10 * MIN, ws)).toBeCloseTo(10 * MIN * PX_PER_MS)
  })
})

describe('rulerMarks', () => {
  it('has a mark every half hour', () => {
    expect(rulerMarks(0, 2 * 3_600_000)).toEqual([0, HALF_HOUR, 2 * HALF_HOUR, 3 * HALF_HOUR])
  })
})

describe('visibleRows', () => {
  it('draws the rows in view plus a buffer', () => {
    // Header 32, rows 64, a 640 px view from the top: rows 0..9, buffer 3 more below.
    expect(visibleRows(0, 640, 100, 64, 32, 3)).toEqual({ first: 0, last: 13 })
  })
  it('follows the scroll', () => {
    const r = visibleRows(32 + 64 * 20, 640, 100, 64, 32, 3)
    expect(r).toEqual({ first: 17, last: 33 })
  })
  it('stops at the last channel', () => {
    expect(visibleRows(100_000, 640, 5, 64, 32, 3)).toEqual({ first: 5, last: 5 })
    expect(visibleRows(0, 640, 5, 64, 32, 3)).toEqual({ first: 0, last: 5 })
  })
  it('is empty without channels', () => {
    expect(visibleRows(0, 640, 0)).toEqual({ first: 0, last: 0 })
  })
})

describe('nowAndNext', () => {
  it('finds what is on and what follows', () => {
    const list = [prog(0, 10), prog(10, 20, 'b'), prog(20, 30, 'c')]
    expect(nowAndNext(list, 12).cur?.title).toBe('b')
    expect(nowAndNext(list, 12).next?.title).toBe('c')
  })
  it('has no current one before the first starts', () => {
    const r = nowAndNext([prog(10, 20, 'a')], 5)
    expect(r.cur).toBeNull()
    expect(r.next?.title).toBe('a')
  })
})

describe('Schedules', () => {
  const later = () => new Promise<void>((r) => setTimeout(r, 0))
  it('loads at most a few at a time and keeps what it loaded', async () => {
    let running = 0
    let peak = 0
    const calls: string[] = []
    const s = new Schedules(async (c) => {
      calls.push(c.family)
      running++
      peak = Math.max(peak, running)
      await later()
      running--
      return [prog(0, 1, c.family)]
    }, 2)
    s.attach(true)
    s.want([ch('a'), ch('b'), ch('c'), ch('d')])
    await later()
    await later()
    await later()
    expect(peak).toBe(2)
    expect(s.get('d')?.[0].title).toBe('d')
    s.request(ch('a'))
    await later()
    expect(calls.filter((f) => f === 'a')).toHaveLength(1)
  })
  it('does not load a row that left before its turn', async () => {
    const calls: string[] = []
    const s = new Schedules(async (c) => {
      calls.push(c.family)
      await later()
      return []
    }, 1)
    s.attach(true)
    s.request(ch('a'))
    s.request(ch('b'))
    s.drop('b')
    await later()
    await later()
    expect(calls).toEqual(['a'])
  })
  it('keeps a channel whose guide fails as one without guide data', async () => {
    const s = new Schedules(() => Promise.reject(new Error('down')))
    s.attach(true)
    s.request(ch('a'))
    await later()
    expect(s.get('a')).toEqual([])
  })
  it('loads the rows on screen again when a guide has come in, also one that was being loaded', async () => {
    let title: string | null = null
    const calls: string[] = []
    const s = new Schedules(async (c) => {
      calls.push(c.family)
      const now = title
      await later()
      return now === null ? [] : [prog(0, 1, now)]
    })
    s.attach(true)
    const off = s.subscribe('a', () => {})
    s.subscribe('b', () => {})
    s.want([ch('a'), ch('gone')])
    await later()
    await later()
    expect(s.get('a')).toEqual([])
    s.request(ch('b'))
    title = 'News'
    s.renew()
    expect(s.get('a')).toEqual([]) // what it showed, until the new one is there
    for (let i = 0; i < 5; i++) await later()
    expect(s.get('a')?.[0].title).toBe('News')
    expect(s.get('b')?.[0].title).toBe('News')
    expect(calls.filter((f) => f === 'gone')).toHaveLength(1)
    off()
  })
})
