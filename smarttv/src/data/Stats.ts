/** data/Stats.kt: what the stats page shows of a profile, from what it watched. */
import { Genre } from '../core/Taxonomy'
import { getOrPut, maxByOrNull, partition, sortedBy, sortedByDescending, sumOf, takeLast } from '../kit/collections'
import type { Card } from './Catalog'
import { LIVE, minutesOf, type WatchedEntity } from './db/UserDatabase'

/** A day (Kotlin's LocalDate); months count from 1. */
export interface Day {
  readonly year: number
  readonly month: number
  readonly day: number
}
/** Kotlin's YearMonth; months count from 1. */
export interface Month {
  readonly year: number
  readonly month: number
}

/** Counted from here on. */
export const STATS_FIRST: Day = { year: 2027, month: 1, day: 1 }
export const STATS_MONTHS = 12

/** Times are in minutes. What is no longer in the catalog counts in the totals, and has no name to be listed with. */
export interface Stats {
  readonly minutes: number
  readonly live: number
  readonly films: number
  readonly episodes: number
  /** Monday first. */
  readonly weekdays: readonly number[]
  /** Every month from the first one with something in it, the last [STATS_MONTHS] of them. */
  readonly months: ReadonlyArray<readonly [Month, number]>
  readonly titles: ReadonlyArray<readonly [Card, number]>
  readonly channels: ReadonlyArray<readonly [string, number]>
  readonly genres: ReadonlyArray<readonly [Genre, number]>
  readonly longest: readonly [Day, number] | null
  /** Days in a row with something watched, at most. */
  readonly streak: number
  /** The most episodes of one series in one go. */
  readonly binge: readonly [Card, number] | null
}

export const statsEmpty = (s: Stats): boolean => s.minutes === 0 && s.films === 0 && s.episodes === 0

/** Days since 1970 of a date as the calendar has it, so that the next day is one more whatever the clock does. */
const dayNumber = (d: Date): number => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000

function most<K, T>(minutes: Map<K, number>, n: number, what: (key: K) => T | null | undefined): Array<[T, number]> {
  const out: Array<[T, number]> = []
  for (const [k, v] of sortedByDescending(Array.from(minutes.entries()).filter((it) => it[1] > 0), (it) => it[1])) {
    const it = out.length < n ? what(k) : null
    if (it !== null && it !== undefined) out.push([it, v])
  }
  return out
}

/** `Stats.of`, in the device's own time. */
export function statsOf(watched: readonly WatchedEntity[], cards: ReadonlyMap<string, Card>): Stats {
  const add = <K>(map: Map<K, number>, key: K, minutes: number) => map.set(key, (map.get(key) ?? 0) + minutes)
  // A sitting past midnight belongs to the evening it began.
  const perDay = new Map<number, number>()
  watched.forEach((w) => {
    if (minutesOf(w) > 0) add(perDay, dayNumber(new Date(w.start * 60_000)), minutesOf(w))
  })
  const days = sortedBy(Array.from(perDay.entries()), (it) => it[0])
  const weekdays = [0, 0, 0, 0, 0, 0, 0]
  /** By months since the year 0. */
  const perMonth = new Map<number, number>()
  let streak = 0
  let run = 0
  let before: number | null = null
  days.forEach(([day, minutes]) => {
    const d = new Date(day * 86_400_000)
    weekdays[(d.getUTCDay() + 6) % 7]! += minutes
    add(perMonth, d.getUTCFullYear() * 12 + d.getUTCMonth(), minutes)
    run = before !== null && before + 1 === day ? run + 1 : 1
    streak = Math.max(streak, run)
    before = day
  })
  const months: Array<[Month, number]> = []
  if (perMonth.size > 0) {
    const all = Array.from(perMonth.keys())
    for (let m = Math.min(...all); m <= Math.max(...all); m++) months.push([{ year: Math.floor(m / 12), month: (m % 12) + 1 }, perMonth.get(m) ?? 0])
  }
  const [live, titles] = partition(watched, (w) => w.titleKey.startsWith(LIVE))
  const byKey = (list: readonly WatchedEntity[]): Map<string, number> => {
    const out = new Map<string, number>()
    list.forEach((w) => {
      getOrPut(out, w.titleKey, () => 0)
      add(out, w.titleKey, minutesOf(w))
    })
    return out
  }
  const perTitle = byKey(titles)
  const perGenre = new Map<Genre, number>()
  perTitle.forEach((minutes, key) => Genre.of(cards.get(key)?.genres ?? 0).forEach((g) => add(perGenre, g, minutes)))
  const longest = maxByOrNull(days, (it) => it[1])
  const long = longest === null ? null : new Date(longest[0] * 86_400_000)
  const binge = maxByOrNull(titles.filter((w) => w.titleKey.startsWith('s:') && w.done > 1 && cards.has(w.titleKey)), (w) => w.done)
  return {
    minutes: sumOf(watched, minutesOf), live: sumOf(live, minutesOf),
    films: sumOf(titles.filter((w) => w.titleKey.startsWith('m:')), (w) => w.done),
    episodes: sumOf(titles.filter((w) => w.titleKey.startsWith('s:')), (w) => w.done),
    weekdays, months: takeLast(months, STATS_MONTHS),
    titles: most(perTitle, 5, (k) => cards.get(k)),
    channels: most(byKey(live), 3, (k) => k.slice(LIVE.length)),
    genres: most(perGenre, 5, (g) => g),
    longest: longest === null || long === null ? null : [{ year: long.getUTCFullYear(), month: long.getUTCMonth() + 1, day: long.getUTCDate() }, longest[1]],
    streak,
    binge: binge === null ? null : [cards.get(binge.titleKey) as Card, binge.done],
  }
}
