/**
 * Differences from Kotlin: a Kotlin `LongRange` is a [LongRange] here (`first` and `last`, as `a..b` has them);
 * the `User-Agent` header is left out (a browser cannot set it); the caches are plain Maps; `segments` and
 * `typicalOf` (internal in Kotlin) are public, for the tests.
 */
import { Regex } from '../core/Kt'
import { type JsonObj, asObj } from '../core/Json'
import { Http } from '../kit/http'
import { Cancelled } from '../kit/scope'
import { maxByOrNull, sorted } from '../kit/collections'
import { isBlank } from '../kit/strings'

/** Kotlin's `a..b`. */
export interface LongRange {
  readonly first: number
  readonly last: number
}

const range = (first: number, last: number): LongRange => ({ first, last })

/** Where an episode's intro and recap are, and where its credits start, in this file's own timeline. */
export class Segments {
  constructor(
    readonly intro: LongRange | null,
    readonly recap: LongRange | null,
    readonly creditsAt: number | null,
  ) {}
}

/**
 * Intro, recap and credits times from two community databases: TheIntroDB (by TMDB id) and IntroDB
 * (by IMDb id, looked up through TMDB). Community times are sometimes wrong, so they are combined with
 * care:
 *  - Intro and recap: whatever a source has is used, also a single submission; only when the two
 *    sources clearly disagree and neither has clearly more people behind it is there no button
 *    (better no button than one that skips story).
 *  - Credits: the latest start any reliable source gives. Later is always safe (the countdown starts a
 *    little after the credits); earlier could cut off the end of an episode.
 *  - The series as a whole: an episode whose credits stray much earlier than its neighbours' is moved to
 *    the series' usual length, and a lone intro with the series' usual length is accepted.
 * All times are counted in this file's own timeline: credits from the end, so a slightly longer or
 * shorter file still lines up.
 */
export class SkipTimes {
  private readonly cache = new Map<string, Segments>()
  private readonly theIntroDbCache = new Map<string, JsonObj>()
  private readonly introDbCache = new Map<string, JsonObj>()
  private readonly imdbIds = new Map<string, string>()
  private readonly tmdb = new Regex('^s:t(\\d+)')

  constructor(
    private readonly http: Http,
    private readonly tmdbToken: string,
  ) {}

  async forEpisode(titleKey: string, season: number, episode: number, durationMs: number): Promise<Segments | null> {
    const id = this.tmdb.find(titleKey)?.groupValues[1]
    if (id === undefined) return null
    const cacheKey = `${id}/${season}/${episode}`
    const hit = this.cache.get(cacheKey)
    if (hit) return hit
    const a = await this.theIntroDb(id, season, episode, durationMs)
    const imdb = await this.imdbId(id)
    const b = imdb !== null ? await this.introDb(imdb, season, episode) : null
    if (a === null && b === null) return null
    const s = this.segments(a, b, durationMs, await this.typicalCredits(id, season, episode), await this.typicalIntro(id, season, episode))
    this.cache.set(cacheKey, s)
    return s
  }

  // ---- fetching ----

  private async json(url: string, auth: boolean = false): Promise<JsonObj | null> {
    try {
      const headers: Record<string, string> = auth ? { Authorization: 'Bearer ' + this.tmdbToken } : {}
      return asObj(await this.http.json(url, { headers }))
    } catch (e) {
      if (e instanceof Cancelled) throw e
      return null
    }
  }

  private async theIntroDb(id: string, season: number, episode: number, durationMs: number = 0): Promise<JsonObj | null> {
    const key = `${id}/${season}/${episode}`
    const hit = this.theIntroDbCache.get(key)
    if (hit) return hit
    const url = `https://api.theintrodb.org/v4/media?tmdb_id=${id}&season=${season}&episode=${episode}&details=true` +
      (durationMs > 0 ? `&duration_ms=${durationMs}` : '')
    const o = await this.json(url)
    if (o !== null) this.theIntroDbCache.set(key, o)
    return o
  }

  private async introDb(imdb: string, season: number, episode: number): Promise<JsonObj | null> {
    const key = `${imdb}/${season}/${episode}`
    const hit = this.introDbCache.get(key)
    if (hit) return hit
    const o = await this.json(`https://api.introdb.app/segments?imdb_id=${imdb}&season=${season}&episode=${episode}`)
    if (o !== null) this.introDbCache.set(key, o)
    return o
  }

  /** IntroDB only knows IMDb ids; TMDB translates (once per series). Needs a TMDB token. */
  private async imdbId(tmdbId: string): Promise<string | null> {
    if (isBlank(this.tmdbToken)) return null
    const known = this.imdbIds.get(tmdbId)
    if (known !== undefined) return known === '' ? null : known
    const imdb = (await this.json(`https://api.themoviedb.org/3/tv/${tmdbId}/external_ids`, true))?.str('imdb_id') ?? ''
    this.imdbIds.set(tmdbId, imdb)
    return imdb === '' ? null : imdb
  }

  // ---- the series as a whole (TheIntroDB, neighbouring episodes) ----

  private async neighbours(id: string, season: number, episode: number): Promise<JsonObj[]> {
    const out: JsonObj[] = []
    for (const e of [episode - 2, episode - 1, episode + 1, episode + 2]) {
      if (e < 1) continue
      const o = await this.theIntroDb(id, season, e)
      if (o !== null) out.push(o)
    }
    return out
  }

  /** How long this series' credits usually run, from start to the end of the episode. */
  private async typicalCredits(id: string, season: number, episode: number): Promise<number | null> {
    const tails: number[] = []
    for (const o of await this.neighbours(id, season, episode)) {
      const t = this.creditsTail(o)
      if (t !== null) tails.push(t)
    }
    return this.typicalOf(tails)
  }

  /** How long this series' intro usually lasts. */
  private async typicalIntro(id: string, season: number, episode: number): Promise<number | null> {
    const lengths: number[] = []
    for (const o of await this.neighbours(id, season, episode)) {
      const b = this.best(o, 'intro')
      const l = b !== null ? this.length(b) : null
      if (l !== null) lengths.push(l)
    }
    return this.typicalOf(lengths)
  }

  /** Only a series that is really consistent has a pattern: neighbours within 10 seconds of each other. */
  typicalOf(values: number[]): number | null {
    if (values.length < 2) return null
    const s = sorted(values)
    return s[s.length - 1] - s[0] <= 10_000 ? s[Math.floor(s.length / 2)] : null
  }

  // ---- reading one source ----

  /** Entries of one kind, without "0-0" (which means: this episode has none). */
  private candidates(o: JsonObj, kind: string): JsonObj[] {
    const out: JsonObj[] = []
    for (const x of o.list(kind)) {
      const e = asObj(x)
      if (e !== null && ((e.long('start_ms') ?? 0) !== 0 || (e.long('end_ms') ?? 0) !== 0)) out.push(e)
    }
    return out
  }

  private subs(e: JsonObj): number {
    return e.long('submission_count') ?? 0
  }

  private agreed(e: JsonObj): boolean {
    return this.subs(e) >= 2 || (e.double('confidence') ?? 0) >= 0.7
  }

  private best(o: JsonObj, kind: string): JsonObj | null {
    return maxByOrNull(this.candidates(o, kind).filter((e) => this.agreed(e)), (e) => this.subs(e))
  }

  private length(e: JsonObj): number | null {
    const end = e.long('end_ms')
    return end === null ? null : end - (e.long('start_ms') ?? 0)
  }

  /** IntroDB has one object per kind (outro for credits), not a list; 0-0 also means none. */
  private single(o: JsonObj | null, kind: string): JsonObj | null {
    const e = o?.obj(kind) ?? null
    return e !== null && ((e.long('start_ms') ?? 0) !== 0 || (e.long('end_ms') ?? 0) !== 0) ? e : null
  }

  /** Time from the start of TheIntroDB's credits to the end of its measured release, if plausible. */
  private creditsTail(o: JsonObj): number | null {
    const measured = o.long('group_duration_ms')
    if (measured === null || measured <= 0) return null
    const start = this.best(o, 'credits')?.long('start_ms') ?? null
    if (start === null) return null
    const tail = measured - start
    return tail >= 10_000 && tail <= 15 * 60_000 ? tail : null
  }

  // ---- combining ----

  segments(theIntroDb: JsonObj | null, introDb: JsonObj | null, duration: number, typicalTail: number | null = null, typicalIntroLength: number | null = null): Segments {
    const known = duration > 0

    const opening = (kind: string, maxLength: number, maxShare: number, typicalLength: number | null = null): LongRange | null => {
      const same = (x: JsonObj, y: JsonObj) =>
        Math.abs((x.long('start_ms') ?? 0) - (y.long('start_ms') ?? 0)) <= 10_000 && Math.abs((x.long('end_ms') ?? 0) - (y.long('end_ms') ?? 0)) <= 10_000
      const fits = (e: JsonObj) => {
        if (typicalLength === null) return false
        const l = this.length(e)
        return l !== null && Math.abs(l - typicalLength) <= 3_000
      }
      // A single submission counts too: in practice the times that were missing were lone ones that were
      // right (The Rings of Power 3x6). Within TheIntroDB the best-supported entry goes first, then one
      // with the series' usual length, then whatever there is.
      let a: JsonObj | null = null
      if (theIntroDb !== null) {
        const cands = this.candidates(theIntroDb, kind)
        a = this.best(theIntroDb, kind) ?? cands.find(fits) ?? maxByOrNull(cands, (e) => this.subs(e))
      }
      const b = this.single(introDb, kind)
      let pick: JsonObj | null
      if (a !== null && b !== null) {
        if (same(a, b)) pick = a
        else if (this.subs(a) >= 2 && this.subs(a) >= 2 * this.subs(b)) pick = a // clearly more people behind one of them
        else if (this.subs(b) >= 2 && this.subs(b) >= 2 * this.subs(a)) pick = b
        else pick = null // they disagree: no button
      } else if (a !== null) pick = a
      else if (b !== null) pick = b
      else pick = null
      if (pick === null) return null
      const start = pick.long('start_ms') ?? 0
      const end = pick.long('end_ms')
      if (end === null) return null
      if (end <= start || end - start > maxLength) return null
      if (known && end > duration * maxShare) return null
      return range(start, end)
    }

    // Credits: every reliable source gives a "time before the end"; the shortest (latest start) wins.
    // Two sources that agree are taken as they are (Severance 1x1: both 1:35, its credits really are
    // longer); otherwise the series pattern may move a stray episode later.
    const own = theIntroDb !== null ? this.creditsTail(theIntroDb) : null
    const outro = this.single(introDb, 'outro')
    let other: number | null = null
    if (outro !== null) {
      const s = outro.long('start_ms')
      const e = outro.long('end_ms')
      if (s !== null && e !== null) other = e - s >= 10_000 && e - s <= 15 * 60_000 ? e - s : null
    }
    const confirmed = own !== null && other !== null && Math.abs(own - other) <= 5_000
    const corrected = !confirmed && typicalTail !== null && (own === null || own - typicalTail > 20_000) ? typicalTail : own
    const tails = [corrected, other].filter((x): x is number => x !== null)
    const tail = tails.length > 0 ? Math.min(...tails) : null
    let credits: number | null = null
    if (known && tail !== null) {
      const at = duration - tail
      credits = at >= duration * 0.6 ? at : null
    }

    return new Segments(
      opening('intro', 3 * 60_000, 0.4, typicalIntroLength),
      opening('recap', 5 * 60_000, 0.3),
      credits,
    )
  }
}
