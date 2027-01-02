/** How recently a title came out, whenever the provider added it: 1 for this year, about a third after four years. */
const released = (c: Card, now: Date): number => (c.year === null ? 0 : f32(Math.exp(-Math.max(now.getFullYear() - c.year, 0) / 4.0)))

/**
 * Decides what the home screen shows and in which order. Signals: what was watched, liked and saved;
 * the time of year; day and hour; what is new, in cinemas and in the provider's top list.
 *
 * Differences from Kotlin: `Dispatchers.Default` is gone (a [TimeSlicer] gives the screen a turn between
 * rows); a `LocalDateTime` is a `Date` read on its own clock (`getHours`, `getDay`, as in Ranking's `daypart`);
 * `CoroutineScope` is [Scope]; Float arithmetic is rounded with `f32` at every step Kotlin does it in Float;
 * `Genre.title()` and `Mix.title()` are `genreTitle` and `mixTitle`. Kotlin's two `filmSeries` (an overload: the
 * private one for the home rows, the public one for a film's page) are `filmSeriesRows` and `filmSeries`.
 */
import { genreTitle, mixTitle, plural, t, type StringKey } from '../ui/Texts'
import { Flags, Genre, Mix, Service } from '../core/Taxonomy'
import { KEnum, f32, maskAnd, maskHas, maskOr } from '../core/Kt'
import { Scope, TimeSlicer, orNull } from '../kit/scope'
import { distinct, distinctBy, partition, sortedBy, sortedByDescending } from '../kit/collections'
import { isBlank } from '../kit/strings'
import { KIND_MOVIE, KIND_SERIES } from './db/Entities'
import { Card, Sort, TitleQuery, type Catalog } from './Catalog'
import { javaStringHash, type Library, type Taste } from './Library'
import { daypart, neighbours, quality, spread } from './Ranking'
import { FilmSeries, type Trends } from './Trends'
import { Wanted } from './Wanted'
import { Watching } from './Watching'
import { SeriesList, type KnownSeries, type SeriesPlace } from './SeriesList'
import { EpisodeDates, episodeCard, today, type EpisodeCalendar } from './EpisodeDates'

export class RowStyle extends KEnum<'POSTER' | 'WIDE' | 'SERVICES' | 'TOP'> {
  static readonly entries: RowStyle[] = []
  private constructor(name: 'POSTER' | 'WIDE' | 'SERVICES' | 'TOP') {
    super(name, RowStyle.entries.length)
    RowStyle.entries.push(this)
  }
  static readonly POSTER = new RowStyle('POSTER')
  static readonly WIDE = new RowStyle('WIDE')
  static readonly SERVICES = new RowStyle('SERVICES')
  static readonly TOP = new RowStyle('TOP')
}

/** How the id of a film series row starts ("col-1241"). */
export const FILM_SERIES = 'col-'

/** The row with a tile for every film series, and how many tiles it has at most. */
export const SERIES_ROW = 'filmseries'
const SERIES_TILES = 60
const CALENDAR_TILES = 20

/** The row with the next episode of each of your series; its last tile opens the whole calendar. */
export const CALENDAR_ROW = 'calendar'

/** About this many tiles of a row are on screen before you scroll it. */
export const ROW_IN_VIEW = 7

/** After the first few, a page that is still being made gets its rows this many at a time. */
const EARLY_ROWS = 4

/**
 * A film in Action, Adventure and Sci-Fi wins all three rows on the same score, so it led three rows in a
 * row. It stays in every row it belongs to, but a title already in view in an earlier row moves back past
 * the first [ROW_IN_VIEW] tiles of the later ones. Continue watching, My List, the Top 10s and film series
 * keep their own order: there the place means something.
 */
export function spreadOut(rows: readonly HomeRow[], inView: number = ROW_IN_VIEW): HomeRow[] {
  const shown = new Set<string>()
  return rows.map((r) => {
    const fixed = r.style !== RowStyle.POSTER || r.id === 'mylist' || r.id === SERIES_ROW || r.id.startsWith(FILM_SERIES)
    let out = r
    if (!fixed) {
      const [seen, fresh] = partition(r.cards, (c) => shown.has(c.key))
      if (seen.length > 0) out = r.copy({ cards: [...fresh.slice(0, inView), ...seen, ...fresh.slice(inView)] })
    }
    out.cards.slice(0, inView).forEach((c) => shown.add(c.key))
    return out
  })
}

export class HomeRow {
  constructor(
    readonly id: string,
    readonly title: string,
    readonly cards: readonly Card[],
    readonly style: RowStyle = RowStyle.POSTER,
    readonly services: readonly Service[] = [],
    /** Opens the full grid for this row ("See all"). */
    readonly more: TitleQuery | null = null,
    /** A few words on the tile at the end ("3 this week"). */
    readonly note: string | null = null,
    /** The tile the row starts at, with the ones before it to its left: where you are in a film series. */
    readonly start: number = 0,
  ) {}

  copy(c: Partial<{ id: string; title: string; cards: readonly Card[]; style: RowStyle; services: readonly Service[]; more: TitleQuery | null; note: string | null; start: number }>): HomeRow {
    return new HomeRow(c.id ?? this.id, c.title ?? this.title, c.cards ?? this.cards, c.style ?? this.style, c.services ?? this.services, c.more !== undefined ? c.more : this.more, c.note !== undefined ? c.note : this.note, c.start ?? this.start)
  }
}

/** The rows without the titles just taken out of "Continue watching"; the very same list when none of them is in it. */
export function withoutTaken(rows: HomeRow[], taken: ReadonlySet<string>): HomeRow[] {
  if (!rows.some((r) => r.id === 'continue' && r.cards.some((c) => taken.has(c.key)))) return rows
  return rows
    .map((r) => (r.id === 'continue' ? r.copy({ cards: r.cards.filter((c) => !taken.has(c.key)) }) : r))
    .filter((r) => r.id !== 'continue' || r.cards.length > 0)
}

interface Season {
  id: string
  title: StringKey
  /** [month, day], counted from 1 as `MonthDay.of` does. */
  from: readonly [number, number]
  to: readonly [number, number]
  query: TitleQuery
  kidsOnly: boolean
  /** The latest releases first: the provider's date says when it was added, which for a Christmas film of 1994 may be last week. */
  recent: boolean
}

const season = (id: string, title: StringKey, from: [number, number], to: [number, number], query: TitleQuery, kidsOnly: boolean = false, recent: boolean = false): Season =>
  ({ id, title, from, to, query, kidsOnly, recent })

const seasons: Season[] = [
  season('sint', 'row_sinterklaas', [11, 8], [12, 5], new TitleQuery({ flags: Flags.SINTERKLAAS }), true),
  season('kerst', 'row_christmas', [11, 15], [12, 31], new TitleQuery({ flags: Flags.CHRISTMAS, sort: Sort.YEAR }), false, true),
  season('oudnieuw', 'row_new_year_eve', [12, 27], [12, 31], new TitleQuery({ genresAll: Genre.COMEDY.bit, sort: Sort.RATING, minRating: 6.5 })),
  season('nieuwjaar', 'row_new_year', [1, 1], [1, 7], new TitleQuery({ genresAny: maskOr(Genre.COMEDY.bit, Genre.FAMILY.bit), sort: Sort.RATING, minRating: 7.0 })),
  season('valentijn', 'row_valentine', [2, 7], [2, 15], new TitleQuery({ genresAll: Genre.ROMANCE.bit, sort: Sort.RATING, minRating: 6.0 })),
  season('mei', 'row_remembrance', [4, 27], [5, 5], new TitleQuery({ genresAny: maskOr(Genre.WAR.bit, Genre.HISTORY.bit), sort: Sort.RATING, minRating: 6.5 })),
  season('zomer', 'row_summer', [7, 1], [8, 31], new TitleQuery({ kind: KIND_MOVIE, genresAny: maskOr(Genre.ADVENTURE.bit, Genre.COMEDY.bit), sort: Sort.RATING, minRating: 6.8 })),
  season('halloween', 'row_halloween', [10, 15], [11, 1], new TitleQuery({ genresAll: Genre.HORROR.bit, sort: Sort.RATING, minRating: 5.5 })),
]

const genrePrior = new Map<Genre, number>([
  [Genre.ACTION, f32(0.55)], [Genre.COMEDY, f32(0.55)], [Genre.THRILLER, f32(0.5)], [Genre.DRAMA, f32(0.45)], [Genre.CRIME, f32(0.45)],
  [Genre.FAMILY, f32(0.4)], [Genre.SCIFI, f32(0.4)], [Genre.DOCUMENTARY, f32(0.35)], [Genre.ADVENTURE, f32(0.35)], [Genre.ROMANCE, f32(0.3)],
  [Genre.FANTASY, f32(0.3)], [Genre.KIDS, f32(0.3)], [Genre.HORROR, f32(0.25)], [Genre.REALITY, f32(0.25)], [Genre.ANIMATION, f32(0.2)],
  [Genre.MYSTERY, f32(0.2)], [Genre.HISTORY, f32(0.15)], [Genre.WAR, f32(0.15)], [Genre.MUSIC, f32(0.1)], [Genre.ANIME, f32(0.1)],
  [Genre.WESTERN, f32(0.05)], [Genre.SPORT, f32(0.05)],
])

/** Everything a title is scored against: the profile's taste, what its favourites point to, and the moment. */
interface Ctx {
  taste: Taste
  near: Map<string, number>
  part: number
  now: Date
}

/** `LocalDateTime.dayOfYear`: 1 for the 1st of January. */
function dayOfYear(d: Date): number {
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86_400_000)
}

/** `java.lang.Long.bitCount` of a mask (never negative, below 2^53). */
function bitCount(mask: number): number {
  let n = 0
  let v = mask
  while (v > 0) {
    n += v % 2
    v = Math.floor(v / 2)
  }
  return n
}

export class Recommender {
  /** This week's trending titles and their position, refreshed whenever the home rows are built. */
  private hot = new Map<string, number>()

  constructor(
    private readonly catalog: Catalog,
    private readonly library: Library,
    private readonly trends: Trends,
    private readonly calendar: EpisodeCalendar,
    private readonly scope: Scope,
    /** The film series the app knows by itself, best known first. */
    private readonly knownSeries: () => KnownSeries[],
  ) {}

  /**
   * What the titles this profile liked point to ([neighbours]), from TMDB's lists as far as they are stored;
   * the lists still missing are fetched afterwards, for the next time the rows are built.
   */
  private async near(taste: Taste): Promise<Map<string, number>> {
    const lists: Array<[number, string[]]> = []
    const missing: string[] = []
    for (const s of taste.seeds.slice(0, 14)) {
      const keys = await this.trends.knownRecommendations(s.card.key)
      if (keys.length === 0) missing.push(s.card.key)
      else lists.push([s.weight, keys.slice(0, 40)])
    }
    for (const [key, w] of sortedBy(taste.dropped, (d) => d[1]).slice(0, 10)) {
      lists.push([f32(w * f32(0.7)), (await this.trends.knownRecommendations(key)).slice(0, 25)])
    }
    if (missing.length > 0) {
      this.scope.launch(async () => {
        for (const key of missing.slice(0, 6)) {
          await Watching.awaitIdle()
          await orNull(() => this.trends.recommendations(key))
        }
      })
    }
    return neighbours(lists)
  }

  /** What people watch now, for the search page before anything was asked: this week's list, or what the provider calls popular. */
  async popular(services: number, kids: boolean, limit: number = 20): Promise<Card[]> {
    const keys = (await this.trends.keys('trend')).slice(0, 400)
    const cards = await this.catalog.listed(keys)
    const hot = keys
      .map((k) => cards.get(k))
      .filter((it): it is Card => it !== undefined && (services === 0 || maskHas(it.services, services)) && maskHas(it.genres, Genre.KIDS.bit) === kids)
    if (hot.length >= 5) return hot.slice(0, limit)
    return this.catalog.cards(new TitleQuery({ services, genresAll: kids ? Genre.KIDS.bit : 0, sort: Sort.TOP, dutchFirst: false, limit }))
  }

  /** A picture for each of these genres ([Genre.bit], [Mix.bits]): of what is popular now, else the best there is of it. */
  async genreArt(bits: readonly number[], services: number, kids: boolean): Promise<Map<number, string>> {
    const art = genreArt(bits, await this.popular(services, kids, 400))
    const used = new Set(art.values())
    for (const b of bits) {
      if (art.has(b)) continue
      const best = await this.catalog.find(new Wanted({ genres: b, services, kids, sort: Sort.RATING }), 40)
      const card = best.find((it) => it.backdrop !== null && !isBlank(it.backdrop) && !used.has(it.backdrop))
      if (card === undefined) continue
      used.add(card.backdrop!)
      art.set(b, card.backdrop!)
    }
    return art
  }

  /**
   * The film series this profile is in the middle of: a film of it was watched in the last month and another
   * part is still to see. Without that month one film seen long ago kept its row for ever. One row per series, all its films this line has in order of release, most recently watched
   * series first. A film TMDB was not asked about yet is asked afterwards, for the next time the rows are built.
   */
  private async filmSeriesRows(taste: Taste): Promise<HomeRow[]> {
    const films = Array.from(taste.lately).filter((k) => k.startsWith('m:t')).slice(0, 60)
    const known = await this.trends.knownCollections(films)
    const missing = films.filter((k) => !known.has(k))
    if (missing.length > 0) {
      this.scope.launch(async () => {
        for (const key of missing.slice(0, 8)) {
          await Watching.awaitIdle()
          await orNull(() => this.trends.collection(key))
        }
      })
    }
    const asked = films.map((k) => known.get(k) ?? null).filter((x): x is FilmSeries => x !== null && !isBlank(x.name))
    const series = distinctBy(await Promise.all(asked.map((x) => this.whole(x))), (x) => x.id)
    const cards = await this.catalog.listed(distinct(series.flatMap((x) => x.keys)))
    const out: HomeRow[] = []
    for (const x of series) {
      const parts = x.keys.map((k) => cards.get(k)).filter((c): c is Card => c !== undefined).filter((c) => !taste.disliked.has(c.key))
      if (parts.length >= 2 && parts.some((c) => !taste.watched.has(c.key))) out.push(new HomeRow(FILM_SERIES + x.id, x.name, parts))
    }
    return Promise.all(out.slice(0, 3).map(async (r) => {
      const progress = await Promise.all(r.cards.map((c) => this.library.progressOf(c.key)))
      return r.copy({ start: SeriesList.at(r.cards.map((c) => c.key), progress.flat()) })
    }))
  }

  /** @param kind null = films and series mixed. @param service 0 = everything, else that streaming service only. */
  async home(kind: number | null, service: number, kids: boolean = false, now: Date = new Date(), early: ((rows: HomeRow[]) => Promise<void> | void) | null = null): Promise<HomeRow[]> {
    const catalog = this.catalog
    const library = this.library
    const trends = this.trends
    const taste = await library.taste()
    const x: Ctx = { taste, near: await this.near(taste), part: daypart(now), now }
    // Kids mode: everything is restricted to titles from children's categories; elsewhere those are left out.
    const must = kids ? Genre.KIDS.bit : 0
    const base = new TitleQuery({ kind, services: service, genresAll: must })
    const hub = service !== 0 || kids
    const svcName = Service.of(service)[0]?.label ?? null
    const rows: HomeRow[] = []
    const slicer = new TimeSlicer()
    let given = 0
    // The first row at once, what fills the screen under it, then a few at a time: every time costs a redraw.
    const show = async (): Promise<void> => {
      if (early === null || rows.length - given < (given < 3 ? 1 : EARLY_ROWS)) return
      given = rows.length
      await early(spreadOut(distinctBy(rows, (r) => r.id)))
      // The screen draws them before the next ones are worked out.
      await slicer.rest()
    }
    // Category rows (new, in cinemas, popular, genres) show everything they hold, also what you
    // already saw; only the recommendation rows ("For you", "Because you watched", "More like
    // this") leave that out.
    const add = async (id: string, title: string, q: TitleQuery, style: RowStyle = RowStyle.POSTER, min: number = 5, personal: boolean = false, recent: boolean = false): Promise<void> => {
      if (slicer.due()) await slicer.rest()
      // Personal rows take a wider pool and order it by what this household tends to watch.
      let pool = await catalog.cards(personal ? q.copy({ limit: q.limit * 3 }) : q)
      // The newest releases, and the best of all years: the classics belong there too.
      if (recent) pool = distinctBy([...pool, ...(await catalog.cards(q.copy({ sort: Sort.RATING, dutchFirst: false })))], (c) => c.key)
      const cards = (recent ? sortedByDescending(pool, (c) => f32(this.score(c, x) + f32(released(c, now) * f32(1.4)))) : personal ? this.rank(pool, x) : pool).filter((c) => !taste.disliked.has(c.key)).slice(0, q.limit)
      if (cards.length >= min) rows.push(new HomeRow(id, title, cards, style, [], q.copy({ limit: 60 })))
      await show()
    }

    // Inside a streaming service: only what you were watching from that service.
    if (!kids) {
      const cont = (await library.continueWatching()).filter((c) => (kind === null || c.kind === kind) && (service === 0 || maskHas(c.services, service)))
      if (cont.length > 0) rows.push(new HomeRow('continue', t('row_continue'), cont, RowStyle.WIDE))
      if (!hub && kind !== KIND_MOVIE) {
        const next = await this.episodes()
        if (next !== null) rows.push(next)
      }
    }

    await show()
    // ---- what is hot right now (TMDB), matched against what this line actually has
    const trending = await trends.keys('trend')
    this.hot = new Map(trending.map((k, i) => [k, i] as [string, number]))
    const rankedKeys = async (keys: string[], limit: number, only: number | null = kind, filter: (c: Card) => boolean = () => true): Promise<Card[]> => {
      const cards = await catalog.listed(keys.slice(0, 400))
      const out: Card[] = []
      for (const k of keys) {
        const c = cards.get(k)
        if (c === undefined) continue
        if (!((only === null || c.kind === only) && !taste.disliked.has(c.key) && filter(c))) continue
        if (!(kids ? maskHas(c.genres, Genre.KIDS.bit) : !maskHas(c.genres, Genre.KIDS.bit))) continue
        out.push(c)
        if (out.length >= limit) break
      }
      return out
    }
    const inTop10 = new Set<string>()
    if (trending.length > 0) {
      // Films and series each get their own top 10 (one list on the Films / Series tabs).
      for (const [k, word] of [[KIND_MOVIE, 'films'], [KIND_SERIES, 'series']] as Array<[number, string]>) {
        if (kind !== null && kind !== k) continue
        const top = await rankedKeys(trending, 10, k, (c) => service === 0 || maskHas(c.services, service))
        top.forEach((c) => inTop10.add(c.key))
        if (top.length >= 5) {
          const title = svcName !== null
            ? t(k === KIND_MOVIE ? 'row_top_movies_on' : 'row_top_series_on', top.length, svcName)
            : t(k === KIND_MOVIE ? 'row_top_movies' : 'row_top_series', top.length)
          rows.push(new HomeRow(`top10-${word}`, title, top, RowStyle.TOP))
        }
      }
    }

    await show()
    const foryou = await this.recommended(x, base)
    if (foryou !== null) rows.push(foryou)
    await show()

    // "Because you watched …": the title liked most lately always, two more that change from day to
    // day among the other favourites, so these rows are not the same three for weeks.
    // On the kids page only from children's titles, and only to children's titles.
    const favourites = taste.seeds.filter((s) => !kids || maskHas(s.card.genres, Genre.KIDS.bit)).slice(0, 6)
    const doy = dayOfYear(now)
    const chosen = favourites.length <= 3 ? favourites : [favourites[0], ...[1, 2].map((i) => favourites[1 + ((doy + i) % (favourites.length - 1))])]
    const because: HomeRow[] = []
    for (let i = 0; i < chosen.length; i++) {
      const seed = chosen[i]
      const cards = (await this.similar(seed.card, kind, service)).filter((c) => !taste.watched.has(c.key) && !taste.disliked.has(c.key) && (!kids || maskHas(c.genres, Genre.KIDS.bit)))
      if (cards.length < 6) continue
      because.push(new HomeRow(`because${i}`, t(seed.liked ? 'row_because_liked' : 'row_because', seed.card.title), cards.slice(0, 30)))
    }
    // The first one right under the recommendations; the others further down, between the general rows.
    if (because.length > 0) rows.push(because[0])
    await show()

    // The film series, all in one row. Not inside a streaming service or the kids tab: a series is rarely
    // whole there. One you are in the middle of also has a row with its films, further down.
    if (!hub && kind !== KIND_SERIES) {
      const row = await this.seriesTiles(x)
      if (row !== null) rows.push(row)
    }

    if (!hub) {
      const mine = (await library.myList()).filter((c) => kind === null || c.kind === kind)
      if (mine.length > 0) rows.push(new HomeRow('mylist', t('row_my_list'), mine))
    }

    // Inside a service page: what is new and popular on that service in the Netherlands, per TMDB.
    if (service !== 0) {
      const s = Service.of(service)[0]
      if (s !== undefined) {
        const list = await rankedKeys(await trends.keys(`svc:${s.name}`), 40)
        if (list.length >= 6) rows.push(new HomeRow('svcpop', t('row_new_popular_on', s.label), list))
      }
    }

    const newLabel = svcName !== null ? t('row_new_on', svcName) : t('row_new_added')
    // Films: "new" is simply when it was added, so an older film that just arrived still counts.
    // Series: the provider's date also moves with every extra episode, so there a recent release
    // year is required; otherwise long-running shows would look new forever.
    const recent = now.getFullYear() - 1
    if (kind !== KIND_SERIES) {
      await add('new-movies', kind === null ? (svcName !== null ? t('row_new_movies_on', svcName) : t('row_new_movies')) : newLabel, base.copy({ kind: KIND_MOVIE, limit: 40 }))
    }
    if (kind !== KIND_MOVIE) await add('new-series', t('row_new_series'), base.copy({ kind: KIND_SERIES, minYear: recent, limit: 40 }))

    for (const s of seasons) {
      if (inSeason(now, s) && (kids || !s.kidsOnly)) {
        await add(s.id, t(s.title), s.query.copy({ kind: kind ?? s.query.kind, services: service, genresAll: maskOr(s.query.genresAll, must), limit: 40 }), RowStyle.POSTER, 5, true, s.recent)
      }
    }

    if (!hub && kind === null) {
      const services = await catalog.services()
      if (services.length >= 2) rows.push(new HomeRow('services', t('row_services'), [], RowStyle.SERVICES, services))
    }

    // A general row: not repeated inside a streaming service's own page or the kids tab.
    if (kind !== KIND_SERIES && !hub) {
      await add('cinema', t('row_cinema'), base.copy({ kind: KIND_MOVIE, flags: Flags.CINEMA, minYear: now.getFullYear() - 1, sort: Sort.YEAR, limit: 40 }), RowStyle.POSTER, 4)
    }
    // What people watch this week (TMDB), after what the top 10 rows already show. Without TMDB, the
    // provider's own "Top" / "Trending" categories. Not numbered: neither is a ranking to count down.
    const popularTitle = svcName !== null ? t('row_popular_on', svcName) : t('row_popular')
    const popular = await rankedKeys(trending, 30, kind, (c) => !inTop10.has(c.key) && (service === 0 || maskHas(c.services, service)))
    if (popular.length >= 6) rows.push(new HomeRow('top', popularTitle, popular))
    else await add('top', popularTitle, base.copy({ sort: Sort.TOP, dutchFirst: false, limit: 30 }), RowStyle.POSTER, 6)
    await add('year', t('row_best_of', now.getFullYear()), base.copy({ year: now.getFullYear(), sort: Sort.RATING, minRating: 6.5, limit: 40 }))

    if (!hub && kind !== KIND_SERIES) rows.push(...(await this.filmSeriesRows(taste)))
    rows.push(...because.slice(1))

    if (!hub) {
      const services = sortedByDescending(await catalog.services(), (s) => f32(f32((taste.service[s.ordinal] as number) * 2) - f32(s.ordinal * f32(0.05)))).slice(0, 5)
      for (const s of services) {
        const list = await rankedKeys(await trends.keys(`svc:${s.name}`), 30)
        if (list.length >= 8) rows.push(new HomeRow(`svc-${s.name}`, t('row_new_popular_on', s.label), list))
        else await add(`svc-${s.name}`, t('row_new_on', s.label), base.copy({ services: s.bit, minYear: now.getFullYear() - 1, limit: 30 }), RowStyle.POSTER, 6, true)
      }
    }

    // Genre rows: taste first, nudged by the hour and day of the week.
    const weekendDay = (now.getDay() === 6 || now.getDay() === 0) && now.getHours() >= 7 && now.getHours() <= 17
    const late = now.getHours() >= 21 || now.getHours() < 3
    const appeal = (g: Genre): number => {
      // What this profile watches at this time of the week when that is known; general habits otherwise.
      let s = f32((genrePrior.get(g) ?? 0) + f32(taste.genreScore(g.bit, x.part) * f32(1.2)))
      if (taste.parts[x.part] !== null && taste.parts[x.part] !== undefined) return s
      if (late && (g === Genre.THRILLER || g === Genre.HORROR || g === Genre.CRIME)) s = f32(s + f32(0.2))
      if (weekendDay && (g === Genre.FAMILY || g === Genre.KIDS || g === Genre.ANIMATION)) s = f32(s + f32(0.3))
      return s
    }
    const byAppeal = sortedByDescending(Genre.entries.filter((g) => g !== Genre.SPORT && g !== Genre.KIDS), appeal)
    // Mixes (romantic comedies, crime thrillers): the few that fit this household best, one
    // after every few genre rows, so they read as part of the genres rather than a block apart.
    const mixes = sortedByDescending(Mix.entries, (m) => f32(f32(appeal(m.a) + appeal(m.b)) / 2)).slice(0, 4)
    let nextMix = 0
    for (let i = 0; i < byAppeal.length; i++) {
      const g = byAppeal[i]
      await add(`genre-${g.name}`, genreTitle(g.name), base.copy({ genresAll: maskOr(must, g.bit), limit: 40 }), RowStyle.POSTER, 5, true)
      if (i % 3 === 1 && nextMix < mixes.length) {
        const m = mixes[nextMix++]
        await add(`mix-${m.name}`, mixTitle(m.name), base.copy({ genresAll: maskOr(must, m.bits), limit: 40 }), RowStyle.POSTER, 5, true)
      }
    }
    // Seen to the end a good while ago and liked: the films and series people come back to.
    if (!kids && taste.again.length > 0) {
      const found = await catalog.byKeys(taste.again)
      const cards: Card[] = []
      for (const k of taste.again) {
        const c = found.get(k)
        if (c !== undefined && (kind === null || c.kind === kind) && (service === 0 || maskHas(c.services, service))) cards.push(c)
      }
      if (cards.length >= 4) rows.push(new HomeRow('again', t('row_watch_again'), cards.slice(0, 30)))
    }
    await add('acclaimed', t('row_acclaimed'), base.copy({ sort: Sort.RATING, minRating: 7.8, limit: 40 }))
    if (!kids) await add('genre-SPORT', genreTitle('SPORT'), base.copy({ genresAll: Genre.SPORT.bit, limit: 30 }))
    return spreadOut(distinctBy(rows, (r) => r.id))
  }

  /**
   * One score for every personal row. What says something about this profile: its genres (leaning to what
   * it watches at this time of the week), what its favourites point to, its streaming services, films or
   * series, and the years it watches. What says something about the title: how good it is, how new, and
   * whether people are watching it right now. A small daily shuffle keeps equal titles from standing in
   * the same order for ever.
   */
  private score(c: Card, x: Ctx): number {
    const t = x.taste
    const jitter = f32(f32((((Math.imul(javaStringHash(c.key), 31) + dayOfYear(x.now)) | 0) & 0xff) / 255) * f32(0.2))
    const kind = c.kind === KIND_MOVIE ? t.kind : -t.kind
    let s = f32(f32(t.genreScore(c.genres, x.part) * f32(1.3)) + f32((x.near.get(c.key) ?? 0) * f32(1.8)))
    s = f32(s + f32(t.serviceScore(c.services) * f32(0.35)))
    s = f32(s + f32(kind * f32(0.3)))
    s = f32(s + f32(t.eraScore(c.year) * f32(0.25)))
    s = f32(s + f32(quality(c.rating) * f32(0.8)))
    s = f32(s + f32(this.fresh(c, x.now) * f32(0.6)))
    // Trending this week, more the higher it stands.
    const h = this.hot.get(c.key)
    s = f32(s + (h !== undefined ? f32(f32(0.8) - f32(h / 250)) : 0))
    // In the provider's current top list or in cinemas now: popular at this moment, not all-time.
    s = f32(s + (maskHas(c.flags, Flags.TOP) ? f32(0.4) : 0))
    s = f32(s + (maskHas(c.flags, Flags.CINEMA) ? f32(0.25) : 0))
    s = f32(s + (c.lang === 0 ? f32(0.3) : 0))
    return f32(s + jitter)
  }

  /**
   * How new a title is, 1 for just added down to 0. A series only counts as new when it started
   * recently: the provider's date moves with every extra episode, so a daily soap would look new forever.
   */
  private fresh(c: Card, now: Date): number {
    if (c.kind === KIND_SERIES && (c.year === null || c.year < now.getFullYear() - 1)) return 0
    const ageDays = Math.max((Math.floor(Date.now() / 1000) - c.addedTs) / 86_400.0, 0)
    return f32(Math.exp(-ageDays / 120.0))
  }

  /** Orders a pool by taste, rating and freshness, with a small daily shuffle so rows do not go stale. */
  private rank(cards: Card[], x: Ctx): Card[] {
    return sortedByDescending(cards, (c) => this.score(c, x))
  }

  /**
   * "Recommended for you". Candidates come from three sides: what the titles this profile liked point to
   * (TMDB's "people who liked this also liked", the strongest sign there is without other viewers of our
   * own), the best and newest of its favourite genres, and what is popular right now. All are scored the
   * same way ([score]), what was already started or thumbed down is left out, and the result is spread
   * out ([spread]) so the row shows the breadth of someone's taste instead of one genre eight times.
   */
  private async recommended(x: Ctx, base: TitleQuery): Promise<HomeRow | null> {
    const taste = x.taste
    if (!taste.hasHistory) return null
    const fits = (c: Card) =>
      (base.kind === null || c.kind === base.kind) && (base.services === 0 || maskHas(c.services, base.services)) &&
      maskAnd(c.genres, base.genresAll) === base.genresAll
    const pool = new Map<string, Card>()
    const named = sortedByDescending(Array.from(x.near.entries()).filter((e) => e[1] > 0), (e) => e[1]).slice(0, 240).map((e) => e[0])
    for (const c of (await this.catalog.listed(named)).values()) if (fits(c)) pool.set(c.key, c)
    const top = sortedByDescending(Genre.entries.filter((g) => g !== Genre.KIDS && (taste.genre[g.ordinal] as number) > f32(0.1)), (g) => taste.genre[g.ordinal]).slice(0, 4)
    for (const g of top) {
      for (const c of await this.catalog.cards(base.copy({ genresAll: maskOr(base.genresAll, g.bit), limit: 70 }))) pool.set(c.key, c)
      for (const c of await this.catalog.cards(base.copy({ genresAll: maskOr(base.genresAll, g.bit), sort: Sort.RATING, minRating: 6.5, limit: 70 }))) pool.set(c.key, c)
    }
    const hotKeys = sortedBy(Array.from(this.hot.entries()), (e) => e[1]).slice(0, 120).map((e) => e[0])
    for (const c of (await this.catalog.listed(hotKeys)).values()) if (fits(c)) pool.set(c.key, c)
    for (const c of await this.catalog.cards(base.copy({ limit: 80 }))) pool.set(c.key, c)
    // Kids' titles only on the kids page: one cartoon watched with a child should not fill the row.
    const kidsPage = maskHas(base.genresAll, Genre.KIDS.bit)
    const scored = sortedByDescending(
      Array.from(pool.values())
        .filter((c) => !taste.watched.has(c.key) && !taste.disliked.has(c.key) && (kidsPage || !maskHas(c.genres, Genre.KIDS.bit) || (taste.genre[Genre.KIDS.ordinal] as number) > f32(0.3)))
        .map((c) => [c, this.score(c, x)] as [Card, number]),
      (p) => p[1],
    ).slice(0, 90)
    const picks = spread(scored, 36, (c) => c.genres, (c) => c.kind)
    return picks.length >= 6 ? new HomeRow('foryou', t('row_for_you'), picks) : null
  }

  private allKnownList: KnownSeries[] | null = null
  private get allKnown(): KnownSeries[] {
    if (this.allKnownList === null) {
      try {
        this.allKnownList = this.knownSeries()
      } catch (e) {
        this.allKnownList = []
      }
    }
    return this.allKnownList
  }

  /**
   * One tile for every film series this line has two films of or more, in the order of [SeriesList.order]; taste is
   * the [score] of its films, with the best known ahead. A tile has the series' own poster; until TMDB was asked for it, that of its first film. The
   * first ones in the row are asked for first, for the next time the rows are built.
   */
  private async seriesTiles(x: Ctx): Promise<HomeRow | null> {
    const taste = x.taste
    const has = await this.catalog.listed(distinct(this.allKnown.flatMap((s) => s.keys)))
    const list = SeriesList.inCatalog(this.allKnown, has)
    if (list.length < 4) return null
    const places = list.map((s, i): SeriesPlace => {
      const films = s.keys.map((k) => has.get(k)).filter((c): c is Card => c !== undefined)
      const liked = f32(films.reduce((a, c) => a + this.score(c, x), 0) / films.length)
      return {
        id: s.id, liked: f32(liked + f32(f32(0.6) * f32(1 - f32(i / list.length)))),
        busy: films.some((c) => taste.lately.has(c.key)), seen: films.every((c) => taste.watched.has(c.key)), added: films.map((c) => c.addedTs),
      }
    })
    const byId = new Map(list.map((s) => [s.id, s] as const))
    const shown = SeriesList.order(places, today(x.now.getTime()), Math.floor(Date.now() / 1000)).slice(0, SERIES_TILES).map((id) => byId.get(id)!)
    const looks = await this.trends.knownLooks(shown.map((s) => s.id))
    this.scope.launch(async () => {
      // Those never asked for first; then the few whose month is over.
      for (const s of sortedBy(shown, (x) => (looks.has(x.id) ? 1 : 0))) {
        await Watching.awaitIdle()
        await orNull(() => this.trends.fetchLook(s.id))
      }
    })
    const keys = new Map(shown.map((s): [number, string[]] => [s.id, SeriesList.whole(this.allKnown, s.id, looks.get(s.id)?.keys ?? [])[1]]))
    // Films that came out since our list was made.
    const later = await this.catalog.listed(distinct(shown.flatMap((s) => keys.get(s.id)!).filter((k) => !has.has(k))))
    const cards = shown.map((s) => {
      const look = looks.get(s.id)
      const films = keys.get(s.id)!.map((k) => has.get(k) ?? later.get(k)).filter((c): c is Card => c !== undefined)
      const face = films.find((f) => f.poster !== null) ?? films[0]
      const name = look && !isBlank(look.name) ? look.name : s.name
      return new Card(
        SeriesList.KEY + s.id, KIND_MOVIE, name, null, look?.poster ?? face.poster, look?.backdrop ?? face.backdrop, 0,
        films.slice(1).reduce((a, f) => maskAnd(a, f.genres), films[0].genres), 0, 0, face.lang, 0, look?.plot ?? null,
        null, plural('n_films', films.length),
      )
    })
    return new HomeRow(SERIES_ROW, t('row_film_series'), cards)
  }

  /** The next episode of each of your series, or one of the last days you did not see yet. */
  private async episodes(): Promise<HomeRow | null> {
    const day = today()
    const all = await this.calendar.list()
    const next = EpisodeDates.next(all, day)
    if (next.length === 0) return null
    const week = EpisodeDates.thisWeek(all, day)
    const cards = next.slice(0, CALENDAR_TILES).map(([, tile]) => episodeCard(tile, day, true))
    return new HomeRow(CALENDAR_ROW, t('row_calendar'), cards, RowStyle.WIDE, [], null, week > 0 ? t('count_this_week', week) : null)
  }

  /** [s] with what TMDB keeps apart from it ([SeriesList.whole]), under the name of the whole. */
  private async whole(s: FilmSeries): Promise<FilmSeries> {
    const [id, keys] = SeriesList.whole(this.allKnown, s.id, s.keys)
    if (id === s.id) return new FilmSeries(id, s.name, keys)
    const name = (await this.trends.knownLooks([id])).get(id)?.name
    return new FilmSeries(id, name && !isBlank(name) ? name : this.allKnown.find((k) => k.id === id)!.name, keys)
  }

  /** The name of film series [id] and the films of it this line has, oldest first. */
  async seriesFilms(id: number): Promise<[string, Card[]]> {
    const look = (await this.trends.knownLooks([id])).get(id)
    const known = this.allKnown.find((s) => s.id === id)
    const keys = SeriesList.whole(this.allKnown, id, look?.keys ?? [])[1]
    const cards = await this.catalog.listed(keys)
    const name = look && !isBlank(look.name) ? look.name : known?.name ?? ''
    return [name, keys.map((k) => cards.get(k)).filter((c): c is Card => c !== undefined)]
  }

  /** The other films of the film series [key] is part of that this line has, in order of release, with the series' name. */
  async filmSeries(key: string): Promise<[string, Card[]] | null> {
    const found = await this.trends.collection(key)
    if (found === null || isBlank(found.name)) return null
    const x = await this.whole(found)
    const cards = await this.catalog.listed(x.keys)
    const others = x.keys.filter((k) => k !== key).map((k) => cards.get(k)).filter((c): c is Card => c !== undefined)
    return others.length > 0 ? [x.name, others] : null
  }

  /**
   * "More like this": TMDB's recommendations for the title, limited to what this line has, topped up
   * with our own genre-based picks when TMDB knows too few that are in the catalog.
   */
  async similar(seed: Card, kind: number | null = null, service: number = 0): Promise<Card[]> {
    const seedIsKids = maskHas(seed.genres, Genre.KIDS.bit)
    // Already seen or thumbed down: not suggested again, not even on another title's page.
    const hidden = await this.library.hidden()
    const keys = await this.trends.recommendations(seed.key)
    const found = await this.catalog.listed(keys)
    const fromTmdb: Card[] = []
    for (const k of keys) {
      const c = found.get(k)
      if (c === undefined) continue
      if ((kind === null || c.kind === kind) && (service === 0 || maskHas(c.services, service)) &&
        (seedIsKids || !maskHas(c.genres, Genre.KIDS.bit)) && !hidden.has(c.key)) fromTmdb.push(c)
    }
    if (fromTmdb.length >= 12) return fromTmdb.slice(0, 30)
    const seen = new Set(fromTmdb.map((c) => c.key))
    const own = (await this.ownSimilar(seed, kind, service)).filter((c) => !seen.has(c.key) && !hidden.has(c.key))
    return [...fromTmdb, ...own].slice(0, 30)
  }

  /** Our own fallback: titles sharing the most genres with [seed], from the same era. */
  private async ownSimilar(seed: Card, kind: number | null, service: number): Promise<Card[]> {
    if (seed.genres === 0) return []
    const pool = [
      ...(await this.catalog.cards(new TitleQuery({ kind, services: service, genresAny: seed.genres, sort: Sort.RATING, minRating: 5.5, limit: 240 }))),
      ...(await this.catalog.cards(new TitleQuery({ kind, services: service, genresAny: seed.genres, limit: 120 }))),
    ]
    const scored = distinctBy(pool.filter((c) => c.key !== seed.key), (c) => c.key).map((c) => {
      const shared = bitCount(maskAnd(c.genres, seed.genres))
      const extra = bitCount(c.genres - maskAnd(c.genres, seed.genres))
      // Same era matters: a 2026 epic is more like other recent epics than like one from 1982.
      const gap = c.year !== null && seed.year !== null ? Math.min(Math.abs(c.year - seed.year), 30) : 15
      const era = f32(f32(1 - f32(gap / 30)) * 2)
      const sameService = maskHas(c.services, seed.services) ? f32(0.5) : 0
      let s = f32(f32(shared * 2) - f32(extra * f32(0.5)))
      s = f32(s + era)
      s = f32(s + sameService)
      s = f32(s + (c.kind === seed.kind ? 1 : 0))
      s = f32(s + f32(c.rating / 10))
      s = f32(s + (c.lang === 0 ? f32(0.5) : 0))
      return [c, s] as [Card, number]
    })
    return sortedByDescending(scored, (p) => p[1]).map((p) => p[0]).slice(0, 60)
  }
}

function inSeason(d: Date, s: Season): boolean {
  const md = (d.getMonth() + 1) * 100 + d.getDate()
  return !(md < s.from[0] * 100 + s.from[1]) && !(md > s.to[0] * 100 + s.to[1])
}

/** A picture for each genre or mix, each of another title. The mixes choose first: fewer titles are both. */
export function genreArt(bits: readonly number[], cards: readonly Card[]): Map<number, string> {
  const used = new Set<string>()
  const art = new Map<number, string>()
  for (const b of sortedByDescending(bits, (it) => Genre.of(it).length)) {
    const card = cards.find((it) => maskAnd(it.genres, b) === b && it.backdrop !== null && !isBlank(it.backdrop) && !used.has(it.backdrop))
    if (card === undefined) continue
    used.add(card.backdrop!)
    art.set(b, card.backdrop!)
  }
  return art
}
