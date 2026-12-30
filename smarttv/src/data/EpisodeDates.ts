/**
 * When the episodes of your series come out.
 *
 * Differences from Kotlin: a `LocalDate` is its epoch day (days since 1 January 1970), with [parseDay],
 * [isoDay] and [today] for what Kotlin asks of `LocalDate`; `Dispatchers.IO` is gone.
 */
import { plural, t } from '../ui/Texts'
import { Texts } from '../ui/Texts'
import { Mutex, Scope, orNull } from '../kit/scope'
import { associate, distinct, distinctBy, groupBy, sortedBy, sortedWith } from '../kit/collections'
import { isBlank, toIntOrNull } from '../kit/strings'
import type { Card, Catalog } from './Catalog'
import { episodeAt, type Library } from './Library'
import type { Profiles } from './Profiles'
import type { Trends } from './Trends'
import { Watching } from './Watching'
import type { EpisodeEntity } from './db/Entities'

/** How long after the app came to the screen [EpisodeCalendar.look] begins. */
const LOOK_AFTER_MS = 3000

/** An episode of a series as TMDB has it, with the day it comes out ([EpisodeDates.better]). */
export interface AirDate {
  season: number
  number: number
  day: number
  name: string
  still: string
}

/** When TVmaze says an episode comes out: the day where it is made, and the moment itself (ms) for a channel (a streaming service gives none). */
export interface MazeDate {
  season: number
  number: number
  day: number
  at: number | null
}

/** An episode on the calendar. [here]: this line has it; [seen]: watched to the end, or one after it was. */
export interface DatedEpisode {
  series: Card
  airs: AirDate
  here: boolean
  seen: boolean
}

/** An episode you cannot watch yet: the epoch day it comes out (or came out, and this line has it not), which one it is, and its name. */
export interface Soon {
  day: number
  code: string
  name: string
}

/** The episodes of one series that come out on one day: a tile on the calendar. */
export interface DayTile {
  series: Card
  first: DatedEpisode
  last: DatedEpisode
}

const two = (n: number) => (n < 10 ? '0' + n : String(n))

/** `LocalDate.toString()`: "2026-12-27". */
export function isoDay(day: number): string {
  const d = new Date(day * 86_400_000)
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`
}

/** `LocalDate.parse`: null for anything that is not a day that exists. */
export function parseDay(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!m) return null
  const day = Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000)
  return isoDay(day) === text ? day : null
}

/** `LocalDate.now()`, on the TV's own clock. */
export function today(now: number = Date.now()): number {
  const d = new Date(now)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

/**
 * Pure rules, the same in both apps; [Trends.fetchAirDates] asks for the dates and [EpisodeCalendar] knows which
 * series are yours and what of them this line has.
 */
export const EpisodeDates = {
  /** How far back the calendar goes, and how far ahead. */
  BACK: 7,
  AHEAD: 42,
  /** In the row on the home screen: an episode of up to this many days ago you did not see yet. */
  RECENT: 3,

  /** Whether there is nothing to watch of [tile] yet: not out, or out and not on this line. */
  waits(tile: DayTile): boolean {
    return !tile.last.seen && !tile.first.here
  },

  /** How an episode is kept in a list of [Trends]; the name last, as it can hold anything. */
  line(a: AirDate): string {
    return `${isoDay(a.day)}|${a.season}|${a.number}|${a.still}|${a.name}`
  },

  /**
   * The day an episode comes out here. TMDB only has a day, filled in by volunteers: the one in America, and for many
   * series of Apple TV a day too early. So TVmaze ([maze]) is asked too:
   *  - it knows the moment: the day that is here ([dayOf]: on the TV's own clock);
   *  - a series of Apple TV ([apple]) it has a day later: that day;
   *  - anything else, and dates further apart (another way of counting the episodes): TMDB's.
   */
  better(tmdb: number, maze: MazeDate | null, apple: boolean, dayOf: (at: number) => number = today): number {
    if (maze === null || Math.abs(maze.day - tmdb) > 1) return tmdb
    if (maze.at !== null) return dayOf(maze.at)
    return apple && maze.day === tmdb + 1 ? maze.day : tmdb
  },

  parse(line: string): AirDate | null {
    const all = line.split('|')
    if (all.length < 5) return null
    const day = parseDay(all[0])
    const season = toIntOrNull(all[1])
    const number = toIntOrNull(all[2])
    if (day === null || season === null || number === null) return null
    return { season, number, day, name: all.slice(4).join('|'), still: all[3] }
  },

  near(day: number, today: number): boolean {
    return day - today >= -EpisodeDates.BACK && day - today <= EpisodeDates.AHEAD
  },

  /**
   * The calendar: per day, oldest first, one tile per series (a daily soap can have two on a day, and some
   * services put a whole season up at once). Specials (season 0) are left out: few lines have them.
   */
  days(all: readonly DatedEpisode[], today: number): Array<[number, DayTile[]]> {
    const byDay = groupBy(all.filter((e) => e.airs.season > 0 && EpisodeDates.near(e.airs.day, today)), (e) => e.airs.day)
    return sortedBy(Array.from(byDay.entries()), (e) => e[0]).map(([day, eps]): [number, DayTile[]] => {
      const tiles = Array.from(groupBy(eps, (e) => e.series.key).values()).map((of): DayTile => {
        const sorted = sortedWith(of, (a, b) => a.airs.season - b.airs.season || a.airs.number - b.airs.number)
        return { series: sorted[0].series, first: sorted[0], last: sorted[sorted.length - 1] }
      })
      return [day, sortedBy(tiles, (x) => x.series.title)]
    })
  },

  /**
   * For the row on the home screen, one tile per series: its first episode of the last days you did not see, else
   * its next one. The soonest first.
   */
  next(all: readonly DatedEpisode[], today: number): Array<[number, DayTile]> {
    const days = EpisodeDates.days(all.filter((e) => !e.seen && e.airs.day >= today - EpisodeDates.RECENT), today)
    const flat: Array<[number, DayTile]> = []
    for (const [day, tiles] of days) for (const tile of tiles) flat.push([day, tile])
    return distinctBy(flat, (x) => x[1].series.key)
  },

  /** How many tiles the calendar has from [today] up to and including six days on. */
  thisWeek(all: readonly DatedEpisode[], today: number): number {
    return EpisodeDates.days(all, today).filter(([day]) => day >= today && day <= today + 6).reduce((n, [, tiles]) => n + tiles.length, 0)
  },
}

const names: { [key: string]: Intl.DateTimeFormat } = {}

/** A day's name in the app's language (`getDisplayName(TextStyle.FULL, …)`). */
export function dayName(day: number, field: 'weekday' | 'month'): string {
  const d = new Date(day * 86_400_000)
  const lang = Texts.language
  const format = names[lang + field] || (names[lang + field] = new Intl.DateTimeFormat(lang, { [field]: 'long' }))
  // Noon on the same calendar day where the TV is, so no time zone option is needed.
  return format.format(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12))
}

/** "Today", "Tomorrow", "Yesterday", "Thursday"; further away the date: "14 January". */
export function dayWord(day: number, today: number): string {
  const days = day - today
  if (days === 0) return t('today').trim()
  if (days === 1) return t('tomorrow').trim()
  if (days === -1) return t('yesterday').trim()
  if (days >= -6 && days <= 6) {
    const name = dayName(day, 'weekday')
    return name.charAt(0).toUpperCase() + name.slice(1)
  }
  return `${new Date(day * 86_400_000).getUTCDate()} ${dayName(day, 'month')}`
}

/** "S2 E9", or "S2 E1–8" when they come out together. */
export function episodeCode(tile: DayTile): string {
  const a = tile.first.airs
  const b = tile.last.airs
  const first = t('episode_code', a.season, a.number)
  const same = a === b || (a.season === b.season && a.number === b.number && a.day === b.day && a.name === b.name && a.still === b.still)
  if (same) return first
  return a.season === b.season ? `${first}–${b.number}` : first + ' – ' + t('episode_code', b.season, b.number)
}

/** The word on the picture of an episode you cannot watch yet: "Tomorrow", "In 3 days"; out already: "Not here yet". */
export function soonWord(s: Soon, today: number): string {
  const days = s.day - today
  return days <= 0 ? t('episode_not_here') : days === 1 ? t('tomorrow').trim() : plural('in_n_days', days)
}

/** "Thursday 14 January". */
export function fullDay(day: number): string {
  const name = dayName(day, 'weekday')
  return `${name.charAt(0).toUpperCase() + name.slice(1)} ${new Date(day * 86_400_000).getUTCDate()} ${dayName(day, 'month')}`
}

/** An episode's own name; "" for several together, and for a name that only counts ("Episode 10"). */
export function episodeName(tile: DayTile): string {
  const a = tile.first.airs
  const b = tile.last.airs
  if (a.season !== b.season || a.number !== b.number) return ''
  const counts = ' ' + a.number
  return a.name.slice(-counts.length) === counts ? '' : a.name.trim()
}

/**
 * The tile of an episode: the series' name with the episode's own picture, where there is one. Under it the day (when
 * [dated]: not on the calendar itself, where it stands beside it), which episode, and whether you can watch it already.
 * One you cannot watch yet has [Card.soon], which puts that on the picture; what is said there is not said again below.
 */
export function episodeCard(tile: DayTile, today: number, dated = false): Card {
  const on = tile.first.airs.day
  const soon: Soon | null = EpisodeDates.waits(tile) ? { day: on, code: episodeCode(tile), name: episodeName(tile) } : null
  const state = soon === null && !tile.last.seen ? t('episode_ready') : null
  // "Tomorrow" is on the picture already.
  const day = !dated ? null : soon !== null && on === today + 1 ? fullDay(on).split(' ')[0] : dayWord(on, today)
  const art = isBlank(tile.first.airs.still) ? tile.series.wideImage : tile.first.airs.still
  // Without the progress of the series: a bar here would be of another episode.
  const label = [day, episodeCode(tile), state].filter((x): x is string => x !== null).join(' · ')
  return tile.series.copy({ label, wideImage: art, progress: tile.last.seen ? 1 : null, soon })
}

/** The episode calendar of the active profile: its series, when their episodes come out, and which of them this line has. */
export class EpisodeCalendar {
  private readonly asking = new Mutex()
  /** The day [list] was last asked for: what it says of today is of that day. */
  private listedOn: number | null = null

  constructor(
    private readonly library: Library,
    private readonly catalog: Catalog,
    private readonly trends: Trends,
    private readonly profiles: Profiles,
    private readonly scope: Scope,
  ) {}

  /** From what is stored: nothing is waited for. A series never asked about is asked for afterwards; the screens then rebuild. */
  async list(): Promise<DatedEpisode[]> {
    this.listedOn = today()
    const keys = await this.library.calendarSeries()
    let unknown = false
    for (const key of keys) if (!(await this.trends.knowsAirDates(key))) unknown = true
    if (unknown) this.scope.launch(async () => { await orNull(() => this.refresh()) })
    const dates: Array<[string, AirDate[]]> = []
    for (const key of keys) {
      const list = await this.trends.airDates(key)
      if (list.length > 0) dates.push([key, list])
    }
    const series = await this.catalog.byKeys(dates.map((d) => d[0]))
    const out: DatedEpisode[] = []
    for (const [key, list] of dates) {
      const card = series.get(key)
      if (card === undefined) continue
      const has = associate(await this.catalog.episodes(key), (it) => [episodeAt(it.season, it.number), true])
      const seen = await this.library.seenUpTo(key)
      for (const a of list) {
        const at = episodeAt(a.season, a.number)
        out.push({ series: card, airs: a, here: has.has(at), seen: at <= seen })
      }
    }
    return out
  }

  /** Asks for the dates that are due, for every profile; and for a series with a new episode out, whether this line has it by now. */
  refresh(): Promise<void> {
    return this.asking.withLock(async () => {
      let news = false
      const keys: string[] = []
      for (const id of await this.profiles.ids()) keys.push(...(await this.library.calendarSeries(id)))
      for (const key of distinct(keys)) {
        await Watching.awaitIdle()
        news = (await this.trends.fetchAirDates(key)) || news
        await this.askMissing(key)
      }
      if (news) this.library.changed()
    })
  }

  /**
   * The app came to the screen, perhaps after days in the background: asks only for the series of this profile that
   * wait for an episode that is out. On another day than the rows were made, "Today" and "Tomorrow" are made again.
   */
  look(): Scope {
    return this.scope.launch(async (s) => {
      await s.delay(LOOK_AFTER_MS) // the screen itself first
      if (this.listedOn !== null && this.listedOn !== today()) this.library.changed()
      await this.asking.withLock(async () => {
        for (const key of (await orNull(() => this.library.calendarSeries())) ?? []) {
          await Watching.awaitIdle()
          await orNull(() => this.askMissing(key))
        }
      })
    })
  }

  /** Series [key] has the episodes [added] since now ([Catalog.newEpisodes]): the screens rebuild when the calendar has one of them. */
  async arrived(key: string, added: readonly EpisodeEntity[]): Promise<void> {
    const dates = await this.trends.airDates(key)
    if (dates.some((a) => added.some((e) => e.season === a.season && e.number === a.number))) this.library.changed()
  }

  /** Reads the list of series [key] again, at most once an hour, when an episode of it is out that this line did not have. */
  private async askMissing(key: string): Promise<void> {
    const day = today()
    const out = (await this.trends.airDates(key)).filter((a) => a.day <= day)
    if (out.length === 0) return
    const has = associate(await this.catalog.episodes(key), (it) => [episodeAt(it.season, it.number), true])
    if (out.some((a) => !has.has(episodeAt(a.season, a.number)))) await this.catalog.detail(key, 3600_000)
  }
}
