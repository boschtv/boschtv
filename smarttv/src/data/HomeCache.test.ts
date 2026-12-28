import { describe, it, expect } from 'vitest'
import { Service } from '../core/Taxonomy'
import { Card } from './Catalog'
import { HomeCache } from './HomeCache'
import { HomeRow, RowStyle } from './Recommender'
import { MemoryKeyValue } from './KeyValue'

// Not in the Kotlin tests: what is kept for a tile, and that an unreadable file is ignored.
const row = (id: string, cards: Card[], style = RowStyle.POSTER, services: Service[] = []): HomeRow => new HomeRow(id, 'Title ' + id, cards, style, services)

describe('HomeCache', () => {
  const full = new Card('m:t1', 0, 'The Matrix', 1999, 'http://p', 'http://b', 8.7, 5, 3, 2, 1, 1_700_000_000, 'Plot', 0.25, 'S1 · A2', 'http://w', 'http://logo', 'http://keyart', 'http://alt', { day: 20_450, code: 'S1 E2', name: 'Pilot' })
  const bare = new Card('s:n:x:0', 1, 'X', null, null, null, 0, 0, 0, 0, 0, 0, null)

  it('gives back the rows it was given, with what a tile shows', async () => {
    const cache = new HomeCache(new MemoryKeyValue())
    await cache.save('home', [row('a', [full, bare], RowStyle.WIDE, [Service.NETFLIX, Service.DISNEY])])
    const back = (await cache.load('home'))!
    expect(back).toHaveLength(1)
    expect(back[0]).toMatchObject({ id: 'a', title: 'Title a', style: RowStyle.WIDE, services: [Service.NETFLIX, Service.DISNEY] })
    expect(back[0]!.style).toBe(RowStyle.WIDE)
    const [a, b] = back[0]!.cards as [Card, Card]
    // The wide key art and the second backdrop are not kept (as on Android); the logo is.
    expect(a).toEqual(new Card('m:t1', 0, 'The Matrix', 1999, 'http://p', 'http://b', 8.7, 5, 3, 2, 1, 1_700_000_000, 'Plot', 0.25, 'S1 · A2', 'http://w', 'http://logo', null, null, { day: 20_450, code: 'S1 E2', name: 'Pilot' }))
    expect(b).toEqual(bare)
  })

  it('keeps every name apart, and answers null for one it has not seen', async () => {
    const cache = new HomeCache(new MemoryKeyValue())
    await cache.save('1:2:movies', [row('a', [])])
    await cache.save('1:2:series', [row('b', [])])
    expect((await cache.load('1:2:movies'))![0]!.id).toBe('a')
    expect((await cache.load('1:2:series'))![0]!.id).toBe('b')
    expect(await cache.load('other')).toBeNull()
  })

  it('ignores a stored value it cannot read', async () => {
    const kv = new MemoryKeyValue()
    const cache = new HomeCache(kv)
    await kv.set('home:x', '{not json')
    expect(await cache.load('x')).toBeNull()
    await kv.set('home:x', JSON.stringify([{ id: 'a' }]))
    expect(await cache.load('x')).toBeNull()
    await kv.set('home:x', 42)
    expect(await cache.load('x')).toBeNull()
  })

  it('drops a service this app does not know, and a style it does not know makes the file unreadable', async () => {
    const kv = new MemoryKeyValue()
    const cache = new HomeCache(kv)
    await kv.set('home:x', JSON.stringify([{ id: 'a', title: 't', style: 'TOP', services: ['NETFLIX', 'GONE'], cards: [] }]))
    const rows = (await cache.load('x'))!
    expect(rows[0]!.services).toEqual([Service.NETFLIX])
    expect(rows[0]!.style).toBe(RowStyle.TOP)
    await kv.set('home:x', JSON.stringify([{ id: 'a', title: 't', style: 'GRID', services: [], cards: [] }]))
    expect(await cache.load('x')).toBeNull()
  })

  it('knows how long ago a page was kept, and forgets those of one subscription', async () => {
    const cache = new HomeCache(new MemoryKeyValue())
    await cache.save('s0-p1-all-any-main', [])
    await cache.save('s1-p1-all-any-main', [])
    expect(await cache.kept('s0-p1-all-any-main', 1000)).toBe(true)
    expect(await cache.kept('s0-p1-all-any-main', 1000, Date.now() + 5000)).toBe(false)
    expect(await cache.kept('s0-p1-1-any-main', 1000)).toBe(false)
    await cache.forget(0)
    expect(await cache.kept('s0-p1-all-any-main', 1000)).toBe(false)
    expect(await cache.load('s0-p1-all-any-main')).toBeNull()
    expect(await cache.load('s1-p1-all-any-main')).toEqual([])
  })
})
