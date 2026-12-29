import { JsonObj, asObj } from '../../core/Json'
import { distinctBy } from '../../kit/collections'
import { Http } from '../../kit/http'
import { orNull } from '../../kit/scope'
import { EspnParser } from './EspnParser'
import { EventState, F1Standings, League, Leagues, MatchStats, Sport, SportEvent, SportKind, TableRow, Team } from './Model'
import type { Tournament } from './Tournament'

const SITE = 'https://site.api.espn.com/apis/site/v2/sports'
// Tables live under /apis/v2: the same path under /apis/site/v2 answers 404.
const CORE = 'https://site.api.espn.com/apis/v2/sports'
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const LIVE = MINUTE

interface Entry {
  readonly at: number
  readonly ttl: number
  readonly value: unknown
}

/** At most [permits] jobs at a time (Kotlin's `Semaphore.withPermit`). */
class Semaphore {
  private free: number
  private readonly waiting: Array<() => void> = []

  constructor(permits: number) {
    this.free = permits
  }

  async withPermit<T>(fn: () => Promise<T>): Promise<T> {
    if (this.free > 0) this.free--
    else await new Promise<void>((resolve) => this.waiting.push(resolve))
    try {
      return await fn()
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.free++
    }
  }
}

/** `yyyyMMdd` of a day in the TV's own time zone (Kotlin: `LocalDate.format(BASIC_ISO_DATE)`). */
function basicIsoDate(d: Date): string {
  const p = (n: number, w: number) => String(n).padStart(w, '0')
  return p(d.getFullYear(), 4) + p(d.getMonth() + 1, 2) + p(d.getDate(), 2)
}

/** Short while a match is on or about to start, so the score keeps up; long when nothing will change. */
function eventsTtl(events: SportEvent[]): number {
  const now = Date.now()
  if (events.some((it) => it.state === EventState.LIVE || (it.state === EventState.PRE && it.start - now < 15 * MINUTE))) return LIVE
  if (events.some((it) => it.state === EventState.PRE && it.start - now < 3 * HOUR)) return 5 * MINUTE
  return 30 * MINUTE
}

/**
 * Scores, tables and F1 results from ESPN's free JSON API (unofficial, no key). Answers are kept in
 * memory for a minute while something is live and longer otherwise. A failed request gives the last
 * answer we had, or nothing. Only [events] says so when not one league could be reached: no answer is not "no matches".
 *
 * A day is a JavaScript `Date` (its date in the TV's time zone) where Kotlin has a `LocalDate`.
 */
export class Espn {
  private readonly http: Http
  private readonly cache = new Map<string, Entry>()

  /** One request per league: a few at a time is plenty and keeps ESPN friendly. */
  private readonly gate = new Semaphore(8)

  constructor(http: Http) {
    // A request that hangs does not hold up the others behind it.
    this.http = http.withTimeout(15_000)
  }

  /**
   * Matches of the leagues in [Leagues.soccer] on [date], plus the sessions of the current Grand Prix weekend.
   * Today also those in [Leagues.other]: other days are only asked for repeats, which are football.
   * Throws when there is no answer at all, not even an older one.
   */
  async events(date: Date = new Date()): Promise<SportEvent[]> {
    const day = basicIsoDate(date)
    const soccer = Leagues.soccer.map((lg: League) =>
      this.cached(`${SITE}/soccer/${lg.code}/scoreboard?dates=${day}`, eventsTtl, (it) => EspnParser.soccer(it, lg)),
    )
    // F1 by date only answers on the days of the weekend itself; without a date it gives the current
    // or next Grand Prix, which is what today wants.
    const f1Url = day === basicIsoDate(new Date()) ? `${SITE}/racing/f1/scoreboard` : `${SITE}/racing/f1/scoreboard?dates=${day}`
    const f1 = this.cached(f1Url, eventsTtl, (it) => EspnParser.f1(it))
    // American sports are listed under the day it is there: a night game that starts at 01:30 here is yesterday's.
    const american = new Date(Date.now() - 10 * HOUR).toISOString().slice(0, 10).replace(/-/g, '')
    const other = day !== basicIsoDate(new Date()) ? [] : Leagues.other.map((lg: League) =>
      this.cached(`${SITE}/${lg.path}/scoreboard?dates=${lg.kind === SportKind.RUGBY ? day : american}`, eventsTtl, (it) => EspnParser.other(it, lg)),
    )
    const all = await Promise.all(soccer.concat([f1], other))
    if (all.every((list) => list === null)) throw new Error('no scoreboard could be reached')
    const out: SportEvent[] = []
    all.forEach((list) => (list ?? []).forEach((e) => out.push(e)))
    return out
  }

  /** The tennis tournaments being played and the next UFC night. A big tournament is a big answer, so not every minute. */
  async tournaments(now: number = Date.now()): Promise<Tournament[]> {
    const ttl = (all: Tournament[]): number => all.some((t) => {
      const s = t.session(now)
      return s !== null && s.start - now < 15 * MINUTE && s.state(now) !== EventState.DONE
    }) ? 4 * MINUTE : 30 * MINUTE
    const tennis = ['atp', 'wta'].map((tour) => this.cached(`${SITE}/tennis/${tour}/scoreboard`, ttl, (it) => EspnParser.tennis(it)))
    const ufc = this.cached(`${SITE}/mma/ufc/scoreboard`, ttl, (it) => EspnParser.ufc(it))
    const all: Tournament[] = []
    ;(await Promise.all(tennis.concat([ufc]))).forEach((list) => (list ?? []).forEach((t) => all.push(t)))
    // A tournament for men and women is in both lists, each time whole.
    return distinctBy(all, (it) => it.id)
  }

  /** Stats, goals and red cards of a soccer match; null for F1 or when ESPN has nothing. */
  async summary(event: SportEvent): Promise<MatchStats | null> {
    if (event.sport !== Sport.SOCCER) return null
    const ttl = event.state === EventState.LIVE ? LIVE : 30 * MINUTE
    return this.cached(`${SITE}/soccer/${event.league}/summary?event=${event.id}`, () => ttl, (it) => EspnParser.summary(it))
  }

  /** The clubs of [league], by name, to follow one; empty when ESPN can't be reached. */
  async teams(league: League): Promise<Team[]> {
    const path = league.path.length > 0 ? league.path : `soccer/${league.code}`
    return (await this.cached(`${SITE}/${path}/teams?limit=100`, () => 24 * HOUR, (it) => {
      const teams = EspnParser.teams(it)
      return teams.length > 0 ? teams : null
    })) ?? []
  }

  /** The league table of [league] ("ned.1"); empty for cups without one or when ESPN can't be reached. */
  async table(league: string): Promise<TableRow[]> {
    return (await this.cached(`${CORE}/soccer/${league}/standings`, () => 15 * MINUTE, (it) => EspnParser.table(it))) ?? []
  }

  async f1Standings(): Promise<F1Standings | null> {
    return this.cached(`${CORE}/racing/f1/standings`, () => 6 * HOUR, (it) => {
      const s = EspnParser.f1Standings(it)
      return s.drivers.length > 0 ? s : null
    })
  }

  private async cached<T>(url: string, ttl: (value: T) => number, parse: (root: JsonObj) => T | null): Promise<T | null> {
    const hit = this.cache.get(url)
    const now = Date.now()
    if (hit !== undefined && now - hit.at < hit.ttl) return hit.value as T
    const root = await this.gate.withPermit(() => this.get(url))
    let fresh: T | null = null
    if (root !== null) {
      try {
        fresh = parse(root)
      } catch (e) {
        fresh = null
      }
    }
    if (fresh === null) return hit === undefined ? null : (hit.value as T)
    this.cache.set(url, { at: now, ttl: ttl(fresh), value: fresh })
    return fresh
  }

  private async get(url: string): Promise<JsonObj | null> {
    // Only "accept": it is one of the headers a page may send without asking ESPN first (no preflight).
    return orNull(async () => asObj(await (await this.http.get(url, { headers: { accept: 'application/json' } })).json()))
  }
}
