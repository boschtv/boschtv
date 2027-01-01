import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Genre } from '../core/Taxonomy'
import { maskOr } from '../core/Kt'
import { Card } from './Catalog'
import { statsEmpty, statsOf } from './Stats'
import type { WatchedEntity } from './db/UserDatabase'

const was = process.env.TZ
beforeAll(() => {
  process.env.TZ = 'Europe/Amsterdam'
})
afterAll(() => {
  process.env.TZ = was
})

const card = (key: string, title: string, ...genres: Genre[]) =>
  new Card(key, 0, title, 2020, null, null, 0, genres.reduce((a, g) => maskOr(a, g.bit), 0), 0, 0, 0, 0, null)
const cards = new Map([card('m:1', 'Alien', Genre.HORROR), card('s:1', 'Friends', Genre.COMEDY, Genre.ROMANCE)].map((it) => [it.key, it]))
const sat = (titleKey: string, at: string, minutes: number, done = 0): WatchedEntity =>
  ({ profileId: 1, titleKey, start: new Date(at).getTime() / 60_000, ms: minutes * 60_000, done, here: true })
const of = (...w: WatchedEntity[]) => statsOf(w, cards)

describe('WatchStatsTest', () => {
  it('nothing watched is empty', () => {
    const s = of()
    expect(statsEmpty(s)).toBe(true)
    expect(s.months).toEqual([])
    expect(s.longest).toBeNull()
  })
  it('counts films, episodes and live TV apart', () => {
    const s = of(sat('m:1', '2027-01-01T20:00', 117, 1), sat('s:1', '2027-01-02T20:00', 66, 3), sat('l:NPO 1', '2027-01-02T18:00', 30))
    expect([s.minutes, s.live, s.films, s.episodes]).toEqual([213, 30, 1, 3])
    expect(s.titles.map((it) => [it[0].title, it[1]])).toEqual([['Alien', 117], ['Friends', 66]])
    expect(s.channels).toEqual([['NPO 1', 30]])
    expect(new Map(s.genres)).toEqual(new Map([[Genre.HORROR, 117], [Genre.COMEDY, 66], [Genre.ROMANCE, 66]]))
    expect(s.binge && [s.binge[0].title, s.binge[1]]).toEqual(['Friends', 3])
  })
  it('an evening past midnight belongs to the day it began, in local time', () => {
    const s = of(sat('m:1', '2027-01-01T00:10', 50), sat('s:1', '2027-01-08T23:50', 100))
    // Both on a Friday.
    expect(s.weekdays).toEqual([0, 0, 0, 0, 150, 0, 0])
    expect(s.longest).toEqual([{ year: 2027, month: 1, day: 8 }, 100])
  })
  it('days in a row, also over the change of the clock', () => {
    expect(of(...['2027-03-27', '2027-03-28', '2027-03-29', '2027-04-02'].map((d) => sat('m:1', d + 'T20:00', 5))).streak).toBe(3)
  })
  it('a month without anything is there too, and only the last twelve', () => {
    expect(of(sat('m:1', '2027-01-05T20:00', 5), sat('m:1', '2027-03-05T20:00', 7)).months)
      .toEqual([[{ year: 2027, month: 1 }, 5], [{ year: 2027, month: 2 }, 0], [{ year: 2027, month: 3 }, 7]])
    const long = of(sat('m:1', '2027-01-05T20:00', 5), sat('m:1', '2028-06-05T20:00', 7)).months
    expect(long.length).toBe(12)
    expect(long[11]![0]).toEqual({ year: 2028, month: 6 })
  })
  it('what left the catalog counts, without a name', () => {
    const s = of(sat('s:9', '2027-01-01T20:00', 90, 4))
    expect([s.minutes, s.episodes]).toEqual([90, 4])
    expect(s.titles).toEqual([])
    expect(s.binge).toBeNull()
  })
})
