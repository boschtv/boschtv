// Kotlin has no test for Recommender.kt or Taste: these are new. They check the rules written in the Kotlin
// comments (rows that repeat a title move it back, kids see kids only, taste leads the personal rows,
// nothing already seen is recommended) against a small fake catalog.
import { describe, expect, it } from 'vitest'
import { Flags, Genre, Service } from '../core/Taxonomy'
import { f32, maskAnd, maskHas, maskOr } from '../core/Kt'
import { sorted, sortedByDescending } from '../kit/collections'
import { Scope } from '../kit/scope'
import { Texts } from '../ui/Texts'
import { KIND_MOVIE, KIND_SERIES } from './db/Entities'
import { ContentIds, type ProgressEntity } from './db/UserDatabase'
import { Card, type Catalog, type TitleQuery } from './Catalog'
import type { EpisodeCalendar } from './EpisodeDates'
import { Seed, Taste, type Library } from './Library'
import { FILM_SERIES, HomeRow, ROW_IN_VIEW, Recommender, RowStyle, spreadOut, withoutTaken, SERIES_ROW } from './Recommender'
import { FilmSeries, type Trends } from './Trends'

Texts.init('en')

const card = (key: string, o: Partial<{ kind: number; year: number | null; rating: number; genres: number; services: number; flags: number; lang: number; addedTs: number }> = {}): Card =>
  new Card(
    key, o.kind ?? KIND_MOVIE, key, o.year === undefined ? 2020 : o.year, null, null, o.rating ?? 7, o.genres ?? Genre.DRAMA.bit, o.services ?? 0,
    o.flags ?? 0, o.lang ?? 0, o.addedTs ?? 1_700_000_000, null,
  )

describe('withoutTaken', () => {
  const row = (id: string, ...keys: string[]) => new HomeRow(id, id, keys.map((k) => card(k)))
  const show = (rows: HomeRow[]) => rows.map((r) => r.id + ':' + r.cards.map((c) => c.key).join(','))
  const rows = [row('continue', 'a', 'b'), row('popular', 'a', 'c')]

  it('takes a title out of Continue watching only', () => {
    expect(show(withoutTaken(rows, new Set(['a'])))).toEqual(['continue:b', 'popular:a,c'])
  })
  it('the row goes with its last title', () => {
    expect(show(withoutTaken(rows, new Set(['a', 'b'])))).toEqual(['popular:a,c'])
  })
  it('gives the very same list when there is nothing to take out', () => {
    expect(withoutTaken(rows, new Set(['c']))).toBe(rows)
  })
})

describe('spreadOut', () => {
  const row = (id: string, keys: string[], style: RowStyle = RowStyle.POSTER) => new HomeRow(id, id, keys.map((k) => card(k)), style)
  const keysOf = (r: HomeRow) => r.cards.map((c) => c.key)
  const n = (p: string, count: number) => Array.from({ length: count }, (_, i) => p + i)

  it('moves a title already in view in an earlier row back past the first tiles of a later one', () => {
    const a = row('a', ['x', ...n('a', 9)])
    const b = row('b', ['x', ...n('b', 9)])
    const out = spreadOut([a, b], 4)
    expect(keysOf(out[0])).toEqual(keysOf(a))
    expect(keysOf(out[1])).toEqual(['b0', 'b1', 'b2', 'b3', 'x', 'b4', 'b5', 'b6', 'b7', 'b8'])
  })

  it('leaves rows without repeats, Continue watching, My List and the Top 10s as they are', () => {
    const top = row('top10-films', ['x', 'y'], RowStyle.TOP)
    const mine = row('mylist', ['x', 'y'])
    const wide = row('continue', ['x'], RowStyle.WIDE)
    const lone = row('b', ['q', 'r'])
    const out = spreadOut([top, mine, wide, lone], 2)
    expect(out.map(keysOf)).toEqual([['x', 'y'], ['x', 'y'], ['x'], ['q', 'r']])
  })

  it('counts only what is in view, not the whole earlier row', () => {
    const a = row('a', n('a', 8))
    const b = row('b', ['a7', 'b0'])
    expect(keysOf(spreadOut([a, b], 4)[1])).toEqual(['a7', 'b0']) // a7 was never in view in row a
    expect(ROW_IN_VIEW).toBe(7)
  })
})

describe('Taste', () => {
  const zeros = (n: number) => new Array<number>(n).fill(0)
  const taste = (over: { genre?: Record<string, number>; part?: Record<string, number>; era?: [number, number] | null; service?: Record<string, number> } = {}) => {
    const genre = zeros(Genre.entries.length)
    for (const [k, v] of Object.entries(over.genre ?? {})) genre[Genre.entries.findIndex((g) => g.name === k)] = f32(v)
    let part: number[] | null = null
    if (over.part) {
      part = zeros(Genre.entries.length)
      for (const [k, v] of Object.entries(over.part)) part[Genre.entries.findIndex((g) => g.name === k)] = v
    }
    const service = zeros(Service.entries.length)
    for (const [k, v] of Object.entries(over.service ?? {})) service[Service.entries.findIndex((s) => s.name === k)] = f32(v)
    return new Taste(genre, service, new Set(), new Set(), [], [], 0, over.era ?? null, [null, part, null, null], [])
  }

  it('scores a title by its genres, shared out over how many it has', () => {
    const t = taste({ genre: { ACTION: 0.8, COMEDY: 0.4 } })
    expect(t.genreScore(Genre.ACTION.bit)).toBe(f32(0.8))
    expect(t.genreScore(maskOr(Genre.ACTION.bit, Genre.COMEDY.bit))).toBe(f32(f32(f32(0.8) + f32(0.4)) / f32(Math.sqrt(2))))
    expect(t.genreScore(0)).toBe(0)
  })

  it('leans towards what is watched at this part of the week when it is known', () => {
    const t = taste({ genre: { ACTION: 1 }, part: { ACTION: -1 } })
    expect(t.genreScore(Genre.ACTION.bit, 0)).toBe(1) // nothing known for part 0
    expect(t.genreScore(Genre.ACTION.bit, 1)).toBe(f32(f32(f32(0.7) * 1) + f32(f32(0.3) * -1)))
    expect(t.genreScore(Genre.ACTION.bit, -1)).toBe(1)
    expect(t.genreScore(Genre.ACTION.bit, 9)).toBe(1)
  })

  it('takes the best streaming service of a title', () => {
    const t = taste({ service: { NETFLIX: 0.2, DISNEY: 0.9 } })
    expect(t.serviceScore(maskOr(Service.NETFLIX.bit, Service.DISNEY.bit))).toBe(f32(0.9))
    expect(t.serviceScore(Service.HBO.bit)).toBe(0)
  })

  it('is neutral on the era without enough to tell, and peaks at the years watched', () => {
    expect(taste().eraScore(2000)).toBe(0)
    const t = taste({ era: [2010, 8] })
    expect(t.eraScore(null)).toBe(0)
    expect(t.eraScore(2010)).toBe(1)
    expect(t.eraScore(2018)).toBeCloseTo(Math.exp(-0.5) * 2 - 1, 5)
    expect(t.eraScore(1950)).toBeLessThan(-0.99)
    expect(t.eraScore(1950)).toBeGreaterThanOrEqual(-1)
  })

  it('has a history when something was watched or liked', () => {
    expect(taste().hasHistory).toBe(false)
    expect(new Taste([], [], new Set(['a']), new Set()).hasHistory).toBe(true)
    expect(new Taste([], [], new Set(), new Set(), [new Seed(card('a'), 1, true)]).hasHistory).toBe(true)
  })
})

/** The catalog as far as the recommender asks for it: a list of cards and the filters of a TitleQuery. */
function fakeCatalog(all: Card[], services: Service[] = []) {
  const asked: string[] = []
  const matches = (q: TitleQuery, c: Card) =>
    (q.kind === null || c.kind === q.kind) && maskAnd(c.genres, q.genresAll) === q.genresAll &&
    (q.genresAny === 0 || maskHas(c.genres, q.genresAny)) && (q.genresNone === 0 || !maskHas(c.genres, q.genresNone) || maskHas(q.genresAll, q.genresNone)) &&
    (q.services === 0 || maskHas(c.services, q.services)) && (q.flags === 0 || maskHas(c.flags, q.flags)) &&
    (q.year === null || c.year === q.year) && (q.minYear === null || (c.year !== null && c.year >= q.minYear)) && c.rating >= q.minRating
  const catalog = {
    cards: async (q: TitleQuery) => {
      asked.push(q.sort.name)
      return sortedByDescending(all.filter((c) => matches(q, c)), (c) => c.rating).slice(q.offset, q.offset + q.limit)
    },
    byKeys: async (keys: readonly string[]) => new Map(all.filter((c) => keys.indexOf(c.key) >= 0).map((c) => [c.key, c] as [string, Card])),
    listed: async (keys: readonly string[]) => new Map(all.filter((c) => keys.indexOf(c.key) >= 0).map((c) => [c.key, c] as [string, Card])),
    services: async () => services,
  } as unknown as Catalog
  return { catalog, asked }
}

function fakeLibrary(taste: Taste, hidden: string[] = [], mine: Card[] = [], progress: ProgressEntity[] = []) {
  return {
    taste: async () => taste,
    continueWatching: async () => [] as Card[],
    myList: async () => mine,
    hidden: async () => new Set(hidden),
    progressOf: async (key: string) => progress.filter((p) => p.titleKey === key),
  } as unknown as Library
}

/** [known]: the film series stored per film (null: stands alone); [tmdb]: what `collection` finds for the others. */
function fakeTrends(trend: string[] = [], rec: Record<string, string[]> = {}, known: Record<string, FilmSeries | null> = {}, tmdb: Record<string, FilmSeries> = {}, askedFor: string[] = []) {
  return {
    keys: async (id: string) => (id === 'trend' ? trend : []),
    knownRecommendations: async (k: string) => rec[k] ?? [],
    recommendations: async (k: string) => rec[k] ?? [],
    knownCollections: async (keys: readonly string[]) => new Map(keys.filter((k) => k in known).map((k) => [k, known[k]] as [string, FilmSeries | null])),
    collection: async (k: string) => {
      askedFor.push(k)
      return k in known ? known[k] : tmdb[k] ?? null
    },
    knownLooks: async () => new Map(),
  } as unknown as Trends
}

const noCalendar = { list: async () => [] } as unknown as EpisodeCalendar

const emptyTaste = () => new Taste(new Array<number>(Genre.entries.length).fill(0), new Array<number>(Service.entries.length).fill(0), new Set(), new Set())

/** A Wednesday in June at 10:00: no season row, no late-night or weekend nudge. */
const WEDNESDAY = new Date(2026, 5, 17, 10, 0)

const ids = (rows: HomeRow[]) => rows.map((r) => r.id)

describe('Recommender.home', () => {
  const films = Array.from({ length: 12 }, (_, i) => card(`m:t${i}`, { genres: Genre.ACTION.bit, rating: 8 - i / 10, year: 2026 }))
  const series = Array.from({ length: 12 }, (_, i) => card(`s:t${i}`, { kind: KIND_SERIES, genres: Genre.DRAMA.bit, rating: 8 - i / 10, year: 2026 }))

  it('builds the general rows for a new profile: no recommendations, no repeats of a row id', async () => {
    const { catalog } = fakeCatalog([...films, ...series])
    const trend = [...films.slice(0, 6), ...series.slice(0, 6)].map((c) => c.key)
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends(trend), noCalendar, new Scope(), () => [])
    const rows = await r.home(null, 0, false, WEDNESDAY)
    const got = ids(rows)
    expect(got).not.toContain('foryou')
    expect(got).toContain('top10-films')
    expect(got).toContain('top10-series')
    expect(got).toContain('new-movies')
    expect(got).toContain('new-series')
    expect(got).toContain('genre-ACTION')
    expect(got).toContain('genre-DRAMA')
    expect(new Set(got).size).toBe(got.length)
    // The top 10s come first and are in TMDB's order.
    expect(got.slice(0, 2)).toEqual(['top10-films', 'top10-series'])
    expect(rows[0].style).toBe(RowStyle.TOP)
    expect(rows[0].cards.map((c) => c.key)).toEqual(films.slice(0, 6).map((c) => c.key))
    // "See all" asks for the same rows, wider.
    expect(rows.find((x) => x.id === 'new-movies')!.more!.limit).toBe(60)
  })

  it('gives the rows from the top while it works, each time the same ones with more below', async () => {
    const { catalog } = fakeCatalog([...films, ...series])
    const trend = [...films.slice(0, 6), ...series.slice(0, 6)].map((c) => c.key)
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends(trend), noCalendar, new Scope(), () => [])
    const seen: HomeRow[][] = []
    const rows = await r.home(null, 0, false, WEDNESDAY, (some) => void seen.push(some))
    expect(seen.length).toBeGreaterThan(1)
    expect(seen[0].length).toBeLessThan(rows.length)
    for (const some of seen) {
      expect(ids(some)).toEqual(ids(rows).slice(0, some.length))
      some.forEach((row, i) => expect(row.cards.map((c) => c.key)).toEqual(rows[i].cards.map((c) => c.key)))
    }
  })

  it('only makes the rows of one kind on the Films and Series pages', async () => {
    const { catalog } = fakeCatalog([...films, ...series])
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends(), noCalendar, new Scope(), () => [])
    const onlyFilms = ids(await r.home(KIND_MOVIE, 0, false, WEDNESDAY))
    expect(onlyFilms).toContain('new-movies')
    expect(onlyFilms).not.toContain('new-series')
    const onlySeries = ids(await r.home(KIND_SERIES, 0, false, WEDNESDAY))
    expect(onlySeries).toContain('new-series')
    expect(onlySeries).not.toContain('new-movies')
    expect(onlySeries).not.toContain('cinema')
  })

  it('shows kids only children\'s titles, and everybody else none of them', async () => {
    const kids = Array.from({ length: 8 }, (_, i) => card(`m:k${i}`, { genres: maskOr(Genre.KIDS.bit, Genre.ANIMATION.bit), year: 2026 }))
    const { catalog } = fakeCatalog([...films, ...kids])
    const trend = [...films, ...kids].map((c) => c.key)
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends(trend), noCalendar, new Scope(), () => [])
    const kidsRows = await r.home(null, 0, true, WEDNESDAY)
    const top = kidsRows.find((x) => x.id === 'top10-films')!
    expect(top.cards.every((c) => maskHas(c.genres, Genre.KIDS.bit))).toBe(true)
    expect(kidsRows.map((x) => x.id)).not.toContain('mylist')
    const grown = await r.home(null, 0, false, WEDNESDAY)
    expect(grown.find((x) => x.id === 'top10-films')!.cards.some((c) => maskHas(c.genres, Genre.KIDS.bit))).toBe(false)
  })

  it('starts the Christmas row with recent films, not with old ones added last week', async () => {
    const now = Math.floor(Date.now() / 1000)
    const old = Array.from({ length: 20 }, (_, i) => card(`m:old${i}`, { flags: Flags.CHRISTMAS, rating: 6, year: 1950 + i, addedTs: now }))
    const recent = Array.from({ length: 8 }, (_, i) => card(`m:new${i}`, { flags: Flags.CHRISTMAS, rating: 6, year: 2025 + (i % 2), addedTs: now - 300 * 86_400 }))
    const { catalog } = fakeCatalog([...films, ...old, ...recent])
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends(), noCalendar, new Scope(), () => [])
    const row = (await r.home(null, 0, false, new Date(2026, 11, 20, 10, 0))).find((x) => x.id === 'kerst')!
    expect(row.cards.slice(0, 8).every((c) => c.key.startsWith('m:new'))).toBe(true)
    expect(row.cards.length).toBe(28)
  })

  it('puts the season row in its season only', async () => {
    const xmas = Array.from({ length: 6 }, (_, i) => card(`m:x${i}`, { flags: Flags.CHRISTMAS, rating: 7 }))
    const { catalog } = fakeCatalog([...films, ...xmas])
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends(), noCalendar, new Scope(), () => [])
    expect(ids(await r.home(null, 0, false, new Date(2026, 11, 20, 10, 0)))).toContain('kerst')
    expect(ids(await r.home(null, 0, false, WEDNESDAY))).not.toContain('kerst')
    // Sinterklaas is for the kids' page.
    expect(ids(await r.home(null, 0, false, new Date(2026, 10, 20, 10, 0)))).not.toContain('sint')
  })

  it('recommends what the liked titles point to, never what was already watched or thumbed down', async () => {
    const pool = Array.from({ length: 20 }, (_, i) => card(`m:t${i}`, { genres: i < 10 ? Genre.ACTION.bit : Genre.COMEDY.bit, rating: 7, year: 2026 }))
    const genre = new Array<number>(Genre.entries.length).fill(0)
    genre[Genre.ACTION.ordinal] = 0.8
    const seed = new Seed(pool[0], 1.2, true)
    const taste = new Taste(genre, new Array<number>(Service.entries.length).fill(0), new Set(['m:t0', 'm:t1']), new Set(['m:t2']), [seed])
    const { catalog } = fakeCatalog(pool)
    const trends = fakeTrends([], { 'm:t0': ['m:t3', 'm:t4', 'm:t12', 'm:t1', 'm:t2'] })
    const r = new Recommender(catalog, fakeLibrary(taste), trends, noCalendar, new Scope(), () => [])
    const rows = await r.home(null, 0, false, WEDNESDAY)
    const foryou = rows.find((x) => x.id === 'foryou')!
    const keys = foryou.cards.map((c) => c.key)
    expect(keys.length).toBeGreaterThanOrEqual(6)
    expect(keys).not.toContain('m:t0')
    expect(keys).not.toContain('m:t1')
    expect(keys).not.toContain('m:t2')
    // What the favourite points to, and what fits the taste, ahead of the rest.
    expect(keys.slice(0, 3)).toContain('m:t3')
    for (const row of rows.filter((x) => x.id.indexOf('genre-') === 0)) expect(row.cards.some((c) => c.key === 'm:t2')).toBe(false)
  })

  it('orders the genre rows by taste, liked first', async () => {
    const pool = [
      ...Array.from({ length: 6 }, (_, i) => card(`m:h${i}`, { genres: Genre.HORROR.bit, rating: 7, year: 2026 })),
      ...Array.from({ length: 6 }, (_, i) => card(`m:a${i}`, { genres: Genre.ACTION.bit, rating: 7, year: 2026 })),
    ]
    const genre = new Array<number>(Genre.entries.length).fill(0)
    genre[Genre.HORROR.ordinal] = 1
    const taste = new Taste(genre, new Array<number>(Service.entries.length).fill(0), new Set(), new Set())
    const { catalog } = fakeCatalog(pool)
    const rows = ids(await new Recommender(catalog, fakeLibrary(taste), fakeTrends(), noCalendar, new Scope(), () => []).home(null, 0, false, WEDNESDAY))
    expect(rows.indexOf('genre-HORROR')).toBeGreaterThanOrEqual(0)
    expect(rows.indexOf('genre-HORROR')).toBeLessThan(rows.indexOf('genre-ACTION'))
  })
})

describe('Recommender.similar', () => {
  const pool = [
    card('m:seed', { genres: maskOr(Genre.ACTION.bit, Genre.SCIFI.bit), year: 2020 }),
    card('m:a', { genres: maskOr(Genre.ACTION.bit, Genre.SCIFI.bit), year: 2021, rating: 7 }),
    card('m:b', { genres: Genre.ACTION.bit, year: 1982, rating: 9 }),
    card('m:c', { genres: Genre.DRAMA.bit, year: 2020, rating: 9 }),
    card('m:d', { genres: maskOr(Genre.ACTION.bit, Genre.SCIFI.bit), year: 2019, rating: 6 }),
    card('m:kid', { genres: maskOr(Genre.ACTION.bit, Genre.KIDS.bit), year: 2020, rating: 8 }),
  ]

  it("tops up TMDB's list with titles sharing the most genres, from the same era, never the seed itself", async () => {
    const { catalog } = fakeCatalog(pool)
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends([], { 'm:seed': ['m:c'] }), noCalendar, new Scope(), () => [])
    const got = (await r.similar(pool[0])).map((c) => c.key)
    expect(got[0]).toBe('m:c') // TMDB's own pick stays first
    expect(sorted(got.slice(1, 3))).toEqual(['m:a', 'm:d'])
    expect(got).not.toContain('m:seed')
    expect(got).not.toContain('m:kid') // children's titles only next to a children's title
    expect(got.indexOf('m:b')).toBeGreaterThan(got.indexOf('m:d'))
  })

  it('leaves out what was already seen or thumbed down', async () => {
    const { catalog } = fakeCatalog(pool)
    const r = new Recommender(catalog, fakeLibrary(emptyTaste(), ['m:a']), fakeTrends([], { 'm:seed': ['m:a', 'm:c'] }), noCalendar, new Scope(), () => [])
    const got = (await r.similar(pool[0])).map((c) => c.key)
    expect(got).not.toContain('m:a')
    expect(got).toContain('m:c')
  })

  it("uses only TMDB's list when it has twelve or more that are here", async () => {
    const many = Array.from({ length: 14 }, (_, i) => card(`m:r${i}`, { genres: Genre.DRAMA.bit }))
    const { catalog, asked } = fakeCatalog([pool[0], ...many])
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends([], { 'm:seed': many.map((c) => c.key) }), noCalendar, new Scope(), () => [])
    expect((await r.similar(pool[0])).length).toBe(14)
    expect(asked).toEqual([])
  })

  it('has nothing of its own to offer for a title without genres', async () => {
    const { catalog } = fakeCatalog(pool)
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends(), noCalendar, new Scope(), () => [])
    expect(await r.similar(card('m:none', { genres: 0 }))).toEqual([])
  })
})

// Kotlin has no test for the film series rows (2.32.0): these check the rules of its comments.
describe('Recommender film series', () => {
  const zeros = (n: number) => new Array<number>(n).fill(0)
  const watchedTaste = (watched: string[], disliked: string[] = [], lately: string[] = watched) =>
    new Taste(zeros(Genre.entries.length), zeros(Service.entries.length), new Set(watched), new Set(disliked), [], [], 0, null, undefined, [], new Set(lately))
  // Two film series and a film that stands alone; parts in order of release.
  const potter = new FilmSeries(1241, 'Harry Potter Collection', ['m:t1', 'm:t2', 'm:t3', 'm:t99'])
  const wick = new FilmSeries(404609, 'John Wick Collection', ['m:t10', 'm:t11'])
  const films = [...['m:t1', 'm:t2', 'm:t3', 'm:t10', 'm:t11', 'm:t20'].map((k) => card(k, { genres: Genre.ACTION.bit, year: 2026 })),
    ...Array.from({ length: 12 }, (_, i) => card(`m:t7${i}`, { genres: Genre.ACTION.bit, year: 2026 }))]
  const known = { 'm:t1': potter, 'm:t2': potter, 'm:t3': potter, 'm:t10': wick, 'm:t11': wick, 'm:t20': null }

  it('makes one row per series you are in the middle of, in order of release, the last watched series first', async () => {
    const { catalog } = fakeCatalog(films)
    const r = new Recommender(catalog, fakeLibrary(watchedTaste(['m:t10', 'm:t1', 'm:t20'])), fakeTrends([], {}, known), noCalendar, new Scope(), () => [])
    const rows = await r.home(null, 0, false, WEDNESDAY)
    const series = rows.filter((x) => x.id.startsWith(FILM_SERIES))
    expect(series.map((x) => x.id)).toEqual(['col-404609', 'col-1241'])
    expect(series[0].title).toBe('John Wick Collection')
    expect(series[0].style).toBe(RowStyle.POSTER)
    // A part this line does not have (m:t99) is left out; the order of release stays, though m:t1 was in view above.
    expect(series[1].cards.map((c) => c.key)).toEqual(['m:t1', 'm:t2', 'm:t3'])
    // Further down, after the best of the year: the high place is for the row with all film series.
    expect(ids(rows).indexOf('col-404609')).toBeGreaterThan(ids(rows).indexOf('year'))
  })

  it('starts at the film you are at, with the ones before it to its left', async () => {
    const { catalog } = fakeCatalog(films)
    const of = (key: string, finished: boolean) => ({ contentId: ContentIds.movie(key), titleKey: key, positionMs: 60_000, finished }) as ProgressEntity
    const row = async (...p: ProgressEntity[]) =>
      (await new Recommender(catalog, fakeLibrary(watchedTaste(['m:t1']), [], [], p), fakeTrends([], {}, known), noCalendar, new Scope(), () => []).home(null, 0, false, WEDNESDAY)).find((x) => x.id === 'col-1241')!
    expect((await row(of('m:t1', true))).start).toBe(1)
    expect((await row(of('m:t1', true), of('m:t3', false))).start).toBe(2)
    expect((await row()).start).toBe(0)
  })

  it('a film seen long ago no longer keeps its series on the page', async () => {
    const { catalog } = fakeCatalog(films)
    const r = new Recommender(catalog, fakeLibrary(watchedTaste(['m:t10', 'm:t1'], [], ['m:t1'])), fakeTrends([], {}, known), noCalendar, new Scope(), () => [])
    expect(ids(await r.home(null, 0, false, WEDNESDAY)).filter((x) => x.startsWith(FILM_SERIES))).toEqual(['col-1241'])
  })

  it('has all film series in one row high up: the one you are busy with, then the others, those seen whole last', async () => {
    const all = Array.from({ length: 5 }, (_, i) => ({ id: 100 + i, name: `S${i}`, keys: [`m:t7${2 * i}`, `m:t7${2 * i + 1}`] }))
    const { catalog } = fakeCatalog(films)
    const taste = watchedTaste(['m:t70', 'm:t71', 'm:t78'], [], ['m:t78'])
    const r = new Recommender(catalog, fakeLibrary(taste), fakeTrends(), noCalendar, new Scope(), () => all as never)
    const rows = await r.home(null, 0, false, WEDNESDAY)
    const tiles = rows.find((x) => x.id === SERIES_ROW)!.cards.map((c) => c.title)
    expect(tiles.length).toBe(5)
    expect(tiles[0]).toBe('S4')
    expect(tiles[4]).toBe('S0')
    expect(ids(rows).indexOf(SERIES_ROW)).toBeLessThan(ids(rows).indexOf('new-movies'))
  })

  it('has what TMDB splits in two as one series: in its row, on its page and at a film', async () => {
    const split = new FilmSeries(200, 'Games Prequel Collection', ['m:t3', 'm:t99'])
    const all = [{ id: 100, name: 'Games Collection', keys: ['m:t1', 'm:t2', 'm:t3'] }]
    const { catalog } = fakeCatalog(films)
    const r = new Recommender(catalog, fakeLibrary(watchedTaste(['m:t3'])), fakeTrends([], {}, { 'm:t3': split }), noCalendar, new Scope(), () => all as never)
    const row = (await r.home(null, 0, false, WEDNESDAY)).find((x) => x.id === 'col-100')!
    expect(row.title).toBe('Games Collection')
    expect(row.cards.map((c) => c.key)).toEqual(['m:t1', 'm:t2', 'm:t3'])
    expect((await r.seriesFilms(100))[1].map((c) => c.key)).toEqual(['m:t1', 'm:t2', 'm:t3'])
    const [name, others] = (await r.filmSeries('m:t3'))!
    expect(name).toBe('Games Collection')
    expect(others.map((c) => c.key)).toEqual(['m:t1', 'm:t2'])
  })

  it('leaves out a series seen whole, with fewer than two parts here, without a name, and thumbed-down parts', async () => {
    const lone = new FilmSeries(7, 'One Here', ['m:t20', 'm:t98'])
    const nameless = new FilmSeries(8, ' ', ['m:t70', 'm:t71'])
    const { catalog } = fakeCatalog(films)
    const trends = fakeTrends([], {}, { ...known, 'm:t20': lone, 'm:t70': nameless })
    const r = new Recommender(catalog, fakeLibrary(watchedTaste(['m:t10', 'm:t11', 'm:t20', 'm:t70', 'm:t1'], ['m:t3'])), trends, noCalendar, new Scope(), () => [])
    const series = (await r.home(null, 0, false, WEDNESDAY)).filter((x) => x.id.startsWith(FILM_SERIES))
    expect(series.map((x) => x.id)).toEqual(['col-1241'])
    expect(series[0].cards.map((c) => c.key)).toEqual(['m:t1', 'm:t2'])
  })

  it('shows at most three, and none inside a service, on the kids tab or on the Series tab', async () => {
    const many = Array.from({ length: 5 }, (_, i) => new FilmSeries(100 + i, `S${i}`, [`m:t7${2 * i}`, `m:t7${2 * i + 1}`]))
    const k: Record<string, FilmSeries> = {}
    many.forEach((x) => { k[x.keys[0]] = x })
    const { catalog } = fakeCatalog(films)
    const r = new Recommender(catalog, fakeLibrary(watchedTaste(many.map((x) => x.keys[0]))), fakeTrends([], {}, k), noCalendar, new Scope(), () => [])
    expect(ids(await r.home(null, 0, false, WEDNESDAY)).filter((x) => x.startsWith(FILM_SERIES))).toEqual(['col-100', 'col-101', 'col-102'])
    expect(ids(await r.home(KIND_MOVIE, 0, false, WEDNESDAY)).filter((x) => x.startsWith(FILM_SERIES)).length).toBe(3)
    expect(ids(await r.home(KIND_SERIES, 0, false, WEDNESDAY)).filter((x) => x.startsWith(FILM_SERIES))).toEqual([])
    expect(ids(await r.home(null, Service.NETFLIX.bit, false, WEDNESDAY)).filter((x) => x.startsWith(FILM_SERIES))).toEqual([])
    expect(ids(await r.home(null, 0, true, WEDNESDAY)).filter((x) => x.startsWith(FILM_SERIES))).toEqual([])
  })

  it('asks TMDB afterwards about at most eight watched films it was not asked about, films with a TMDB number only', async () => {
    const watched = ['s:t5', 'm:n:no id:2000', ...Array.from({ length: 10 }, (_, i) => `m:t7${i}`), 'm:t1']
    const asked: string[] = []
    const scope = new Scope()
    const { catalog } = fakeCatalog(films)
    const r = new Recommender(catalog, fakeLibrary(watchedTaste(watched)), fakeTrends([], {}, { 'm:t1': potter }, {}, asked), noCalendar, scope, () => [])
    const rows = await r.home(null, 0, false, WEDNESDAY)
    // Nothing waits for TMDB: the row comes from what was stored.
    expect(ids(rows).filter((x) => x.startsWith(FILM_SERIES))).toEqual(['col-1241'])
    await new Promise((res) => setTimeout(res, 50))
    expect(asked).toEqual(watched.slice(2, 10))
  })

  it("gives a film's page the other parts of its series, and nothing for a film alone", async () => {
    const { catalog } = fakeCatalog(films)
    const r = new Recommender(catalog, fakeLibrary(emptyTaste()), fakeTrends([], {}, known, { 'm:t50': new FilmSeries(9, '', ['m:t50', 'm:t1']) }), noCalendar, new Scope(), () => [])
    const got = await r.filmSeries('m:t2')
    expect(got![0]).toBe('Harry Potter Collection')
    expect(got![1].map((c) => c.key)).toEqual(['m:t1', 'm:t3'])
    expect(await r.filmSeries('m:t20')).toBeNull()
    expect(await r.filmSeries('m:t50')).toBeNull() // no name
    expect(await r.filmSeries('m:nothing')).toBeNull()
  })
})
