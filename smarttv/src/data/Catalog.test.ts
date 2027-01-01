import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Genre } from '../core/Taxonomy'
import { maskOr } from '../core/Kt'
import { Texts } from '../ui/Texts'
import { Http } from '../kit/http'
import { AppDatabase } from './db/AppDatabase'
import { EpisodeEntity, TitleCore, TitleEntity, KIND_SERIES } from './db/Entities'
import type { ProgressEntity } from './db/UserDatabase'
import { COPY, Card, Catalog, Enricher, SAME, Sort, TitleQuery, Version, backdrop, filmLength, toCard } from './Catalog'
import { FileInfos } from './FileInfos'
import { WhatsNew } from './NewEpisodes'
import { MemoryStorage, Prefs } from './Prefs'
import { Wanted } from './Wanted'
import { Source, XtreamClient } from './xtream/Xtream'

beforeAll(() => {
  Texts.init('en')
})
afterEach(() => vi.unstubAllGlobals())

describe('FilmLengthTest', () => {
  it('providerLengthWhenItFits', () => expect(filmLength(7200, 125, null)).toBe(7200))
  it('tmdbWhenProviderSaysFarLess', () => expect(filmLength(120, 181, null)).toBe(181 * 60))
  it('shortFilmStaysShort', () => expect(filmLength(150, 3, null)).toBe(150))
  it('playerMeasurementWins', () => expect(filmLength(120, 181, 10_860_000)).toBe(10_860))
  it('tmdbWhenProviderSaysNothing', () => expect(filmLength(0, 90, null)).toBe(90 * 60))
  it('nothingKnown', () => expect(filmLength(0, null, null)).toBe(0))
  // Not in the Kotlin test: a measurement under a minute is not trusted.
  it('aShortMeasurementIsIgnored', () => expect(filmLength(7200, 125, 30_000)).toBe(7200))
})

// ---- the rest has no Kotlin test: a fake provider and an in-memory catalog ----------------------------

const src = new Source('http://p.example', 'ann', 'secret')
let n = 500

const core = (key: string, o: Partial<TitleCore> = {}): TitleCore =>
  TitleCore({
    key, kind: 0, sourceId: 10, name: key, search: key, year: 2020, poster: 'p', container: 'mkv', addedTs: 100, rating: 6, lang: 0,
    pGenres: 0, services: 0, flags: 0, topRank: 0, alts: null, pPlot: null, pBackdrop: null, gen: 1, ...o,
  })

async function setup(answers: Record<string, (url: URL) => unknown> = {}) {
  const db = await AppDatabase.create(n++, { saveDelayMs: 0 })
  const prefs = new Prefs(new MemoryStorage())
  await prefs.saveSource(src)
  const asked: string[] = []
  vi.stubGlobal('fetch', async (u: string) => {
    const url = new URL(u)
    const action = url.searchParams.get('action') ?? ''
    asked.push(action + ':' + (url.searchParams.get('vod_id') ?? url.searchParams.get('series_id') ?? ''))
    const f = answers[action]
    if (!f) return new Response('no', { status: 500 })
    return new Response(JSON.stringify(f(url)), { status: 200 })
  })
  const client = new XtreamClient(new Http({ transport: 'fetch', rewrite: (u) => u }))
  return { db, prefs, catalog: new Catalog(db, client, prefs), asked }
}

describe('Card', () => {
  const card = (o: Partial<Card> = {}) => new Card('m:t1', 0, 'x', 2026, null, null, 7, 0, 0, 0, 0, Math.floor(Date.now() / 1000), null).copy(o)

  it('counts a title added in the last ten days as new, unless it is an old film', () => {
    expect(card().isNew).toBe(true)
    expect(card({ addedTs: Math.floor(Date.now() / 1000) - 11 * 86400 }).isNew).toBe(false)
    expect(card({ year: 1999 }).isNew).toBe(false)
    expect(card({ year: null }).isNew).toBe(true)
    expect(card({ addedTs: 0 }).isNew).toBe(false)
  })

  it('writes the badge: a new season or new episodes in capitals, else NEW', () => {
    const series = card({ kind: KIND_SERIES, key: 's:t9' })
    expect(series.newBadge).toBe('NEW')
    const day = 86_400
    const now = Math.floor(Date.now() / 1000)
    const ep = (id: string, season: number, addedTs: number) => EpisodeEntity({ id, titleKey: 's:t9', season, number: 1, name: 'x', container: null, durationSecs: 0, image: null, plot: null, addedTs })
    WhatsNew.update(new Map([['s:t9', [ep('a', 1, now - 400 * day), ep('b', 2, now - 2 * day), ep('c', 2, now - 1 * day)]]]))
    expect(series.newBadge).toBe('NEW SEASON')
    WhatsNew.update(new Map([['s:t9', [ep('a', 1, now - 400 * day), ep('b', 1, now - 2 * day)]]]))
    expect(series.newBadge).toBe('NEW EPISODES')
    WhatsNew.update(new Map())
    expect(card({ addedTs: 0 }).newBadge).toBeNull()
  })

  it('copy changes only what is named, null included', () => {
    const c = card({ poster: 'a' })
    expect(c.copy({ poster: null }).poster).toBeNull()
    expect(c.copy({ title: 'y' }).poster).toBe('a')
  })
})

describe('toCard and backdrop', () => {
  it('takes TMDB first for the picture and the poster, and the best description', () => {
    const t = TitleEntity({ ...core('m:t1'), tPoster: 'tp', tBackdrop: null, dBackdrop: 'db', pBackdrop: 'pb', lPlot: null, dPlot: 'dp', pPlot: 'pp', tLogo: 'logo', tCard: 'card', tAlt: 'alt' })
    const c = toCard(t)
    expect(c.poster).toBe('tp')
    expect(c.backdrop).toBe('db')
    expect(backdrop({ ...t, tBackdrop: 'tb' })).toBe('tb')
    expect(c.plot).toBe('dp')
    expect([c.logo, c.keyArt, c.altBackdrop]).toEqual(['logo', 'card', 'alt'])
    expect(toCard({ ...t, tPoster: '' }).poster).toBe('p')
  })
})

describe('TitleQuery', () => {
  it('defaults like Kotlin: no sport or kids, Dutch first, 30 newest', () => {
    const q = new TitleQuery()
    expect(q.genresNone).toBe(maskOr(Genre.SPORT.bit, Genre.KIDS.bit))
    expect(q.sort).toBe(Sort.NEW)
    expect(q.select()).toMatchObject({ limit: 30, offset: 0, dutchFirst: true, sort: 'NEW', kind: null })
  })

  it('copy keeps the rest and can set a field back to null', () => {
    const q = new TitleQuery({ kind: 1, year: 2020 }).copy({ year: null, limit: 5 })
    expect([q.kind, q.year, q.limit]).toEqual([1, null, 5])
  })
})

describe('Catalog reads', () => {
  it('lists cards, counts, finds by keys (more than one batch) and searches by folded text', async () => {
    const { db, catalog } = await setup()
    await db.catalog().upsertTitles([core('m:t1', { name: 'Léon', search: 'leon', addedTs: 5 }), core('m:t2', { name: 'Lord', search: 'lord', addedTs: 9 })])
    expect((await catalog.cards(new TitleQuery({ kind: 0 }))).map((c) => c.key)).toEqual(['m:t2', 'm:t1'])
    expect(await catalog.count(new TitleQuery({ kind: 0 }))).toBe(2)
    expect((await catalog.search('LÉO')).map((c) => c.key)).toEqual(['m:t1'])
    expect(await catalog.search('l')).toEqual([])
    // Another alphabet goes by the name as written; the one that starts with it first, then the best rated.
    await db.catalog().upsertTitles([
      core('m:t3', { name: 'خانه شهرزاد', search: 'x', rating: 9 }), core('m:t4', { name: 'شهرزاد', search: 'y', rating: 5 }), core('m:t5', { name: 'كتاب', search: 'z' }),
    ])
    expect((await catalog.search('شهرزاد')).map((c) => c.key)).toEqual(['m:t4', 'm:t3'])
    expect((await catalog.search('کتاب')).map((c) => c.key)).toEqual(['m:t5'])
    expect(await catalog.search('ک')).toEqual([])
    const keys = Array.from({ length: 1200 }, (_v, i) => `x${i}`).concat(['m:t1'])
    expect(Array.from((await catalog.byKeys(keys)).keys())).toEqual(['m:t1'])
    expect(await catalog.isEmpty()).toBe(false)
  })

  it('filters and searches at once, in the order asked for, and counts what each choice would give', async () => {
    const { db, catalog } = await setup()
    await db.catalog().upsertTitles([
      core('m:a', { name: 'Batman', search: 'batman', year: 1989, rating: 7, pGenres: Genre.ACTION.bit }),
      core('m:b', { name: 'The Bat', search: 'the bat', year: 1959, rating: 9, pGenres: Genre.HORROR.bit }),
      core('m:c', { name: 'Bat Kids', search: 'bat kids', year: 2026, rating: 5, pGenres: Genre.KIDS.bit }),
      core('s:d', { kind: 1, name: 'Bats', search: 'bats', year: 2026, rating: 6, pGenres: maskOr(Genre.HORROR.bit, Genre.ACTION.bit) }),
      core('m:e', { name: 'Alien', search: 'alien', year: null, rating: 8, pGenres: Genre.HORROR.bit }),
    ])
    await db.catalog().refreshGenres()
    const keys = async (w: Wanted) => (await catalog.find(w)).map((c) => c.key)
    const bat = new Wanted({ text: 'bat' })
    // Names that begin with it first, then the best rated; another order takes its place.
    expect(await keys(bat)).toEqual(['m:a', 's:d', 'm:c', 'm:b'])
    expect(await keys(bat.copy({ sort: Sort.RATING }))).toEqual(['m:b', 'm:a', 's:d', 'm:c'])
    const horror = bat.toggleGenre(Genre.HORROR)
    expect(await keys(horror)).toEqual(['s:d', 'm:b'])
    expect(await catalog.total(horror)).toBe(2)
    expect(await keys(horror.toggleYears({ from: 1950, to: 1959 }).toggleYears({ from: 1980, to: 1989 }))).toEqual(['m:b'])
    expect(await catalog.kindCounts(horror.copy({ kind: 0 }))).toEqual(new Map([[0, 1], [1, 1], [null, 2]]))
    expect((await catalog.yearCounts(bat, 2027)).map(([y, n]) => [y.from, n])).toEqual([[2026, 2], [1980, 1], [1950, 1]])
    const counts = await catalog.genreCounts(new Wanted())
    // Without a question children's titles only count for their own genre.
    expect([counts.get(Genre.HORROR), counts.get(Genre.ACTION), counts.get(Genre.KIDS), counts.has(Genre.WAR)]).toEqual([3, 2, 1, false])
    expect((await catalog.genreCounts(horror)).get(Genre.ACTION)).toBe(1)
    expect(await keys(new Wanted({ text: 'bat', kids: true }))).toEqual(['m:c'])
  })

  it('lists the services that have at least 12 titles, and the genre shares, until invalidated', async () => {
    const { db, catalog } = await setup()
    await db.catalog().upsertTitles(Array.from({ length: 12 }, (_v, i) => core(`m:t${i}`, { services: 1, pGenres: Genre.DRAMA.bit })))
    await db.catalog().refreshGenres()
    expect((await catalog.services()).map((s) => s.name)).toEqual(['NETFLIX'])
    expect((await catalog.genreShares())[Genre.DRAMA.ordinal]).toBeCloseTo(1, 5)
    await db.catalog().upsertTitles(Array.from({ length: 12 }, (_v, i) => core(`m:t${100 + i}`, { services: 2 })))
    expect((await catalog.services()).length).toBe(1) // cached
    catalog.invalidate()
    expect((await catalog.services()).map((s) => s.name)).toEqual(['NETFLIX', 'PRIME'])
  })
})

describe('versions', () => {
  const entity = (o: Partial<TitleEntity>) => TitleEntity({ ...core('m:t1'), ...o })
  const bare = () => new Catalog(null as never, null as never, null as never)

  it('lists the title itself, then its alts, never the copies, once per stream id', () => {
    const t = entity({ sourceId: 10, container: 'mkv', alts: '11;mp4;en\n12;;4K;same\n13;;copy;en 4K\n10;mkv;dub\nnot a line' })
    expect(bare().versions(t)).toEqual([new Version(10, 'mkv', 'original'), new Version(11, 'mp4', 'en'), new Version(12, null, '4K', SAME)])
    expect(bare().allVersions(t).map((v) => v.streamId)).toEqual([10, 11, 12, 13])
    expect(bare().versions(entity({ lang: 1 }))[0]?.label).toBe('en')
    // Several languages in it: said beside its sound, not instead of it.
    expect(bare().versions(entity({ alts: '10;;main;multi' }))[0]).toMatchObject({ label: 'original', desc: 'multi', sound: 'original' })
  })

  it('offers a film only the sharper versions marked same, best first', () => {
    const t = entity({ alts: `1;;4K;${SAME}\n2;;Dolby Vision;${SAME}\n3;;4K\n4;;copy;4K` })
    expect(bare().sharper(t).map((v) => v.streamId)).toEqual([2, 1])
  })

  it('offers a series the sharper listings it has as versions', () => {
    const t = entity({ kind: KIND_SERIES, alts: `1;;4K\n2;;${COPY};en` })
    expect(bare().sharper(t).map((v) => v.streamId)).toEqual([1])
  })
})

describe('detail', () => {
  const info = { info: { plot: 'A plot', backdrop_path: ['http://bd/1.jpg'], genre: 'Action, Comedy', cast: 'A, B', director: 'D', youtube_trailer: 'abc', duration_secs: 7200 } }

  it('fetches a film page once and stores it', async () => {
    const { db, catalog, asked } = await setup({ get_vod_info: () => info })
    await db.catalog().upsertTitles([core('m:t1', { sourceId: 55 })])
    const t = (await catalog.detail('m:t1'))!
    expect(t.dPlot).toBe('A plot')
    expect(t.durationSecs).toBe(7200)
    expect(t.dBackdrop).toBe('http://bd/1.jpg')
    expect(t.genres).toBe(maskOr(Genre.ACTION.bit, Genre.COMEDY.bit))
    await catalog.detail('m:t1')
    expect(asked).toEqual(['get_vod_info:55'])
  })

  it('marks a film whose page is empty as failed, so it is tried again another time', async () => {
    const { db, catalog } = await setup({ get_vod_info: () => ({}) })
    await db.catalog().upsertTitles([core('m:t1')])
    expect((await catalog.detail('m:t1'))!.enriched).toBe(2)
  })

  const seriesInfo = {
    info: { plot: 'Show', genre: 'Drama' },
    seasons: [{ season_number: 2, air_date: '2021-03-01' }],
    episodes: {
      '1': [{ id: '501', title: 'NL┃ Show - S01E01 - Pilot', episode_num: 1, container_extension: 'mkv', added: '1700000000', info: { duration_secs: 2400, plot: 'p', movie_image: 'img' } }],
      '2': [{ id: '601', title: '', episode_num: '3', container_extension: 'mp4', info: { releasedate: '2021-04-02' } }, { id: '602', episode_num: 4, info: {} }],
    },
  }

  it('reads a series page into episodes, with dates and years from the seasons, and keeps them', async () => {
    const { db, catalog } = await setup({ get_series_info: () => seriesInfo })
    await db.catalog().upsertTitles([core('s:t1', { kind: 1, sourceId: 8 })])
    await catalog.detail('s:t1')
    const eps = await catalog.episodes('s:t1')
    expect(eps.map((e) => [e.id, e.season, e.number, e.name])).toEqual([['501', 1, 1, 'Pilot'], ['601', 2, 3, 'Episode 3'], ['602', 2, 4, 'Episode 4']])
    expect(eps[0]).toMatchObject({ durationSecs: 2400, image: 'img', plot: 'p', addedTs: 1700000000, container: 'mkv', airedYear: 0 })
    expect(eps[1]).toMatchObject({ addedTs: Date.UTC(2021, 3, 2, 12) / 1000, airedYear: 2021 })
    expect(eps[2]?.airedYear).toBe(2021) // its season's air date
    expect((await catalog.episode('601'))!.number).toBe(3)
    expect((await db.catalog().title('s:t1'))!.dPlot).toBe('Show')
  })

  it('lets the app complete the episode list before it is stored, and ignores it when that fails', async () => {
    const { db, catalog } = await setup({ get_series_info: () => seriesInfo })
    await db.catalog().upsertTitles([core('s:t1', { kind: 1 })])
    catalog.completeEpisodes = async (list) => list.map((e) => ({ ...e, name: 'TMDB ' + e.number }))
    await catalog.detail('s:t1')
    expect((await catalog.episodes('s:t1'))[0]?.name).toBe('TMDB 1')
    catalog.completeEpisodes = async () => {
      throw new Error('TMDB is down')
    }
    await catalog.detail('s:t1', 0)
    expect((await catalog.episodes('s:t1'))[0]?.name).toBe('Pilot')
  })

  it('finds the same episode in every listing of a series, one request each', async () => {
    const { db, catalog, asked } = await setup({
      get_series_info: (u) => ({ episodes: { '1': [{ id: 'e' + u.searchParams.get('series_id'), episode_num: 1, container_extension: 'mkv', info: { bitrate: 4000 } }] } }),
    })
    await db.catalog().upsertTitles([core('s:t1', { kind: 1, sourceId: 8, alts: `9;;4K\n8;;copy;x\n7;;${COPY};en` })])
    const ep = EpisodeEntity({ id: 'e8', titleKey: 's:t1', season: 1, number: 1, name: 'x', container: null, durationSecs: 0, image: null, plot: null })
    const copies = await catalog.episodeCopies(ep)
    expect(copies.map((c) => [c.listing, c.id, c.kbps])).toEqual([[8, 'e8', 4000], [9, 'e9', 4000], [7, 'e7', 4000]])
    expect(asked.length).toBe(3)
  })

  it('answers the preview and resume addresses', async () => {
    const { db, catalog } = await setup({ get_series_info: () => seriesInfo })
    await db.catalog().upsertTitles([core('m:t1', { sourceId: 5, container: 'mkv', alts: '6;mp4;en' }), core('s:t2', { kind: 1, sourceId: 8 })])
    expect(await catalog.previewUrl('m:t1')).toBe('http://p.example/movie/ann/secret/5.mkv')
    expect(await catalog.previewUrl('s:t2')).toBe('http://p.example/series/ann/secret/501.mkv')
    expect(await catalog.previewUrl('nope')).toBeNull()
    const progress = (o: Partial<ProgressEntity>): ProgressEntity => ({
      profileId: 1, contentId: 'x', titleKey: 'm:t1', season: null, number: null, label: null, image: null, streamId: null, container: null,
      positionMs: 1, durationMs: 2, finished: false, updatedAt: 1, changedAt: 1, markedAt: 0, ...o,
    })
    expect(await catalog.resumeUrl(progress({ streamId: 6, container: 'mp4' }))).toBe('http://p.example/movie/ann/secret/6.mp4')
    expect(await catalog.resumeUrl(progress({ streamId: 99 }))).toBe('http://p.example/movie/ann/secret/5.mkv')
    expect(await catalog.resumeUrl(progress({ titleKey: 's:t2', season: 2, number: 3 }))).toBe('http://p.example/series/ann/secret/601.mp4')
    expect(await catalog.resumeUrl(progress({ titleKey: 's:t2', season: 9, number: 9 }))).toBeNull()
  })

  it('asks once what each of a film\'s versions is, and keeps the answers', async () => {
    const width: Record<string, number> = { '5': 1920, '6': 3840 }
    const { catalog, asked, db } = await setup({ get_vod_info: (u) => ({ info: u.searchParams.get('vod_id') === '7' ? {} : { video: { width: width[u.searchParams.get('vod_id')!], height: 800 } } }) })
    await db.catalog().upsertTitles([core('m:t1', { sourceId: 5, alts: '6;mkv;4K\n7;mkv;copy;' }), core('m:t2', { sourceId: 8 })])
    const film = (await catalog.title('m:t1'))!
    expect(catalog.filesMissing(film)).toBe(true)
    let each = 0
    await catalog.askFiles(film, () => each < 1, () => each++)
    expect(asked).toEqual(['get_vod_info:5'])
    // The rest later; what is known is not asked again, nor what the provider had nothing to say about.
    await catalog.askFiles(film, undefined, () => each++)
    expect(asked).toEqual(['get_vod_info:5', 'get_vod_info:6', 'get_vod_info:7'])
    expect([5, 6, 7].map((id) => catalog.files.get(FileInfos.film(id)).info?.resolution ?? null)).toEqual(['1080p', '4K', null])
    expect([each, catalog.filesMissing(film)]).toEqual([3, false])
    await catalog.askFiles(film)
    // A film with one version has no names to tell apart.
    expect(catalog.filesMissing((await catalog.title('m:t2'))!)).toBe(false)
    expect(asked).toHaveLength(3)
  })

  it('can ask what a film\'s only file is', async () => {
    const { catalog, asked } = await setup({ get_vod_info: () => ({ info: { bitrate: 4500 } }) })
    expect(await catalog.askFile(8)).toBe(true)
    expect(asked).toEqual(['get_vod_info:8'])
    const known = catalog.files.get(FileInfos.film(8))
    expect([known.asked, known.info?.kbps]).toEqual([true, 4500])
  })

  it('leaves a provider that refuses alone, and asks again another time', async () => {
    const { catalog, asked, db } = await setup({})
    await db.catalog().upsertTitles([core('m:t1', { sourceId: 5, alts: '6;mkv;4K' })])
    const film = (await catalog.title('m:t1'))!
    await catalog.askFiles(film)
    const once = asked.length
    expect(asked.every((it) => it === 'get_vod_info:5')).toBe(true)
    expect([catalog.filesMissing(film), once > 0]).toEqual([true, true])
  })
})

/** Lets the faked clock run until [work] is done. The disk answers in real time, so it gets its turn in between. */
async function whileWaiting(work: Promise<unknown>): Promise<void> {
  let busy = true
  const done = work.then(() => { busy = false }, (e) => { busy = false; throw e })
  while (busy) {
    await vi.advanceTimersByTimeAsync(500)
    await new Promise((r) => setImmediate(r))
  }
  await done
}

describe('Enricher', () => {
  it('retries a film that failed before and fills in a whole batch of ten (the limit is checked between batches)', async () => {
    const { db, catalog } = await setup({ get_vod_info: () => ({ info: { plot: 'x' } }) })
    await db.catalog().upsertTitles([core('m:t1'), core('m:t2'), core('m:t3')])
    await db.catalog().markEnrichFailed('m:t3')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const run = new Enricher(db, catalog).run(2)
      await whileWaiting(run)
      const done = (await Promise.all(['m:t1', 'm:t2', 'm:t3'].map((k) => db.catalog().title(k)))).map((t) => t!.enriched)
      expect(done).toEqual([1, 1, 1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives up after three failed requests in a row', async () => {
    const { db, catalog, asked } = await setup({})
    await db.catalog().upsertTitles(['a', 'b', 'c', 'd', 'e'].map((k) => core('m:' + k)))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const run = new Enricher(db, catalog).run(100)
      await whileWaiting(run)
      expect(asked.length).toBe(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
