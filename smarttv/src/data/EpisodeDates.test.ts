import { describe, expect, it } from 'vitest'
import { Card } from './Catalog'
import { EpisodeDates, episodeCard, episodeName, fullDay, isoDay, parseDay, soonWord, type AirDate, type DatedEpisode } from './EpisodeDates'

describe('EpisodeDatesTest', () => {
  const day = (text: string) => parseDay(text)!
  const today = day('2026-12-27')
  const series = (key: string) => new Card(key, 2, key, null, null, null, 0, 0, 0, 0, 0, 0, null)
  const ep = (key: string, season: number, number: number, on: string, here: boolean = false, seen: boolean = false): DatedEpisode =>
    ({ series: series(key), airs: { season, number, day: day(on), name: `Part ${number}`, still: '' }, here, seen })

  it('lines', () => {
    const a: AirDate = { season: 2, number: 9, day: today, name: 'Heads | Tails', still: '/x.jpg' }
    expect(EpisodeDates.parse(EpisodeDates.line(a))).toEqual(a)
    expect(EpisodeDates.parse('asked=1766800000000')).toBe(null)
    expect(EpisodeDates.parse('')).toBe(null)
  })

  /** TMDB's day, put right by TVmaze: the moment of a channel, and Apple TV's day that TMDB has too early. */
  it('better', () => {
    const better = (tmdb: string, maze: string | null, at: string | null = null, apple = false, hours = 1) => isoDay(EpisodeDates.better(
      day(tmdb), maze === null ? null : { season: 2, number: 10, day: day(maze), at: at === null ? null : Date.parse(at) }, apple,
      (ms) => Math.floor((ms + hours * 3600_000) / 86_400_000)))
    // Stick: Apple's own date is the 30th.
    expect(better('2026-12-29', '2026-12-30', null, true)).toBe('2026-12-30')
    expect(better('2026-12-30', '2026-12-30', null, true)).toBe('2026-12-30')
    expect(better('2026-12-30', '2026-12-29', null, true)).toBe('2026-12-30')
    // Another streaming service: TMDB's.
    expect(better('2026-12-29', '2026-12-30')).toBe('2026-12-29')
    // The Gilded Age: Sunday evening in New York is Monday here.
    expect(better('2026-12-20', '2026-12-20', '2026-12-21T02:00:00Z')).toBe('2026-12-21')
    expect(better('2026-12-20', '2026-12-20', '2026-12-21T02:00:00Z', false, -5)).toBe('2026-12-20')
    // TVmaze does not have it, or counts the episodes in another way.
    expect(better('2026-12-29', null, null, true)).toBe('2026-12-29')
    expect(better('2026-12-29', '2027-01-06', null, true)).toBe('2026-12-29')
    expect(better('2026-12-20', '2026-12-27', '2026-12-28T02:00:00Z')).toBe('2026-12-20')
  })

  /** Oldest day first, one tile per series; not the specials, nor what is too long ago or too far ahead. */
  it('days', () => {
    const all = [
      ep('B', 1, 3, '2026-12-31'), ep('A', 4, 1, '2026-12-31'), ep('A', 4, 2, '2026-12-31'), ep('A', 4, 3, '2026-12-31'),
      ep('A', 3, 10, '2026-12-20'), ep('A', 3, 9, '2026-12-19'), ep('A', 0, 1, '2026-12-28'), ep('B', 1, 9, '2027-02-08'),
    ]
    const days = EpisodeDates.days(all, today)
    expect(days.map((it) => isoDay(it[0]))).toEqual(['2026-12-20', '2026-12-31'])
    expect(days[1]![1].map((it) => [it.series.key, it.first.airs.number, it.last.airs.number])).toEqual([['A', 1, 3], ['B', 3, 3]])
  })

  /** One tile per series: what you missed in the last days before what is still to come. */
  it('next', () => {
    const all = [
      ep('A', 1, 1, '2026-12-26', true), ep('A', 1, 2, '2027-01-02'),
      ep('B', 1, 1, '2026-12-26', true, true), ep('B', 1, 2, '2026-12-28'),
      ep('C', 1, 1, '2026-12-22'), ep('C', 1, 2, '2026-12-29'),
    ]
    expect(EpisodeDates.next(all, today).map(([on, t]) => `${isoDay(on)} ${t.series.key} ${t.first.airs.number}`))
      .toEqual(['2026-12-26 A 1', '2026-12-28 B 2', '2026-12-29 C 2'])
  })

  /** On the calendar's own tile: today and the six days after it, a series twice on a day once. */
  it('thisWeek', () => {
    const on = (days: string[]) => EpisodeDates.thisWeek(days.map((d, i) => ep('A', 1, i + 1, d)), today)
    const day = (ahead: number) => isoDay(today + ahead)
    expect(on([day(-1), day(7)])).toBe(0)
    expect(on([day(-1), day(0), day(0), day(6), day(7)])).toBe(2)
  })

  /** Not out, or not on this line: that is what the tile says, and OK does not open the series. */
  it('waits', () => {
    const tile = (first: DatedEpisode, last: DatedEpisode = first) => ({ series: first.series, first, last })
    expect(EpisodeDates.waits(tile(ep('A', 1, 2, '2026-12-28')))).toBe(true)
    expect(EpisodeDates.waits(tile(ep('A', 1, 1, '2026-12-26')))).toBe(true)
    expect(EpisodeDates.waits(tile(ep('A', 1, 1, '2026-12-26', true)))).toBe(false)
    expect(EpisodeDates.waits(tile(ep('A', 1, 1, '2026-12-26', false, true)))).toBe(false)
    // Two together, and the first of them is here.
    expect(EpisodeDates.waits(tile(ep('A', 1, 1, '2026-12-26', true), ep('A', 1, 2, '2026-12-26')))).toBe(false)
    expect(episodeName(tile(ep('A', 1, 2, '2026-12-28')))).toBe('')
    const plain = ep('A', 1, 2, '2026-12-28')
    const named = { ...plain, airs: { ...plain.airs, name: 'The Long Drive' } }
    expect(episodeName(tile(named))).toBe('The Long Drive')
    expect(episodeName(tile(named, ep('A', 1, 3, '2026-12-28')))).toBe('')
  })

  it('what a tile says', () => {
    const says = (on: string, here = false) => {
      const first = ep('A', 1, 2, on, here)
      const card = episodeCard({ series: first.series, first, last: first }, today, true)
      return [card.soon ? soonWord(card.soon, today) : null, card.label]
    }
    expect(says('2026-12-28')).toEqual(['Tomorrow', 'Monday · S1 E2'])
    expect(says('2026-12-30')).toEqual(['In 3 days', 'Wednesday · S1 E2'])
    expect(says('2027-01-14')).toEqual(['In 18 days', '14 January · S1 E2'])
    expect(says('2026-12-26')).toEqual(['Not here yet', 'Yesterday · S1 E2'])
    expect(says('2026-12-27', true)).toEqual([null, 'Today · S1 E2 · Ready to watch'])
    expect(fullDay(day('2026-12-29'))).toBe('Tuesday 29 December')
  })
})
