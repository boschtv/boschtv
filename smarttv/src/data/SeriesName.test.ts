import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { Genre } from '../core/Taxonomy'
import { Titles } from '../core/Text'
import { Http, HttpError } from '../kit/http'
import { Catalog, TitleQuery } from './Catalog'
import { AppDatabase } from './db/AppDatabase'
import { MemoryStorage, Prefs } from './Prefs'
import { SeriesName } from './SeriesName'
import { SyncManager } from './Sync'
import { Trends } from './Trends'
import { Source, XtreamClient } from './xtream/Xtream'

// The same cases as SeriesNameTest.kt.
describe('SeriesName', () => {
  it('reads the series in an episode\'s title', () => {
    expect(Titles.seriesOfEpisode('NL┃ Mayfair Witches (2023) - S01E02 - The Dark Place')).toBe('Mayfair Witches')
    expect(Titles.seriesOfEpisode('Mayfair Witches S01 E02')).toBe('Mayfair Witches')
    expect(Titles.seriesOfEpisode('S01E02 - The Dark Place')).toBeNull()
    expect(Titles.seriesOfEpisode('The Dark Place')).toBeNull()
    expect(Titles.seriesOfEpisode('')).toBeNull()
  })

  it('takes the series most episodes name', () => {
    expect(SeriesName.inEpisodes(['Mayfair Witches - S01E01', 'Mayfair Witches - S01E02', 'Anne+ - S01E03'])).toBe('Mayfair Witches')
    expect(SeriesName.inEpisodes(['Mayfair Witches - S01E01', 'Anne+ - S01E02'])).toBeNull()
    expect(SeriesName.inEpisodes(['Mayfair Witches - S01E01', 'Episode 2', 'Episode 3'])).toBeNull()
    expect(SeriesName.inEpisodes([])).toBeNull()
  })

  it('knows the name with more around it', () => {
    expect(SeriesName.fits('Mayfair Witches', ['Mayfair Witches'])).toBe(true)
    expect(SeriesName.fits('Anne Rice\'s Mayfair Witches', ['Mayfair Witches'])).toBe(true)
    expect(SeriesName.fits('Dark Matter', ['Dark'])).toBe(false)
    expect(SeriesName.fits('Anne+', ['Mayfair Witches'])).toBe(false)
    expect(SeriesName.fits('Anne+', [])).toBe(false)
  })
})

let n = 9000
const src = new Source('http://p.example:8080', 'ann', 'secret')

/** The whole way: a provider that lists [listed] under the TMDB number of Mayfair Witches, with episodes called [episode]. */
async function setup(listed: string, episode: string) {
  const db = await AppDatabase.create(n++, { saveDelayMs: 0 })
  const prefs = new Prefs(new MemoryStorage())
  const dutch = prefs.content.value
  await prefs.saveSource(src)
  await prefs.saveContent(dutch)
  const list = { series_id: 7, name: listed, category_id: '10', cover: 'http://p/anne.jpg', last_modified: '1700000000', rating: '8', tmdb: '207863', plot: 'Anne, says the list', genre: 'Action' }
  vi.stubGlobal('fetch', async (u: string) => {
    const answers: Record<string, unknown> = {
      account: { user_info: { auth: 1, status: 'Active', exp_date: String(Math.floor(Date.now() / 1000) + 86400), max_connections: '1' }, server_info: {} },
      get_vod_categories: [{ category_id: '1', category_name: 'NL┃ Films' }],
      get_series_categories: [{ category_id: '10', category_name: 'NL┃ Series' }],
      get_live_categories: [{ category_id: '20', category_name: 'NL┃ Zenders' }],
      get_vod_streams: [{ stream_id: 1, name: 'NL┃ A film (2020)', category_id: '1', added: '1700000000' }],
      get_series: [list],
      get_live_streams: [{ stream_id: 100, name: 'NL┃ NPO 1', category_id: '20' }],
      get_series_info: {
        info: { plot: 'Anne, says the page', genre: 'Action, Adventure', cast: 'Hanna van Vliet' },
        episodes: { '1': [1, 2].map((e) => ({ id: `50${e}`, title: `${episode} - S01E0${e}`, episode_num: e, info: {} })) },
      },
    }
    return new Response(JSON.stringify(answers[new URL(u).searchParams.get('action') ?? 'account'] ?? {}), { status: 200 })
  })
  const tmdb = {
    json: async (url: string) => {
      if (url.indexOf('/tv/207863') < 0) throw new HttpError(404, url)
      return {
        id: 207863, name: 'Mayfair Witches', original_name: 'Mayfair Witches', original_language: 'en', first_air_date: '2023-01-08',
        overview: 'A neurosurgeon finds out', poster_path: '/may.jpg', backdrop_path: '/may-wide.jpg', genres: [{ id: 18 }],
      }
    },
  } as unknown as Http
  const client = new XtreamClient(new Http({ transport: 'fetch', rewrite: (u) => u }))
  const catalog = new Catalog(db, client, prefs)
  const trends = new Trends(db, tmdb, prefs, 'tok')
  catalog.realName = (t, episodes) => trends.realName(t, episodes)
  catalog.otherNames = (keys) => trends.namesAt(keys)
  const sync = new SyncManager(db, client, prefs, () => undefined)
  expect((await sync.sync(src)).isSuccess).toBe(true)
  const search = async (text: string) => (await catalog.search(text, 10)).map((c) => c.title)
  return { db, prefs, catalog, trends, sync, search, list }
}
const key = 's:t207863'

describe('a series listed under another one\'s name', () => {
  it('goes by its own once its page is opened, with its own description, also after a catalog update', async () => {
    const { db, catalog, trends, sync, search, list } = await setup('NL┃ Anne+ (2021)', 'NL┃ Mayfair Witches (2023)')
    await catalog.detail(key)
    await trends.lookUpOne(key)
    const now = async () => {
      const t = (await db.catalog().title(key))!
      return [t.name, t.year, t.lPlot, t.pPlot, t.dPlot, t.actors, t.genres]
    }
    const right = ['Mayfair Witches', 2023, 'A neurosurgeon finds out', null, null, null, Genre.DRAMA.bit]
    expect(await now()).toEqual(right)
    expect((await db.catalog().title(key))!.tPoster).toContain('/may.jpg')
    expect(await search('mayfair')).toEqual(['Mayfair Witches'])
    expect(await search('anne')).toEqual([])
    // The list changed a little: written again, and still right.
    list.rating = '9'
    await sync.sync(src)
    expect((await db.catalog().title(key))!.rating).toBe(9)
    expect(await now()).toEqual(right)
    // And its page read again.
    await db.catalog().expireDetail([key])
    await catalog.detail(key)
    await trends.lookUpOne(key)
    expect(await now()).toEqual(right)
    expect((await catalog.episodes(key)).length).toBe(2)
  })

  it('is listed by the provider\'s name again when that is another entry now', async () => {
    const { db, catalog, sync, list } = await setup('NL┃ Anne+ (2021)', 'Mayfair Witches')
    await catalog.detail(key)
    expect((await db.catalog().title(key))!.name).toBe('Mayfair Witches')
    list.series_id = 8
    list.name = 'NL┃ Witches of Mayfair (2023)'
    await sync.sync(src)
    expect((await db.catalog().title(key))!.name).toBe('Witches of Mayfair')
  })

  it('is found by both names before that', async () => {
    const { db, trends, search } = await setup('NL┃ Anne+ (2021)', 'Mayfair Witches')
    expect(await search('mayfair')).toEqual([])
    await trends.lookUp(10)
    expect((await db.catalog().title(key))!.name).toBe('Anne+')
    expect(await search('anne')).toEqual(['Anne+'])
    expect(await search('mayfair')).toEqual(['Mayfair Witches (Anne+)'])
    expect(await db.catalog().count(new TitleQuery({ text: 'mayfair' }).select())).toBe(1)
  })

  it('gets its own name from being found, without opening it, and is asked about once', async () => {
    const { catalog, trends, search } = await setup('NL┃ Anne+ (2021)', 'Mayfair Witches')
    const renamed: string[] = []
    catalog.onRenamed = (k) => void renamed.push(k)
    await trends.lookUp(10)
    const found = await catalog.search('mayfair', 10)
    await catalog.settleNames(found)
    expect(renamed).toEqual([key])
    expect(await search('mayfair')).toEqual(['Mayfair Witches'])
    await catalog.settleNames(found)
    expect(renamed).toEqual([key])
  })

  it('keeps its name when the episodes say the same, or nothing', async () => {
    for (const episode of ['Anne+', '', 'Talamasca']) {
      const { db, catalog, trends } = await setup('NL┃ Anne+ (2021)', episode)
      await catalog.detail(key)
      await trends.lookUpOne(key)
      const t = (await db.catalog().title(key))!
      expect([t.name, t.year, t.dPlot, t.lPlot]).toEqual(['Anne+', 2021, 'Anne, says the page', null])
    }
  })

  it('asks once more about the series refused before', async () => {
    const { db, trends } = await setup('NL┃ Anne+ (2021)', 'Mayfair Witches')
    await db.catalog().setTmdb(key, '', null, 0, null, 'nl-NL', null, 0, '', '', '', 1)
    await trends.lookUp(10)
    expect((await trends.namesAt([key])).get(key)).toEqual(['Mayfair Witches'])
    const at = (await db.catalog().title(key))!.tmdbAt
    await trends.lookUp(10)
    expect((await db.catalog().title(key))!.tmdbAt).toBe(at)
  })
})
