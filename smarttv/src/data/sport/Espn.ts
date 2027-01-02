import { JsonObj, asObj } from '../../core/Json'
import { distinctBy, sortedBy } from '../../kit/collections'
import { Http } from '../../kit/http'
import { orNull } from '../../kit/scope'
import type { Club, Member } from './Clubs'
import { EspnParser } from './EspnParser'
import { type Fight, UfcParser } from './Fight'
import { Game, type GameStats } from './Game'
import { EventState, F1Standings, League, Leagues, MatchStats, Sport, SportEvent, SportKind, TableGroup, Team } from './Model'
import type { Bout, Tournament } from './Tournament'

const SITE = 'https://site.api.espn.com/apis/site/v2/sports'
// Tables live under /apis/v2: the same path under /apis/site/v2 answers 404.
const CORE = 'https://site.api.espn.com/apis/v2/sports'
// What is known about one fight: how it ended, the numbers and the fighters themselves.
const FIGHTS = 'https://sports.core.api.espn.com/v2/sports/mma'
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

const HALVES = [SportKind.BASKETBALL, SportKind.AMERICAN_FOOTBALL, SportKind.ICE_HOCKEY]

function pathOf(league: League): string {
  return league.path.length > 0 ? league.path : `soccer/${league.code}`
}

function matches(root: JsonObj, league: League): SportEvent[] {
  return league.kind === SportKind.FOOTBALL ? EspnParser.soccer(root, league) : EspnParser.other(root, league)
}

/** Short while a match is on or about to start, so the score keeps up; long when nothing will change. */
function eventsTtl(events: SportEvent[]): number {
  const now = Date.now()
  if (events.some((it) => it.state === EventState.LIVE || (it.state === EventState.PRE && it.start - now < 15 * MINUTE))) return LIVE
  if (events.some((it) => it.state === EventState.PRE && it.start - now < 3 * HOUR)) return 5 * MINUTE
  return 30 * MINUTE
}

/** A minute while it is played, and from an hour and a half before: the line-ups come in then. Half an hour otherwise, but not past that. */
export function summaryTtl(e: SportEvent, now: number): number {
  if (e.state === EventState.LIVE) return LIVE
  if (e.state === EventState.PRE) return Math.min(Math.max(e.start - 90 * MINUTE - now, LIVE), 30 * MINUTE)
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
    const ttl = summaryTtl(event, Date.now())
    return this.cached(`${SITE}/soccer/${event.league}/summary?event=${event.id}`, () => ttl, (it) => EspnParser.summary(it))
  }

  /** The numbers of a basketball, American football or ice hockey game; null for another sport or when ESPN has none. */
  async game(event: SportEvent): Promise<GameStats | null> {
    const league = Leagues.of(event.league)
    if (league === null || !Game.has(league.kind)) return null
    const ttl = summaryTtl(event, Date.now())
    return this.cached(`${SITE}/${pathOf(league)}/summary?event=${event.id}`, () => ttl, (it) => Game.read(it, league.kind))
  }

  /** One fight of the UFC night [t]; null for another night or when ESPN has nothing about it. */
  async fight(t: Tournament, b: Bout): Promise<Fight | null> {
    const ids = b.card?.fighters ?? null
    if (ids === null || t.id.indexOf('ufc.') !== 0) return null
    const at = `${FIGHTS}/leagues/ufc/events/${t.id.slice(4)}/competitions/${b.id}`
    const ttl = () => (b.state === EventState.LIVE ? LIVE : 30 * MINUTE)
    const begun = b.state !== EventState.PRE
    const who = (id: string) => this.cached(`${FIGHTS}/athletes/${id}`, () => 24 * HOUR, (it) => UfcParser.fighter(it))
    const did = (id: string) => (begun ? this.cached(`${at}/competitors/${id}/statistics`, ttl, (it) => UfcParser.numbers(it)) : Promise.resolve(null))
    const [one, two, end, a, z] = await Promise.all([
      who(ids[0]), who(ids[1]), begun ? this.cached(`${at}/status`, ttl, (it) => UfcParser.end(it)) : Promise.resolve(null), did(ids[0]), did(ids[1]),
    ])
    if (one === null && two === null && end === null && (a === null || z === null)) return null
    return { one, two, end, numbers: a !== null && z !== null ? [a, z] : null, titles: [] }
  }

  /** The clubs of [league], by name, to follow one; empty when ESPN can't be reached. */
  async teams(league: League): Promise<Team[]> {
    return (await this.cached(`${SITE}/${pathOf(league)}/teams?limit=200`, () => 24 * HOUR, (it) => {
      const teams = EspnParser.teams(it)
      return teams.length > 0 ? teams : null
    })) ?? []
  }

  /**
   * The tables of [league]; empty for a cup without one or when ESPN can't be reached. A table of years ago, which ESPN
   * still gives for leagues it no longer keeps up, is none.
   */
  async tables(league: League): Promise<TableGroup[]> {
    // By half of the country: without it American football comes in eight small tables.
    const level = HALVES.indexOf(league.kind) >= 0 ? '?level=2' : ''
    const all = (await this.cached(`${CORE}/${pathOf(league)}/standings${level}`, () => 15 * MINUTE, (it) => EspnParser.tables(it))) ?? []
    return all.filter((it) => (it.season ?? 0) >= new Date().getFullYear() - 1)
  }

  /** The round [league] is playing now, or else the next one. */
  async round(league: League): Promise<SportEvent[]> {
    return (await this.cached(`${SITE}/${pathOf(league)}/scoreboard`, eventsTtl, (it) => matches(it, league))) ?? []
  }

  /** What [league] played lately and plays soon: the months around [today], or the days for one that plays every day. */
  async matches(league: League, today: Date = new Date()): Promise<SportEvent[]> {
    const [y, m, d] = [today.getFullYear(), today.getMonth(), today.getDate()]
    const asked = league.daily
      ? [-3, -2, -1, 0, 1, 2, 3].map((n) => basicIsoDate(new Date(y, m, d + n)))
      : [-1, 0, 1].map((n) => basicIsoDate(new Date(y, m + n, 1)).slice(0, 6))
    const all: SportEvent[] = []
    ;(await Promise.all(asked.map((it) => this.cached(`${SITE}/${pathOf(league)}/scoreboard?dates=${it}&limit=200`, eventsTtl, (root) => matches(root, league)))))
      .forEach((list) => (list ?? []).forEach((e) => all.push(e)))
    return sortedBy(distinctBy(all, (it) => it.id), (it) => it.start)
  }

  /** The season of [club], played and to come, in every competition; empty when ESPN has none (rugby). */
  async season(club: Club): Promise<SportEvent[]> {
    const football = club.kind === SportKind.FOOTBALL
    // What is to come is in one list for all competitions. What was played is not complete there: each competition has its own.
    const lists: Array<[string, League | null]> = football ? [[`soccer/all/teams/${club.id}/schedule?fixture=true`, null], [`soccer/all/teams/${club.id}/schedule`, null]] : []
    club.leagues.forEach((it) => lists.push([`${pathOf(it)}/teams/${club.id}/schedule`, it]))
    const all: SportEvent[] = []
    ;(await Promise.all(lists.map(([url, l]) => this.cached(`${SITE}/${url}`, eventsTtl, (it) => (l === null || football ? EspnParser.soccer(it) : EspnParser.other(it, l))))))
      .forEach((list) => (list ?? []).forEach((e) => all.push(e)))
    return sortedBy(distinctBy(all, (it) => it.id), (it) => it.start)
  }

  /** The players of [club] in [league]; empty when ESPN has none. */
  async squad(league: League, club: Club): Promise<Member[]> {
    return (await this.cached(`${SITE}/${pathOf(league)}/teams/${club.id}/roster`, () => 6 * HOUR, (it) => {
      const squad = EspnParser.squad(it)
      return squad.length > 0 ? squad : null
    })) ?? []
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
