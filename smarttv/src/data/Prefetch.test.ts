import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Scope } from '../kit/scope'
import { AppDatabase } from './db/AppDatabase'
import { TitleCore } from './db/Entities'
import { Catalog } from './Catalog'
import { Prefetch } from './Prefetch'
import type { Trends } from './Trends'
import { Watching } from './Watching'

// Not in the Kotlin tests: what Prefetch asks for, in which order, and when it stays quiet.
let n = 900

const core = (key: string, o: Partial<TitleCore> = {}): TitleCore =>
  TitleCore({
    key, kind: 0, sourceId: 10, name: key, search: key, year: 2020, poster: null, container: 'mkv', addedTs: 100, rating: 6, lang: 0,
    pGenres: 0, services: 0, flags: 0, topRank: 0, alts: null, pPlot: null, pBackdrop: null, gen: 1, ...o,
  })

async function setup(lookUp: (db: AppDatabase, key: string) => Promise<boolean>) {
  const db = await AppDatabase.create(n++, { saveDelayMs: 0 })
  const asked: string[] = []
  const trends = {
    lookUpOne: async (key: string) => {
      asked.push(key)
      return lookUp(db, key)
    },
  } as unknown as Trends
  const catalog = new Catalog(db, null as never, null as never)
  const scope = new Scope()
  const prefetch = new Prefetch(scope, db, catalog, trends)
  return { db, asked, prefetch, scope }
}

/** Lets the loops run: a few turns of the event loop, and the timers that are due. */
const settle = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms)
  for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(0)
}

afterEach(() => vi.useRealTimers())

describe('Prefetch', () => {
  it('looks up a tile without a poster once, and keeps the poster it found', async () => {
    const { db, asked, prefetch, scope } = await setup(async (d, key) => {
      await d.catalog().setTmdbPoster(key, 'http://tmdb/' + key + '.jpg')
      return true
    })
    await db.catalog().upsertTitles([core('m:t1')])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    prefetch.needPosters(['m:t1'])
    prefetch.needPosters(['m:t1']) // asked once
    await settle()
    expect(asked).toEqual(['m:t1'])
    expect(prefetch.posters.value.get('m:t1')).toBe('http://tmdb/m:t1.jpg')
    scope.cancel()
  })

  it('looks up the picture of the tile the ring is on before the rest, each once', async () => {
    const { db, asked, prefetch, scope } = await setup(async () => true)
    await db.catalog().upsertTitles([core('m:t1'), core('m:t2'), core('m:t3')])
    prefetch.needArt('m:t1')
    prefetch.needArt('m:t2')
    prefetch.needArt('m:t3', true)
    prefetch.needArt('m:t3', true)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await settle()
    expect(asked[0]).toBe('m:t3')
    expect(asked.slice().sort()).toEqual(['m:t1', 'm:t2', 'm:t3'])
    expect(Array.from(prefetch.filled.value.keys()).sort()).toEqual(['m:t1', 'm:t2', 'm:t3'])
    scope.cancel()
  })

  it('waits while something plays', async () => {
    const { db, asked, prefetch, scope } = await setup(async () => true)
    await db.catalog().upsertTitles([core('m:t1')])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    Watching.started()
    prefetch.needArt('m:t1')
    await settle()
    expect(asked).toEqual([])
    Watching.stopped()
    await settle()
    expect(asked).toEqual(['m:t1'])
    scope.cancel()
  })

  it('fills the wanted tiles after a pause, and drops a list that was replaced meanwhile', async () => {
    const { db, asked, prefetch, scope } = await setup(async () => true)
    await db.catalog().upsertTitles([core('m:t1'), core('m:t2'), core('m:t3')])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    prefetch.want(['m:t1'])
    await settle(100)
    prefetch.want(['m:t2', 'm:t3']) // focus moved on before the first list was due
    await settle(100)
    expect(asked).toEqual([])
    await settle(300)
    expect(asked).toEqual(['m:t2', 'm:t3'])
    expect(prefetch.filled.value.has('m:t2')).toBe(true)
    expect(prefetch.filled.value.has('m:t1')).toBe(false)
    scope.cancel()
  })

  it('asks the provider for a film page when TMDB gave no description', async () => {
    const { db, prefetch, scope } = await setup(async () => false)
    await db.catalog().upsertTitles([core('m:t1')])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const fetched: string[] = []
    // The catalog's own page fetch is replaced: a film whose enrichment is open and that lacks a plot.
    ;(prefetch as unknown as { catalog: { fetchMovie: (t: { key: string }) => Promise<void> } }).catalog.fetchMovie = async (t) => {
      fetched.push(t.key)
    }
    prefetch.want(['m:t1'])
    await settle(400)
    expect(fetched).toEqual(['m:t1'])
    scope.cancel()
  })
})
