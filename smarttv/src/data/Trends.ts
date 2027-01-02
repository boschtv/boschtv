/**
 * What is hot right now, from TMDB. The provider only knows what exists and when it was added; this adds
 * "what everyone is watching this week" and "what is new and popular on each streaming service in NL".
 * Titles are matched by TMDB id, which the catalog already carries.
 *
 * Differences from Kotlin: `http` is the app's [Http] (every call goes through it); Room's `withTransaction`
 * is not needed (the tables are in memory and saved in one go); `Prefs.content()` is `contentNow()`;
 * `Dispatchers.IO` is gone (the loops here wait on the network, and the pacing delays give the screen its turns);
 * LiveArt.Art is described below as [FilmArt] until LiveArt.ts exists, and [NO_ART] stands for LiveArt.NONE.
 */
import { Genre, Service } from '../core/Taxonomy'
import { Titles } from '../core/Text'
import { type JsonObj, asObj } from '../core/Json'
import { BE, BS, Regex, maskOr } from '../core/Kt'
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { Http, HttpError } from '../kit/http'
import { remoteBusy } from '../kit/keys'
import { Cancelled, delay, orDefault, orNull } from '../kit/scope'
import { associate, chunked, distinct, firstOrNull, mapNotNull, maxByOrNull, sortedBy, sortedByDescending } from '../kit/collections'
import { isBlank, removeSuffix, substringAfter, substringBefore, toLongOrNull } from '../kit/strings'
import type { AppDatabase } from './db/AppDatabase'
import { KIND_MOVIE, type CollectionEntity, type EpisodeEntity, type TitleEntity, type TrendEntity } from './db/Entities'
import type { Prefs } from './Prefs'
import { Watching } from './Watching'
import { SeriesList } from './SeriesList'
import { EpisodeDates, parseDay, today, type AirDate, type MazeDate } from './EpisodeDates'
import { type Candidate, FilmByName } from './FilmByName'
import { type RealName, SeriesName, realNames } from './SeriesName'
import { FightNight } from './sport/FightNight'

/** A film on TV with its picture, as LiveArt.Art in Kotlin. */
export interface FilmArt {
  poster: string | null
  backdrop: string | null
  rating: number
  plot: string | null
  libraryKey: string | null
}

/** "TMDB does not know this film": LiveArt.NONE. Compared by identity. */
export const NO_ART: FilmArt = { poster: null, backdrop: null, rating: 0, plot: null, libraryKey: null }

/** Someone in a title's cast: TMDB's number for them, their name, who they play, and their photo. */
export interface Person {
  id: number
  name: string
  role: string | null
  photo: string
}

/** A film series: TMDB's name for it in the viewer's language, and its films in order of release. (Kotlin: Trends.FilmSeries.) */
export class FilmSeries {
  constructor(readonly id: number, readonly name: string, readonly keys: readonly string[]) {}
}

/** [english]: TMDB's English description, only when there is none in [locale] and none from the provider. */
interface Found {
  key: string
  poster: string
  backdrop: string | null
  genres: number
  plot: string | null
  locale: string
  english: string | null
  runtime: number
  logo: string
  keyArt: string
  alt: string
  /** Found by the film's name, not by the provider's number. */
  byName: boolean
}

const found = (key: string, locale: string, o: Partial<Found> = {}): Found => ({
  key, poster: '', backdrop: null, genres: 0, plot: null, locale, english: null, runtime: 0, logo: '', keyArt: '', alt: '', byName: false, ...o,
})

const listedName = (t: TitleEntity): string => removeSuffix(t.name, ' (NL gesproken)')

/** TMDB's ids for the services (the same in every country; availability is filtered by region). */
const providers: Array<[Service, number]> = [
  [Service.NETFLIX, 8], [Service.PRIME, 119], [Service.DISNEY, 337], [Service.VIDEOLAND, 72], [Service.HBO, 1899],
  [Service.APPLE, 350], [Service.SKYSHOWTIME, 1773], [Service.VIAPLAY, 76], [Service.NPO, 360], [Service.NLZIET, 472],
  [Service.PATHE, 71], [Service.CANAL, 381], [Service.CRUNCHYROLL, 283],
]

/** TMDB's name where it differs from ours. */
const tmdbNames = new Map<Service, string>([[Service.PRIME, 'Amazon Prime Video'], [Service.APPLE, 'Apple TV'], [Service.BBC, 'BBC iPlayer']])

const notTheService = new Regex(`amazon channel|apple tv channel|roku|with ads|${BS}kids${BE}`, true)

const tmdbKey = new Regex('^([ms]):t(\\d+)')

const NAMES_ASKED = 'asked:names'
const TMDB_FRESH_MS = 30 * 24 * 3600_000
/** One TMDB had nothing for, or whose answer was for another name than the provider's: both can be put right any day. */
const TMDB_NOTHING_MS = 3600_000

const TMDB = 'https://api.themoviedb.org/3/'

/** Before each question to TVmaze, which allows 20 in ten seconds. */
const MAZE_PAUSE_MS = 1000

/** "Disney+" and "Disney Plus" alike: lower case, letters and digits only, "+" as "plus". */
function norm(name: string): string {
  return Titles.fold(name.split('+').join(' plus ')).split(' ').join('')
}

function posterUrl(path: string): string {
  return 'https://image.tmdb.org/t/p/w342' + path
}

/** java.net.URLEncoder: a space is "+", and only letters, digits and `.-*_` stay as they are. */
function urlEncode(s: string): string {
  return encodeURIComponent(s)
    .replace(/%20/g, '+')
    .replace(/[!'()~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}

/** `LocalDate.now().minusMonths(n)` as "yyyy-MM-dd": the day is cut back to the end of a shorter month. */
function monthsAgo(n: number, now: Date = new Date()): string {
  let y = now.getFullYear()
  let m = now.getMonth() - n
  while (m < 0) { m += 12; y-- }
  const last = new Date(y, m + 1, 0).getDate()
  const d = Math.min(now.getDate(), last)
  const p = (v: number, w: number) => String(v).padStart(w, '0')
  return `${p(y, 4)}-${p(m + 1, 2)}-${p(d, 2)}`
}

/** How a film series looks: its name and description in the viewer's language, its own poster and picture, and all its films. (Kotlin: Trends.SeriesLook.) */
export class SeriesLook {
  constructor(
    readonly id: number,
    readonly name: string,
    readonly keys: readonly string[],
    readonly poster: string | null,
    readonly backdrop: string | null,
    readonly plot: string | null,
  ) {}
}

export class Trends {
  /** A person's cast, kept while the app runs. */
  private readonly casts = new Map<string, Person[]>()

  /** Posters seen in TMDB lists since the last [savePosters]. */
  private listed = new Map<string, string>()

  /**
   * Each streaming service's official logo (a TMDB image path), from TMDB's watch-provider list
   * (data by JustWatch). Fetched, not bundled: the app and the repository contain no brand artwork.
   * Empty without a TMDB token; the app then shows the service's name on its brand colour.
   */
  private readonly _logos = new MutableStateFlow<Map<Service, string>>(new Map())
  readonly logos: StateFlow<Map<Service, string>> = this._logos

  constructor(
    private readonly db: AppDatabase,
    private readonly http: Http,
    private readonly prefs: Prefs,
    private readonly token: string,
  ) {}

  get enabled(): boolean {
    return !isBlank(this.token)
  }

  /** Last fetched logos, so they show immediately on start. */
  async loadLogos(): Promise<void> {
    const map = new Map<Service, string>()
    for (const e of ((await this.prefs.serviceLogos()) ?? '').split(';')) {
      const i = e.indexOf('=')
      if (i < 0) continue
      const k = e.slice(0, i)
      const v = e.slice(i + 1)
      const s = firstOrNull(Service.entries, (x) => x.name === k)
      if (s) map.set(s, v)
    }
    this._logos.value = map
    if (map.size === 0) await orNull(async () => this.refreshLogos((await this.prefs.contentNow()).home.region))
  }

  private async refreshLogos(region: string): Promise<void> {
    if (!this.enabled) return
    // Per service the closest name wins: exact ("Discovery+"), then starting with it ("Peacock
    // Premium"), then any mention ("Investigation Discovery"). Ties go to the viewer's country.
    const best = new Map<Service, { score: number; order: number; logo: string }>()
    let order = 0
    for (const r of distinct([region, 'NL', 'BE', 'GB', 'DE', 'US'])) {
      for (const type of ['tv', 'movie']) {
        const list = sortedBy(await this.results(`watch/providers/${type}?watch_region=${r}`), (o) => o.obj('display_priorities')?.long(r) ?? o.long('display_priority') ?? 999)
        for (const o of list) {
          const name = o.str('provider_name')
          if (name === null) continue
          const logo = o.str('logo_path')
          if (logo === null) continue
          if (notTheService.containsMatchIn(name)) continue
          const n = norm(name)
          order++
          for (const svc of Service.of(Service.mask(name))) {
            const target = norm(tmdbNames.get(svc) ?? svc.label)
            const score = n === target ? 0 : n.indexOf(target) === 0 ? 1 : 2
            const old = best.get(svc)
            if (!old || score < old.score) best.set(svc, { score, order, logo })
          }
        }
        await delay(120)
      }
    }
    if (best.size === 0) return
    const logos = new Map<Service, string>()
    best.forEach((v, k) => logos.set(k, v.logo))
    this._logos.value = logos
    const text: string[] = []
    logos.forEach((v, k) => text.push(`${k.name}=${v}`))
    await this.prefs.saveServiceLogos(text.join(';'))
  }

  async keys(listId: string): Promise<string[]> {
    return this.db.trends().keys(listId)
  }

  /** Refreshes at most twice a day. Returns true when new lists were stored. */
  async refresh(force: boolean = false): Promise<boolean> {
    if (!this.enabled) return false
    if (!force && Date.now() - (await this.prefs.lastTrends()) < 12 * 3600_000) return false
    const home = (await this.prefs.contentNow()).home
    const lang = home.locale
    const region = home.region
    await orNull(() => this.refreshLogos(region))
    const ok = await orNull(async () => {
      // This week, films and series in one ranking.
      const trend: string[] = []
      for (let page = 1; page <= 8; page++) {
        for (const o of await this.results(`trending/all/week?language=${lang}&page=${page}`)) {
          const k = this.key(o, o.str('media_type'))
          if (k !== null) trend.push(k)
        }
        await delay(120)
      }
      await this.storeList('trend', trend)
      await this.savePosters()

      // Per service: released in the last year and a half, available on that service in the viewer's country, most popular first.
      const since = monthsAgo(18)
      for (const [service, id] of providers) {
        const tv = (await this.results(`discover/tv?watch_region=${region}&with_watch_providers=${id}&sort_by=popularity.desc&first_air_date.gte=${since}&language=${lang}`))
          .map((o) => this.key(o, 'tv')).filter((k): k is string => k !== null)
        await delay(120)
        const movies = (await this.results(`discover/movie?watch_region=${region}&with_watch_providers=${id}&sort_by=popularity.desc&primary_release_date.gte=${since}&language=${lang}`))
          .map((o) => this.key(o, 'movie')).filter((k): k is string => k !== null)
        await delay(120)
        // Interleave so the row mixes series and films.
        const mixed: string[] = []
        for (let i = 0; i < Math.max(tv.length, movies.length); i++) {
          if (i < tv.length) mixed.push(tv[i])
          if (i < movies.length) mixed.push(movies[i])
        }
        await this.storeList(`svc:${service.name}`, mixed)
      }
      await this.savePosters()
      await this.prefs.markTrends()
      return true
    })
    return ok === true
  }

  /**
   * TMDB's "people who liked this also liked" list for one title, as catalog keys in TMDB's order.
   * Fetched the first time a title's page is opened and kept, so reopening is instant.
   */
  async recommendations(titleKey: string): Promise<string[]> {
    const listId = `rec:${titleKey}`
    const cached = await this.db.trends().keys(listId)
    if (cached.length > 0 || !this.enabled) return cached
    const m = tmdbKey.find(titleKey)
    if (!m) return []
    const type = m.groupValues[1] === 'm' ? 'movie' : 'tv'
    const keys = await orDefault<string[]>([], async () => {
      const all: JsonObj[] = []
      for (let page = 1; page <= 2; page++) {
        all.push(...(await this.results(`${type}/${m.groupValues[2]}/recommendations?language=${(await this.prefs.contentNow()).home.locale}&page=${page}`)))
      }
      return all.map((o) => this.key(o, type)).filter((k): k is string => k !== null)
    })
    await this.storeList(listId, keys)
    await this.savePosters()
    return keys
  }

  private series(c: CollectionEntity): FilmSeries | null {
    return c.id === 0 ? null : new FilmSeries(c.id, c.name, c.parts.split(',').filter((p) => p.length > 0))
  }

  /** The film series these films are part of, as far as TMDB was asked before: nothing is asked now. */
  async knownCollections(keys: readonly string[]): Promise<Map<string, FilmSeries | null>> {
    const rows: CollectionEntity[] = []
    for (const part of chunked(keys, 500)) rows.push(...(await this.db.trends().collections(part)))
    return associate(rows, (c) => [c.titleKey, this.series(c)])
  }

  /**
   * The film series [titleKey] is part of; null for a film that stands alone, a series, or without TMDB.
   * Asked once per film series and kept for a month (a new part may come out), in the viewer's language.
   */
  async collection(titleKey: string): Promise<FilmSeries | null> {
    const m = tmdbKey.find(titleKey)
    if (!m || m.groupValues[1] !== 'm') return null
    const locale = (await this.prefs.contentNow()).home.locale
    const now = Date.now()
    const stored = firstOrNull(await this.db.trends().collections([titleKey]))
    if (stored !== null && (now - stored.at < TMDB_FRESH_MS || !this.enabled)) return this.series(stored)
    if (!this.enabled) return null
    const found = await orNull<CollectionEntity[]>(async () => {
      const id = (await this.item(`movie/${m.groupValues[2]}?language=${locale}`))?.obj('belongs_to_collection')?.long('id') ?? null
      if (id === null) return [{ titleKey, id: 0, name: '', parts: '', at: now }]
      const c = await this.item(`collection/${id}?language=${locale}`)
      const parts = sortedBy(
        (c?.list('parts') ?? []).map((x) => asObj(x)).filter((x): x is JsonObj => x !== null),
        // Films without a date are not out yet: they go last.
        (o) => { const d = o.str('release_date'); return d !== null && !isBlank(d) ? d : '9999' },
      ).map((o) => this.key(o, 'movie')).filter((k): k is string => k !== null)
      const row: CollectionEntity = { titleKey, id, name: c?.str('name') ?? '', parts: parts.join(','), at: now }
      // Every film of the series gets the answer, so its other parts need not ask again.
      return distinct([...parts, titleKey]).map((k) => ({ ...row, titleKey: k }))
    })
    if (found === null) return stored !== null ? this.series(stored) : null
    await this.db.trends().saveCollections(found)
    await this.savePosters()
    return this.series(found[0])
  }

  /** What is known of these film series; those TMDB was not asked about yet are not in it. Nothing is asked. */
  async knownLooks(ids: readonly number[]): Promise<Map<number, SeriesLook>> {
    const out = new Map<number, SeriesLook>()
    for (const part of chunked(ids.map((id) => SeriesList.KEY + id), 500)) {
      for (const e of await this.db.trends().collections(part)) out.set(e.id, await this.look(e))
    }
    return out
  }

  private async look(e: CollectionEntity): Promise<SeriesLook> {
    const art = associate(await this.db.trends().keys(`look:${e.id}`), (it) => [substringBefore(it, '='), substringAfter(it, '=')])
    return new SeriesLook(e.id, e.name, e.parts.split(',').filter((p) => p.length > 0), art.get('poster') ?? null, art.get('backdrop') ?? null, art.get('plot') ?? null)
  }

  /** The dates of the episodes of [key], as found last time. */
  async airDates(key: string): Promise<AirDate[]> {
    return mapNotNull(await this.db.trends().keys(`air:${key}`), EpisodeDates.parse)
  }

  /** Whether TMDB was ever asked for the dates of [key]. */
  async knowsAirDates(key: string): Promise<boolean> {
    return !this.enabled || (await this.db.trends().keys(`air:${key}`)).length > 0
  }

  /**
   * Asks TMDB when the episodes of series [key] around today come out: twice a day, and every few days for a series
   * without a date around now (it ended, or the next season is not announced). TVmaze corrects them ([EpisodeDates.better]).
   * Returns true when the dates changed.
   */
  async fetchAirDates(key: string): Promise<boolean> {
    const m = tmdbKey.find(key)
    const id = m !== null && m.groupValues[1] === 's' ? m.groupValues[2] : null
    if (!this.enabled || id === null) return false
    const now = Date.now()
    const stored = await this.db.trends().keys(`air:${key}`)
    const asked = toLongOrNull(substringAfter(firstOrNull(stored, (l) => l.startsWith('checked=')) ?? '', '=')) ?? 0
    const day = today()
    const was = mapNotNull(stored, EpisodeDates.parse)
    if (now - asked < (was.some((a) => a.day >= day) ? 12 * 3600_000 : was.length > 0 ? 24 * 3600_000 : 3 * 86_400_000)) return false
    const lang = (await this.prefs.contentNow()).home.locale
    const tv = await orNull(() => this.item(`tv/${id}?language=${lang}&append_to_response=external_ids`))
    if (!tv) return false
    const near = (o: JsonObj | null): boolean => {
      const d = o?.str('air_date') ?? null
      const at = d === null ? null : parseDay(d)
      return at !== null && EpisodeDates.near(at, day)
    }
    const seasons = distinct(
      mapNotNull([tv.obj('last_episode_to_air'), tv.obj('next_episode_to_air')].filter((o) => near(o)), (o) => o?.int('season_number') ?? null),
    )
    const listed: AirDate[] = []
    for (const n of seasons) {
      const season = await orNull(() => this.item(`tv/${id}/season/${n}?language=${lang}`))
      if (!season) return false
      for (const x of season.list('episodes')) {
        const e = asObj(x)
        if (e === null || !near(e)) continue
        const number = e.int('episode_number')
        if (number === null) continue
        const still = e.str('still_path')
        listed.push({
          season: n, number, day: parseDay(e.str('air_date') as string) as number, name: e.str('name') ?? '',
          still: still !== null && !isBlank(still) ? `https://image.tmdb.org/t/p/w500${still}` : '',
        })
      }
    }
    const maze = listed.length === 0 ? null : await orNull(() => this.mazeDates(tv.obj('external_ids')?.str('imdb_id') ?? ''))
    const found = listed.map((a): AirDate => {
      const same = (o: { season: number; number: number }) => o.season === a.season && o.number === a.number
      if (maze !== null) return { ...a, day: EpisodeDates.better(a.day, firstOrNull(maze.dates, same), maze.apple) }
      // TVmaze gave no answer: what it said last time still counts.
      const last = firstOrNull(was, (o) => same(o) && Math.abs(o.day - a.day) <= 1)
      return last !== null ? { ...a, day: last.day } : a
    })
    // "checked", no longer "asked": the dates from before TVmaze was asked are looked up again at once.
    await this.storeList(`air:${key}`, [`checked=${now}`, ...found.map((a) => EpisodeDates.line(a))])
    const before = new Set(was.map((a) => EpisodeDates.line(a)))
    const after = new Set(found.map((a) => EpisodeDates.line(a)))
    return before.size !== after.size || Array.from(after).some((l) => !before.has(l))
  }

  /**
   * Asks TVmaze (free, no key) about the series with this IMDb id: whether it is one of Apple TV, and when its episodes
   * come out. Nothing in it when TVmaze does not know the series. Throws without an answer.
   */
  private async mazeDates(imdb: string): Promise<{ apple: boolean; dates: MazeDate[] }> {
    const none = { apple: false, dates: [] }
    if (isBlank(imdb)) return none
    await delay(MAZE_PAUSE_MS)
    const show = asObj(await this.maze(`lookup/shows?imdb=${imdb}`))
    const id = show?.long('id') ?? null
    if (show === null || id === null) return none
    await delay(MAZE_PAUSE_MS)
    const episodes = await this.maze(`shows/${id}/episodes`)
    if (!Array.isArray(episodes)) return none
    const dates = mapNotNull(episodes as unknown[], (x): MazeDate | null => {
      const e = asObj(x)
      const season = e?.int('season') ?? null
      const number = e?.int('number') ?? null
      const day = parseDay(e?.str('airdate') ?? '')
      if (e === null || season === null || number === null || day === null) return null
      // Without a time of its own, TVmaze's moment is noon: that says nothing.
      const at = isBlank(e.str('airtime') ?? '') ? NaN : Date.parse(e.str('airstamp') ?? '')
      return { season, number, day, at: isNaN(at) ? null : at }
    })
    return { apple: (show.obj('webChannel')?.str('name') ?? '').startsWith('Apple TV'), dates }
  }

  /** One answer of TVmaze, which never gets TMDB's token; null for what it does not have. */
  private async maze(path: string): Promise<unknown> {
    try {
      return await this.http.json(`https://api.tvmaze.com/${path}`)
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null
      throw e
    }
  }

  /** Asks TMDB for the look of a film series, once a month: a new film may have come out. Returns true when something was stored. */
  async fetchLook(id: number): Promise<boolean> {
    if (!this.enabled) return false
    const now = Date.now()
    const stored = firstOrNull(await this.db.trends().collections([SeriesList.KEY + id]))
    if (stored !== null && now - stored.at < TMDB_FRESH_MS) return false
    const locale = (await this.prefs.contentNow()).home.locale
    const c = await orNull(() => this.item(`collection/${id}?language=${locale}`))
    if (!c) return false
    const parts = sortedBy(
      c.list('parts').map((x) => asObj(x)).filter((x): x is JsonObj => x !== null),
      (o) => { const d = o.str('release_date'); return d !== null && !isBlank(d) ? d : '9999' },
    ).map((o) => this.key(o, 'movie')).filter((k): k is string => k !== null)
    if (parts.length === 0) return false
    const poster = c.str('poster_path')
    const backdrop = c.str('backdrop_path')
    const plot = c.str('overview')
    await this.storeList(`look:${id}`, [
      poster !== null && !isBlank(poster) ? 'poster=' + posterUrl(poster) : null,
      backdrop !== null && !isBlank(backdrop) ? `backdrop=https://image.tmdb.org/t/p/w1280${backdrop}` : null,
      plot !== null && !isBlank(plot) ? `plot=${plot}` : null,
    ].filter((x): x is string => x !== null))
    await this.db.trends().saveCollections([{ titleKey: SeriesList.KEY + id, id, name: c.str('name') ?? '', parts: parts.join(','), at: now }])
    await this.savePosters()
    return true
  }

  /** [recommendations] as far as they were fetched before: nothing is asked of TMDB. */
  async knownRecommendations(titleKey: string): Promise<string[]> {
    return this.db.trends().keys(`rec:${titleKey}`)
  }

  private key(o: JsonObj, type: string | null): string | null {
    const id = o.long('id')
    if (id === null) return null
    const key = type === 'movie' ? `m:t${id}` : type === 'tv' ? `s:t${id}` : null
    if (key === null) return null
    // Every TMDB list already carries the poster: the titles on the busiest rows get theirs for free.
    const p = o.str('poster_path')
    if (p !== null && !isBlank(p)) this.listed.set(key, posterUrl(p))
    return key
  }

  private async savePosters(): Promise<void> {
    const got = this.listed
    this.listed = new Map()
    if (got.size === 0) return
    for (const [k, url] of got) await this.db.catalog().setTmdbPoster(k, url)
  }

  /**
   * Looks titles up at TMDB, at most [max] per call; the rest follow on later calls. One request per title
   * gives everything at once: the official poster (providers often paint a language ribbon such as
   * "NEDERLANDS" or "MULTI" across theirs), the genres, the big picture and the description, asked in the
   * viewer's language. Waits while something plays. [onBatch] runs after each batch, so screens can show
   * what came in. Returns how many titles were looked up.
   */
  async lookUp(max: number, onBatch: () => Promise<void> = async () => {}): Promise<number> {
    if (!this.enabled) return 0
    // Once: the series refused before now were not kept by TMDB's name ([namesAt]).
    if ((await this.db.trends().keys(NAMES_ASKED)).length === 0) {
      await this.db.catalog().askRefusedSeriesAgain()
      await this.storeList(NAMES_ASKED, ['1'])
    }
    let done = 0
    let left = max
    while (left > 0) {
      const keys = await this.db.catalog().withoutTmdb(Math.min(left, 300))
      if (keys.length === 0) break
      left -= keys.length
      let limited = false
      for (const part of chunked(keys, 6)) {
        await Watching.awaitIdle()
        // One thread does everything here (Kotlin has its own for this): not while the remote is in use.
        while (remoteBusy()) await delay(500)
        const got = await Promise.all(part.map((key) => this.fetch(key)))
        // Too many requests or no network: stop here, without marking anything.
        if (got.some((f) => f === null)) limited = true
        done += await this.store(got.filter((f): f is Found => f !== null))
        if (limited) break
        await delay(150)
      }
      await onBatch()
      if (limited) break
    }
    return done
  }

  /** Looks one title up when it was not yet, in another language, or over a month ago. True when something new was stored. */
  async lookUpOne(key: string): Promise<boolean> {
    if (!this.enabled) return false
    const t = await this.db.catalog().title(key)
    if (!t) return false
    // Asked before, in this language, and (for a film) with its running time: nothing new to get.
    // Asked again after a month: TMDB's best voted picture (and description, poster) can change.
    const nothing = t.tmdbAt > 0 && (t.kind === KIND_MOVIE || tmdbKey.find(key) !== null) && t.tBackdrop === null && t.lPlot === null && (t.tRuntime ?? 0) === 0 && !t.tCard
    const fresh = Math.max(await this.prefs.tmdbRulesAt(), Date.now() - (nothing ? TMDB_NOTHING_MS : TMDB_FRESH_MS))
    if (t.tmdbAt >= fresh && t.lPlotLocale === (await this.prefs.contentNow()).home.locale && (t.kind !== KIND_MOVIE || t.tRuntime !== null) && t.tCard !== null) return false
    const got = await this.fetch(key)
    if (got === null) return false
    const answered = got.backdrop !== null || got.plot !== null || got.runtime > 0
    // It went by another film's name until now: what the provider's page said then is about that one. Also
    // without a catalog update, which takes a provider that answers. Found by its name, the page is its own.
    if (nothing && answered && !got.byName) await this.db.catalog().forgetDetail([key])
    return (await this.store([got])) > 0 && (answered || !nothing)
  }

  /**
   * The title logo to show instead of the name: a wide one (a word mark, not an emblem), in the viewer's
   * language first, then English, then one without language; within that TMDB's order by votes. "" = none.
   */
  private titleLogo(logos: JsonObj[], lang: string, englishOk: boolean): string {
    const wide = logos.filter((o) => (o.double('aspect_ratio') ?? 0) >= 1.6 && (o.str('file_path') ?? '').endsWith('.png'))
    const order: Array<string | null> = englishOk ? [lang, 'en', null] : [lang, null]
    // Sharp at the size it is shown (64 dp, 128 pixels high on a TV): a logo much lower than that turns
    // blurry when scaled up, so within a language a high enough one goes before TMDB's own order.
    const sharp = (o: JsonObj) => (o.long('height') ?? 0) >= 120
    let pick: JsonObj | null = null
    for (const l of distinct(order)) {
      const inLang = wide.filter((o) => o.str('iso_639_1') === l)
      const p = firstOrNull(inLang, sharp) ?? maxByOrNull(inLang, (o) => o.long('height') ?? 0)
      if (p !== null) { pick = p; break }
    }
    const path = pick?.str('file_path') ?? null
    return path !== null ? 'https://image.tmdb.org/t/p/w500' + path : ''
  }

  /**
   * Key art for a wide tile: a backdrop with the title written in it, as the streaming services make them,
   * in the viewer's language first, then English (only when the title has the same name there); within
   * that TMDB's order by votes. Wide enough for a 16:9 tile and sharp at its size. "" = none.
   */
  private keyArt(backdrops: JsonObj[], lang: string, englishOk: boolean): string {
    const good = backdrops.filter((o) => {
      const ar = o.double('aspect_ratio') ?? 0
      return ar >= 1.7 && ar <= 1.8 && (o.long('width') ?? 0) >= 1280
    })
    const order = englishOk ? [lang, 'en'] : [lang]
    let pick: JsonObj | null = null
    for (const l of distinct(order)) {
      const p = firstOrNull(good, (o) => o.str('iso_639_1') === l)
      if (p !== null) { pick = p; break }
    }
    const path = pick?.str('file_path') ?? null
    return path !== null ? 'https://image.tmdb.org/t/p/w780' + path : ''
  }

  /**
   * Whether the title goes by the same name in the viewer's language as in the original: most films and
   * series keep their English name in the Netherlands, but a children's film is "Vaiana", not "Moana",
   * and an English logo would then name another title than the one shown.
   */
  private sameName(o: JsonObj, lang: string): boolean {
    if (lang === 'en') return true
    const local = o.str('title') ?? o.str('name')
    if (local === null) return true
    const original = o.str('original_title') ?? o.str('original_name')
    if (original === null) return true
    return (o.str('original_language') ?? 'en') !== 'en' || Titles.fold(local) === Titles.fold(original)
  }

  /** TMDB's answer for one title; an empty one when TMDB has no such title; null when TMDB could not be asked. */
  private async fetch(key: string): Promise<Found | null> {
    const locale = (await this.prefs.contentNow()).home.locale
    const m = tmdbKey.find(key)
    if (!m) return this.fetchByName(key, locale)
    const type = m.groupValues[1] === 'm' ? 'movie' : 'tv'
    let o: JsonObj | null
    try {
      o = await this.details(type, m.groupValues[2]!, locale)
    } catch (e) {
      if (e instanceof Error && e.message === 'TMDB 404') return this.fetchByName(key, locale)
      if (e instanceof Cancelled) throw e
      return null
    }
    if (o === null) return found(key, locale)
    // The provider's TMDB id names another title: nothing of that one, the provider's own name and poster stay.
    const dbTitle = await this.db.catalog().title(key)
    const name = dbTitle ? listedName(dbTitle) : null
    if (name !== null) {
      const names = [o.str('title') ?? o.str('name'), o.str('original_title') ?? o.str('original_name')]
      if (!Titles.sameTitle(name, names)) {
        const en = locale.indexOf('en') === 0 ? null
          : await orNull(() => this.item(`${type}/${m.groupValues[2]}?language=en-US`)).then((r) => (r ? r.str('title') ?? r.str('name') : null))
        if (!Titles.sameTitle(name, [...names, en])) {
          const began = parseInt((o.str('first_air_date') ?? '').slice(0, 4), 10)
          if (type === 'tv') await this.keepNames(key, [...names, en].filter((n): n is string => n !== null && !isBlank(n)), isNaN(began) ? null : began)
          return this.fetchByName(key, locale)
        }
      }
    }
    return this.foundIn(o, key, type, m.groupValues[2]!, locale)
  }

  /**
   * What TMDB calls a series the provider has another name for: it can be found by both, and the titles of its
   * episodes may tell that TMDB's is the right one ([realName]), so those are read again.
   */
  private async keepNames(key: string, names: string[], year: number | null): Promise<void> {
    if (names.length === 0) return
    const isNew = (await this.db.trends().keys(`names:${key}`)).length === 0
    await this.storeList(`names:${key}`, [[`${year ?? ''}`, ...distinct(names)].join('\n')])
    await this.storeList(`named:${key}`, names.map((n) => Titles.fold(n)).filter((n) => n !== ''))
    if (isNew) await this.db.catalog().expireDetail([key])
  }

  /** TMDB's names for the series among [keys] it knows by another one than the provider. */
  async namesAt(keys: readonly string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>()
    for (const key of keys) out.set(key, ((await this.db.trends().keys(`names:${key}`))[0] ?? '').split('\n').slice(1))
    return out
  }

  /**
   * What [t] is really called when the provider lists it under another series' name: [episodes], the titles of its
   * episodes as the provider wrote them, name the series its TMDB number is of. Null when its name is fine or
   * nothing tells. Kept for the catalog updates to come, for as long as it is the same entry of the provider.
   */
  async realName(t: TitleEntity, episodes: readonly string[]): Promise<RealName | null> {
    if (!this.enabled || t.kind === KIND_MOVIE || tmdbKey.find(t.key) === null) return null
    const had = realNames(await this.db.trends().startingWith(`real:${t.key}`)).get(t.key)
    if (had !== undefined && had.sourceId === t.sourceId) return had.real
    const listed = listedName(t)
    const said = SeriesName.inEpisodes(episodes)
    if (said === null || FilmByName.same(said, listed)) return null
    await this.lookUpOne(t.key)
    const known = ((await this.db.trends().keys(`names:${t.key}`))[0] ?? '').split('\n')
    const names = known.slice(1)
    // The list was put right since.
    if (names.length === 0 || Titles.sameTitle(listed, names) || !SeriesName.fits(said, names)) return null
    const year = parseInt(known[0]!, 10)
    const real = { name: names[0]! + t.name.slice(listed.length), year: isNaN(year) ? null : year }
    await this.storeList(`real:${t.key}`, [`${t.sourceId}\n${real.year ?? ''}\n${real.name}`])
    return real
  }

  /** With the images in the same request, in TMDB's own order by votes: backdrops without text, and the title logos in the viewer's language or English. */
  private details(type: string, id: string, locale: string): Promise<JsonObj | null> {
    return this.item(`${type}/${id}?language=${locale}&append_to_response=images&include_image_language=null,${substringBefore(locale, '-')},en`)
  }

  /** TMDB's answer for a film without a number of its own, by the rules of [FilmByName]; empty when none goes by its name. */
  private async fetchByName(key: string, locale: string): Promise<Found | null> {
    const t = await this.db.catalog().title(key)
    const name = t !== null && t.kind === KIND_MOVIE ? listedName(t) : ''
    if (t === null || isBlank(name)) return found(key, locale)
    try {
      const id = await this.filmNamed(name, t.year, locale)
      const o = id !== null ? await this.details('movie', `${id}`, locale) : null
      return o !== null ? { ...(await this.foundIn(o, key, 'movie', `${id}`, locale)), byName: true } : found(key, locale)
    } catch (e) {
      if (e instanceof Error && e.message === 'TMDB 404') return found(key, locale)
      if (e instanceof Cancelled) throw e
      return null
    }
  }

  private async filmNamed(name: string, year: number | null, locale: string): Promise<number | null> {
    const search = async (more: string): Promise<Candidate[]> => {
      const out: Candidate[] = []
      for (const o of await this.results(`search/movie?query=${urlEncode(name)}&language=${locale}${more}`)) {
        const id = o.long('id')
        const y = parseInt((o.str('release_date') ?? '').slice(0, 4), 10)
        if (id !== null) out.push({ id, names: [o.str('title'), o.str('original_title')].filter((n): n is string => n !== null), year: isNaN(y) ? null : y })
      }
      return out
    }
    const ofYear = year !== null ? FilmByName.pick(name, year, await search(`&year=${year}`)) : null
    if (ofYear !== null) return ofYear.id
    const all = await search('')
    const named = FilmByName.pick(name, year, all)
    if (named !== null) return named.id
    for (const c of FilmByName.releasesOf(name, all)) {
      const also = (await this.item(`movie/${c.id}/alternative_titles`))?.list('titles') ?? []
      if (also.some((a) => FilmByName.same(name, asObj(a)?.str('title') ?? ''))) return c.id
    }
    return null
  }

  /** What the app keeps of [o], TMDB's answer for [type] number [id]. */
  private async foundIn(o: JsonObj, key: string, type: string, id: string, locale: string): Promise<Found> {
    const lang = substringBefore(locale, '-')
    // No description in the viewer's language and none from the provider: TMDB's English one.
    const ov = o.str('overview')
    const plot = ov !== null && !isBlank(ov) ? ov : null
    let english: string | null = null
    if (plot === null && locale.indexOf('en') !== 0) {
      const t = await this.db.catalog().title(key)
      if (t !== null && isBlank(t.dPlot ?? t.pPlot)) {
        const e = await orNull(async () => (await this.item(`${type}/${id}?language=en-US`))?.str('overview') ?? null)
        english = e !== null && !isBlank(e) ? e : null
      }
    }
    // Backdrops without text only (TMDB marks those with no language). TMDB's own main backdrop counts only
    // when it is not one of the ones with text in it; with none at all, the provider's picture is used.
    const images = o.obj('images')
    const objs = (list: unknown[]) => list.map((x) => asObj(x)).filter((x): x is JsonObj => x !== null)
    const backdrops = objs(images?.list('backdrops') ?? [])
    const textless: string[] = []
    for (const b of backdrops) {
      if (b.str('iso_639_1') !== null) continue
      const p = b.str('file_path')
      if (p !== null && !isBlank(p)) textless.push(p)
    }
    let main: string | null = textless.length > 0 ? textless[0] : null
    if (main === null) {
      const p = o.str('backdrop_path')
      if (p !== null && !isBlank(p) && !backdrops.some((b) => b.str('file_path') === p && b.str('iso_639_1') !== null)) main = p
    }
    const poster = o.str('poster_path')
    const alt = firstOrNull(textless, (p) => p !== main)
    const same = this.sameName(o, lang)
    const rt = o.int('runtime')
    return {
      key,
      poster: poster !== null && !isBlank(poster) ? posterUrl(poster) : '',
      backdrop: main !== null ? 'https://image.tmdb.org/t/p/w1280' + main : null,
      alt: alt !== null ? 'https://image.tmdb.org/t/p/w780' + alt : '',
      logo: this.titleLogo(objs(images?.list('logos') ?? []), lang, same),
      keyArt: this.keyArt(objs(images?.list('backdrops') ?? []), lang, same),
      genres: tmdbGenres(o.list('genres').map((g) => asObj(g)?.long('id') ?? null).filter((id): id is number => id !== null)),
      plot: plot !== null ? plot.slice(0, 1200) : null,
      locale,
      english: english !== null ? english.slice(0, 1200) : null,
      runtime: rt !== null && rt > 0 ? rt : 0,
      byName: false,
    }
  }

  private async store(list: Found[]): Promise<number> {
    if (list.length === 0) return 0
    const at = Date.now()
    for (const f of list) await this.db.catalog().setTmdb(f.key, f.poster, f.backdrop, f.genres, f.plot, f.locale, f.english, f.runtime, f.logo, f.keyArt, f.alt, at)
    return list.length
  }

  private async storeList(listId: string, keys: string[]): Promise<void> {
    const rows = distinct(keys).map((k, i) => ({ listId, rank: i, titleKey: k }) as TrendEntity)
    if (rows.length === 0) return
    await this.db.trends().clear(listId)
    await this.db.trends().insert(rows)
  }

  /**
   * The main cast of a title, in TMDB's order (most prominent first), those with a photo only. Asked for
   * when a title's page is opened and kept while the app runs. Empty without TMDB or for a title TMDB
   * does not know.
   */
  /** Whether TMDB can say who is in [key]: TMDB is on and knows the title. Nothing is asked. */
  knowsCast(key: string): boolean {
    return this.enabled && tmdbKey.find(key) !== null
  }

  async cast(key: string): Promise<Person[]> {
    const cached = this.casts.get(key)
    if (cached) return cached
    if (!this.enabled) return []
    const m = tmdbKey.find(key)
    if (!m) return []
    // A series: everyone over all its seasons, with the part they played most.
    const path = m.groupValues[1] === 'm' ? `movie/${m.groupValues[2]}/credits` : `tv/${m.groupValues[2]}/aggregate_credits`
    const answer = await orNull(async () => this.item(`${path}?language=${(await this.prefs.contentNow()).home.locale}`))
    if (answer === null) return []
    const people: Person[] = []
    for (const x of answer.list('cast')) {
      const o = asObj(x)
      if (o === null) continue
      const id = o.long('id')
      if (id === null) continue
      const name = o.str('name')
      if (name === null || isBlank(name)) continue
      const photo = o.str('profile_path')
      if (photo === null || isBlank(photo)) continue
      let role = o.str('character')
      if (role === null || isBlank(role)) {
        role = null
        for (const r of o.list('roles')) {
          const c = asObj(r)?.str('character') ?? null
          if (c !== null && !isBlank(c)) { role = c; break }
        }
      }
      people.push({ id, name, role, photo: 'https://image.tmdb.org/t/p/w185' + photo })
    }
    const top = people.slice(0, 14)
    this.casts.set(key, top)
    return top
  }

  /** Everything TMDB lists someone as acting in, as catalog keys, best known first: the catalog decides what of it exists here. */
  async personTitles(person: number): Promise<string[]> {
    if (!this.enabled) return []
    const answer = await this.item(`person/${person}/combined_credits?language=${(await this.prefs.contentNow()).home.locale}`)
    if (answer === null) return []
    const cast = answer.list('cast').map((x) => asObj(x)).filter((x): x is JsonObj => x !== null)
    const keys = sortedByDescending(cast, (o) => o.double('popularity') ?? 0)
      .map((o) => this.key(o, o.str('media_type'))).filter((k): k is string => k !== null)
    return distinct(keys)
  }

  private readonly originals = new Map<string, string>()

  /**
   * The language a film or series was made in ("en"), or null when TMDB is off, can't be reached or does not
   * know the title. A title without a TMDB number is looked up by its name and year. Asked by the player, for
   * a title with several sounds or copies, and kept while the app runs.
   */
  async originalLanguage(key: string, name: string, year: number | null): Promise<string | null> {
    const known = this.originals.get(key)
    if (known !== undefined) return known === '' ? null : known
    if (!this.enabled) return null
    const film = key.startsWith('m:')
    const type = film ? 'movie' : 'tv'
    const m = tmdbKey.find(key)
    let o: JsonObj | null = null
    try {
      if (m) o = await this.item(`${type}/${m.groupValues[2]}`)
      else {
        const list = await this.results(`search/${type}?query=${urlEncode(name)}` + (year !== null ? `&${film ? 'year' : 'first_air_date_year'}=${year}` : ''))
        o = firstOrNull(list, (x) => Titles.sameTitle(name, [x.str('title') ?? x.str('name'), x.str('original_title') ?? x.str('original_name')]))
      }
    } catch (e) {
      if (!(e instanceof Error) || e.message !== 'TMDB 404') return null // asked again next time
    }
    // "xx": without words; "cn": TMDB's own code for Cantonese.
    const l = o?.str('original_language') ?? ''
    const lang = l === 'xx' ? '' : l === 'cn' ? 'zh' : l
    this.originals.set(key, lang)
    return lang === '' ? null : lang
  }

  /**
   * The YouTube id of the title's trailer: the provider's own when it gave one, else TMDB's official
   * trailer in the viewer's language, else in English. Null when neither has one.
   */
  async trailer(key: string): Promise<string | null> {
    const own = (await this.db.catalog().title(key))?.trailer
    if (own !== null && own !== undefined) {
      const id = youtubeId(own)
      if (id !== null) return id
    }
    if (!this.enabled) return null
    const m = tmdbKey.find(key)
    if (!m) return null
    const type = m.groupValues[1] === 'm' ? 'movie' : 'tv'
    const home = (await this.prefs.contentNow()).home.locale
    for (const lang of distinct([home, 'en-US'])) {
      const all = await orDefault<JsonObj[]>([], () => this.results(`${type}/${m.groupValues[2]}/videos?language=${lang}`))
      const videos = all.filter((o) => {
        const k = o.str('key')
        const t = o.str('type')
        return o.str('site') === 'YouTube' && (t === 'Trailer' || t === 'Teaser') && k !== null && !isBlank(k)
      })
      // Trailers before teasers, official before the rest; the list's own order otherwise.
      const best = firstOrNull(sortedBy(sortedBy(videos, (o) => !o.bool('official')), (o) => o.str('type') !== 'Trailer'))
      if (best !== null) return best.str('key')
    }
    return null
  }

  /**
   * Providers often leave out an episode's description, or list it as "Episodio 3" without a picture.
   * For those, TMDB's name, picture and description of that episode are used; what the provider did give
   * stays. One request per season that needs it, and one more in English when TMDB has no name or
   * description in the viewer's language (common for episodes that just came out).
   */
  async completeEpisodes(eps: EpisodeEntity[]): Promise<EpisodeEntity[]> {
    const lacking = (e: EpisodeEntity) => isBlank(e.image) || Titles.isPlaceholderEpisodeName(e.name) || isBlank(e.plot)
    if (!this.enabled || !eps.some(lacking)) return eps
    const mm = tmdbKey.find(eps[0].titleKey)
    if (!mm || mm.groupValues[1] !== 's') return eps
    const id = mm.groupValues[2]
    const home = (await this.prefs.contentNow()).home.locale
    const season = async (n: number, lang: string): Promise<Map<number, JsonObj>> => {
      const out = new Map<number, JsonObj>()
      const answer = await orNull(() => this.item(`tv/${id}/season/${n}?language=${lang}`))
      for (const x of answer?.list('episodes') ?? []) {
        const o = asObj(x)
        const num = o?.long('episode_number')
        if (o && num !== null && num !== undefined) out.set(num, o)
      }
      return out
    }
    const wanted = distinct(eps.filter(lacking).map((e) => e.season)).slice(0, 40)
    const pairs = await Promise.all(wanted.map(async (n) => {
      const own = await season(n, home)
      // TMDB answers "Aflevering 3" itself when it has no name in that language, and an empty
      // description when it has none: then English, for the episodes that still lack it.
      const needs = eps.filter((e) => e.season === n && lacking(e))
      const noText = needs.some((e) => {
        const o = own.get(e.number)
        return o === undefined || Titles.isPlaceholderEpisodeName(o.str('name') ?? '') || (isBlank(e.plot) && (o.str('overview') ?? '') === '')
      })
      const english = home !== 'en-US' && noText ? await season(n, 'en-US') : new Map<number, JsonObj>()
      return [n, { own, english }] as const
    }))
    const seasons = new Map(pairs)
    return eps.map((e) => {
      if (!lacking(e)) return e
      const s = seasons.get(e.season)
      if (!s) return e
      const o = s.own.get(e.number) ?? s.english.get(e.number)
      if (!o) return e
      const en = s.english.get(e.number)
      const nameOk = (n: string | null | undefined): n is string => n !== null && n !== undefined && !isBlank(n) && !Titles.isPlaceholderEpisodeName(n)
      const name = [o.str('name'), en?.str('name') ?? null].find(nameOk) ?? null
      const still = o.str('still_path')
      const overview = o.str('overview')
      const enOverview = en?.str('overview') ?? null
      const pick = (v: string | null | undefined) => (v !== null && v !== undefined && !isBlank(v) ? v : null)
      const text = pick(overview) ?? pick(enOverview)
      return {
        ...e,
        name: Titles.isPlaceholderEpisodeName(e.name) && name !== null ? name.slice(0, 120) : e.name,
        image: pick(e.image) ?? (pick(still) !== null ? 'https://image.tmdb.org/t/p/w300' + still : null),
        plot: pick(e.plot) ?? (text !== null ? text.slice(0, 500) : null),
      }
    })
  }

  /** A film on TV, found on TMDB by its title (and year when the guide gives one): its poster, backdrop and rating. */
  async filmOnTv(title: string, year: number | null): Promise<FilmArt | null> {
    if (isBlank(this.token)) return null
    const locale = (await this.prefs.contentNow()).home.locale
    const q = urlEncode(title)
    const list = await orNull(() => this.results(`search/movie?query=${q}&language=${locale}` + (year !== null ? `&year=${year}` : '')))
    if (list === null) return null
    return this.artOf(firstOrNull(list, (x) => Titles.sameTitle(title, [x.str('title'), x.str('original_title')])))
  }

  /** A fight night on TV, found on TMDB by the rules of [FightNight]: its official poster and picture. */
  async fightOnTv(title: string, start: number): Promise<FilmArt | null> {
    if (isBlank(this.token)) return null
    const ask = FightNight.ask(title, start)
    if (ask === null) return NO_ART
    // The original titles: the rules read "vs" and the names, which a translation may change.
    const list = await orNull(() => this.results(`search/movie?query=${urlEncode(ask.query)}&language=en-US` + (ask.year !== null ? `&year=${ask.year}` : '')))
    if (list === null) return null
    return this.artOf(list[FightNight.pick(title, start, list.map((x) => [x.str('title') ?? '', x.str('release_date')] as const))] ?? null)
  }

  private artOf(o: JsonObj | null): FilmArt {
    if (o === null) return NO_ART
    const poster = o.str('poster_path')
    const backdrop = o.str('backdrop_path')
    const plot = o.str('overview')
    return {
      poster: poster !== null && !isBlank(poster) ? posterUrl(poster) : null,
      backdrop: backdrop !== null && !isBlank(backdrop) ? 'https://image.tmdb.org/t/p/w1280' + backdrop : null,
      rating: o.double('vote_average') ?? 0,
      plot: plot !== null && !isBlank(plot) ? plot : null,
      libraryKey: null,
    }
  }

  /** One TMDB answer as an object; throws "TMDB <status>" for a status that is not a success. */
  private async item(path: string): Promise<JsonObj | null> {
    return asObj(await this.get(path))
  }

  private async results(path: string): Promise<JsonObj[]> {
    const root = asObj(await this.get(path))
    if (root === null) return []
    return root.list('results').map((x) => asObj(x)).filter((x): x is JsonObj => x !== null)
  }

  private async get(path: string): Promise<unknown> {
    try {
      // The browser sends its own Accept-Language and so on; TMDB needs only these two.
      return await this.http.json(TMDB + path, { headers: { Authorization: 'Bearer ' + this.token, accept: 'application/json' } })
    } catch (e) {
      if (e instanceof HttpError) throw new Error('TMDB ' + e.status)
      throw e
    }
  }
}

/**
 * Our genres for TMDB's genre ids, which are the same in every language. Films and series have partly
 * different ids. TMDB's "Kids", "News", "Talk" and "TV Movie" are left out: kids' titles are decided by
 * the provider's own categories, as before.
 */
export function tmdbGenres(ids: number[]): number {
  let m = 0
  const add = (...gs: Genre[]) => { for (const g of gs) m = maskOr(m, g.bit) }
  for (const id of ids) {
    switch (id) {
      case 28: add(Genre.ACTION); break
      case 12: add(Genre.ADVENTURE); break
      case 10759: add(Genre.ACTION, Genre.ADVENTURE); break
      case 16: add(Genre.ANIMATION); break
      case 35: add(Genre.COMEDY); break
      case 80: add(Genre.CRIME); break
      case 99: add(Genre.DOCUMENTARY); break
      case 18: case 10766: add(Genre.DRAMA); break
      case 10751: add(Genre.FAMILY); break
      case 14: add(Genre.FANTASY); break
      case 10765: add(Genre.SCIFI, Genre.FANTASY); break
      case 36: add(Genre.HISTORY); break
      case 27: add(Genre.HORROR); break
      case 10402: add(Genre.MUSIC); break
      case 9648: add(Genre.MYSTERY); break
      case 10749: add(Genre.ROMANCE); break
      case 878: add(Genre.SCIFI); break
      case 53: add(Genre.THRILLER); break
      case 10752: case 10768: add(Genre.WAR); break
      case 37: add(Genre.WESTERN); break
      case 10764: add(Genre.REALITY); break
      default: break
    }
  }
  return m
}

/** A YouTube video id from what providers put in their trailer field: the bare id or any YouTube link. */
export function youtubeId(raw: string): string | null {
  const v = raw.trim()
  if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v
  const m = /(?:v=|youtu\.be\/|embed\/|shorts\/)([A-Za-z0-9_-]{11})/.exec(v)
  return m ? m[1] : null
}
