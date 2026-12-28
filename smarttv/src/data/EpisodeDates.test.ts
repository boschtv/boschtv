import { describe, expect, it } from 'vitest'
import { Card } from './Catalog'
import { EpisodeDates, isoDay, parseDay, type AirDate, type DatedEpisode } from './EpisodeDates'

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
})
