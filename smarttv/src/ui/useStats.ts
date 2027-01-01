/** What "Your stats" shows (StatsPage.kt), without its looks: the TV and the phone each draw it in their own way. */
import { useState } from 'react'
import type { Card } from '../data/Catalog'
import { STATS_FIRST, statsEmpty, statsOf, type Day, type Stats } from '../data/Stats'
import { useFlow, useLaunched } from '../kit/hooks'
import { useContainer } from './Components'
import { duration } from './Format'
import { longDate } from './dates'
import { Texts, genreTitle, plural, t } from './Texts'

export interface Figure {
  name: string
  value: string
  about?: string
}

/** Minutes by name. [labels]: what every bar stands for is written with it; with many bars only the highest says so. */
export interface Bars {
  title: string
  bars: ReadonlyArray<readonly [string, number]>
  labels?: boolean
}

export interface StatsPage {
  name: string
  since: string
  empty: boolean
  totals: Figure[]
  /** Over time: standing bars. */
  times: Bars[]
  /** From the most to the least: lying bars. */
  kinds: Bars[]
  facts: Figure[]
  most: ReadonlyArray<readonly [Card, string]>
}

/** "45 min", "3 h 20 min"; from a hundred hours on without the minutes. */
export function howLong(minutes: number): string {
  if (minutes < 60) return t('duration_m', minutes)
  if (minutes >= 6000 || minutes % 60 === 0) return t('duration_h', Math.floor(minutes / 60))
  return duration(minutes * 60)
}

/** As short as fits above a bar: "45 min", "3 h". */
export const about = (minutes: number): string => (minutes < 60 ? t('duration_m', minutes) : t('duration_h', Math.floor((minutes + 30) / 60)))

const dateOf = (d: Day): Date => new Date(d.year, d.month - 1, d.day)
const write = (d: Date, how: Intl.DateTimeFormatOptions): string => d.toLocaleDateString(Texts.language, how)

/** Null until it is read. */
export function useStats(): StatsPage | null {
  const c = useContainer()
  const profile = useFlow(c.profiles.active)
  const household = useFlow(c.household.state)
  const [stats, setStats] = useState<Stats | null>(null)
  useLaunched(async (s) => {
    const watched = await s.guard(c.library.watchedSince(dateOf(STATS_FIRST).getTime()))
    const cards = await s.guard(c.catalog.byKeys(Array.from(new Set(watched.map((w) => w.titleKey)))))
    setStats(statsOf(watched, cards))
  }, [profile?.id, household])
  return stats === null ? null : pageOf(stats, profile?.name ?? t('your_stats'), household.on)
}

function pageOf(s: Stats, name: string, shared: boolean): StatsPage {
  // 1 January 2024 was a Monday.
  const times: Bars[] = [{ title: t('stats_weekdays'), bars: s.weekdays.map((m, i) => [write(new Date(2024, 0, 1 + i), { weekday: 'short' }), m] as const), labels: true }]
  if (s.months.length > 1) {
    const style = s.months.length > 6 ? 'narrow' : 'short'
    times.push({ title: t('stats_months'), bars: s.months.map(([at, m]) => [write(new Date(at.year, at.month - 1, 1), { month: style }), m] as const), labels: s.months.length <= 7 })
  }
  const kinds: Bars[] = []
  if (s.genres.length > 0) kinds.push({ title: t('tab_genres'), bars: s.genres.map(([g, m]) => [genreTitle(g.name), m] as const) })
  if (s.channels.length > 0) kinds.push({ title: t('stats_channels'), bars: s.channels })
  const facts: Figure[] = []
  if (s.longest !== null) {
    const d = dateOf(s.longest[0])
    facts.push({ name: t('stats_longest'), value: howLong(s.longest[1]), about: write(d, { weekday: 'long' }) + ' ' + d.getDate() + ' ' + write(d, { month: 'long' }) })
  }
  if (s.streak > 1) facts.push({ name: t('stats_streak'), value: plural('n_days', s.streak) })
  if (s.binge !== null) facts.push({ name: t('stats_binge'), value: plural('n_episodes', s.binge[1]), about: s.binge[0].title })
  return {
    name,
    since: t(shared ? 'stats_all_devices' : 'stats_this_device', t('stats_since', longDate(dateOf(STATS_FIRST).getTime()))),
    empty: statsEmpty(s),
    totals: [
      { name: t('stats_time'), value: howLong(s.minutes) },
      { name: t('stats_films'), value: String(s.films) },
      { name: t('stats_episodes'), value: String(s.episodes) },
      { name: t('tab_live'), value: howLong(s.live) },
    ],
    times, kinds, facts,
    most: s.titles.map(([card, m]) => [card, howLong(m)] as const),
  }
}
