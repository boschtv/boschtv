// Not in the Kotlin tests: the calendar with a real catalog and library (in memory) and a fake provider.
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Http } from '../kit/http'
import { MutableStateFlow } from '../kit/flow'
import { Scope } from '../kit/scope'
import { Texts } from '../ui/Texts'
import { Catalog } from './Catalog'
import { AppDatabase } from './db/AppDatabase'
import { TitleCore } from './db/Entities'
import { UserDatabase } from './db/UserDatabase'
import { EpisodeCalendar, EpisodeDates, episodeCard, today } from './EpisodeDates'
import { Library } from './Library'
import { MemoryStorage, Prefs } from './Prefs'
import type { Profiles } from './Profiles'
import type { Trends } from './Trends'
import { Source, XtreamClient } from './xtream/Xtream'

const KEY = 's:t1'
const HOUR = 3600_000
let n = 9500

beforeAll(() => {
  Texts.init('en')
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30, 14) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A series on My List of which S3 E6 comes out today; the provider has the first [has.count] episodes. */
async function setup() {
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  const db = await AppDatabase.create(n++, { saveDelayMs: 0 })
  const user = await UserDatabase.create()
  const prefs = new Prefs(new MemoryStorage())
  await prefs.saveSource(new Source('http://p.example', 'ann', 'secret'))
  const has = { count: 5, asked: 0 }
  vi.stubGlobal('fetch', async () => {
    has.asked++
    const list = Array.from({ length: has.count }, (_, i) => ({ id: String(i + 1), season: 3, episode_num: i + 1, info: {} }))
    return new Response(JSON.stringify({ info: {}, episodes: { '3': list } }), { status: 200 })
  })
  const catalog = new Catalog(db, new XtreamClient(new Http({ transport: 'fetch', rewrite: (u) => u })), prefs)
  await db.catalog().upsertTitles([
    TitleCore({
      key: KEY, kind: 1, sourceId: 8, name: 'Games', search: 'games', year: 2024, poster: null, container: null, addedTs: 1, rating: 6, lang: 0,
      pGenres: 0, services: 0, flags: 0, topRank: 0, alts: null, pPlot: null, pBackdrop: null, gen: 1,
    }),
  ])
  const profiles = { id: async () => 1, ids: async () => [1], active: new MutableStateFlow({ id: 1 }) } as unknown as Profiles
  const library = new Library(user, db.channels(), catalog, profiles)
  await library.toggleList(KEY)
  const out = { season: 3, number: 6, day: today(), name: '', still: '' }
  const trends = { airDates: async (k: string) => (k === KEY ? [out] : []), knowsAirDates: async () => true, fetchAirDates: async () => false } as unknown as Trends
  const calendar = new EpisodeCalendar(library, catalog, trends, profiles, new Scope())
  let told: Promise<void> = Promise.resolve()
  catalog.newEpisodes = (key, added) => {
    told = calendar.arrived(key, added)
  }
  await catalog.detail(KEY)
  await told
  /** The word on the picture's place in the row: null once the episode can be watched. */
  const soon = async () => {
    const first = EpisodeDates.next(await calendar.list(), today())[0]
    return first ? episodeCard(first[1], today(), true).soon : undefined
  }
  const look = async () => {
    calendar.look()
    await new Promise((r) => setTimeout(r, 3300))
  }
  return { has, catalog, library, soon, look, told: () => told }
}

describe('EpisodeCalendar', () => {
  it('opening a series that got its episode makes the row again', async () => {
    const { has, catalog, library, soon, told } = await setup()
    expect(await soon()).not.toBeNull()
    has.count = 6
    vi.setSystemTime(Date.now() + 7 * HOUR)
    const before = library.version.value
    await catalog.detail(KEY)
    await told()
    expect(library.version.value).toBe(before + 1)
    expect(await soon()).toBeNull()
  })

  it('says nothing when the list is the same, or got an episode the calendar has no day for', async () => {
    const { has, catalog, library, told } = await setup()
    const read = async (count: number) => {
      has.count = count
      await catalog.detail(KEY, 0)
      await told()
      return library.version.value
    }
    const before = library.version.value
    expect(await read(5)).toBe(before)
    expect(await read(6)).toBe(before + 1)
    expect(await read(7)).toBe(before + 1)
  })

  it('back on the screen it asks for the episode that is out, at most once an hour and not when it is here', async () => {
    const { has, library, soon, look } = await setup()
    const asked = has.asked
    await look()
    expect(has.asked).toBe(asked) // read just now
    has.count = 6
    vi.setSystemTime(Date.now() + 2 * HOUR)
    const before = library.version.value
    await look()
    expect(has.asked).toBe(asked + 1)
    expect(library.version.value).toBe(before + 1)
    expect(await soon()).toBeNull()
    vi.setSystemTime(Date.now() + 2 * HOUR)
    await look()
    expect(has.asked).toBe(asked + 1)
  }, 20_000)

  it('back on another day the row is made again', async () => {
    const { library, soon, look } = await setup()
    await soon()
    const before = library.version.value
    vi.setSystemTime(Date.now() + 24 * HOUR)
    await look()
    expect(library.version.value).toBe(before + 1)
  }, 10_000)
})
