import { describe, it, expect } from 'vitest'
import { Genre } from '../core/Taxonomy'
import { maskOr } from '../core/Kt'
import type { ProgressEntity } from './db/UserDatabase'
import { alike, daypart, engagement, genreAffinity, genreBase, neighbours, quality, spread } from './Ranking'

describe('RankingTest', () => {
  const day = 86_400_000
  const now = 1_800_000_000_000

  const progress = (contentId: string, titleKey: string, season: number | null, number: number | null, positionMs: number, durationMs: number, finished: boolean, updatedAt: number): ProgressEntity => ({
    profileId: 1, contentId, titleKey, season, number, label: null, image: null, streamId: null, container: null, positionMs, durationMs, finished, updatedAt, changedAt: updatedAt, markedAt: 0,
  })
  const film = (fraction: number, daysAgo: number, finished = false) =>
    progress('m:1', 'm:t1', null, null, Math.trunc(fraction * 6_000_000), 6_000_000, finished, now - daysAgo * day)
  const episode = (n: number, daysAgo: number, finished = true, fraction = 1.0) =>
    progress(`e:${n}`, 's:t1', 1, n, Math.trunc(fraction * 2_400_000), 2_400_000, finished, now - daysAgo * day)

  // ---- how much a title was liked

  it('finishedFilmCountsFully', () => expect(engagement([film(1.0, 0, true)], now)).toBeCloseTo(1, 2))

  it('filmBeingWatchedCountsForPart', () => {
    const w = engagement([film(0.4, 1)], now)
    expect(w > 0.3 && w < 0.6, `positive, less than a finished film: ${w}`).toBe(true)
  })

  it('filmStoppedEarlyAndLeftCountsAgainst', () => expect(engagement([film(0.1, 30)], now)).toBeLessThan(0))

  it('filmStartedYesterdayIsNotHeldAgainstIt', () => expect(engagement([film(0.1, 1)], now)).toBeGreaterThan(0))

  it('seriesGrowsWithEveryEpisode', () => {
    const one = engagement([episode(1, 0)], now)
    const five = engagement([1, 2, 3, 4, 5].map((n) => episode(n, 0)), now)
    expect(one, `${one} < ${five}`).toBeLessThan(five)
    expect(five, `more than a film: ${five}`).toBeGreaterThan(1.2)
  })

  it('oneEpisodeTriedAndLeftCountsAgainst', () =>
    expect(engagement([episode(1, 40, false, 0.3)], now)).toBeLessThan(0))

  it('oldFavouritesFadeButStay', () => {
    const recent = engagement([film(1.0, 1, true)], now)
    const old = engagement([film(1.0, 900, true)], now)
    expect(old, `${old} < ${recent}`).toBeLessThan(recent)
    expect(old, `still counts: ${old}`).toBeGreaterThanOrEqual(0.19)
  })

  // ---- genres against the catalog

  const vec = (...values: Array<[Genre, number]>) => {
    const a = new Array<number>(Genre.entries.length).fill(0)
    values.forEach(([g, v]) => {
      a[g.ordinal] = v
    })
    return a
  }
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

  it('baseSharesAddUpToOne', () => {
    const base = genreBase([Genre.DRAMA.bit, maskOr(Genre.DRAMA.bit, Genre.CRIME.bit), Genre.COMEDY.bit])
    expect(sum(base)).toBeCloseTo(1, 3)
    expect(base[Genre.DRAMA.ordinal] as number).toBeGreaterThan(base[Genre.CRIME.ordinal] as number)
  })

  it('watchingMoreThanTheCatalogExplainsWinsOverWatchingAsMuch', () => {
    // A catalog that is half drama and a little crime; drama and crime watched equally often.
    const base = vec([Genre.DRAMA, 0.5], [Genre.CRIME, 0.05], [Genre.COMEDY, 0.45])
    const taste = genreAffinity(vec([Genre.DRAMA, 5], [Genre.CRIME, 5]), new Array(Genre.entries.length).fill(0), base)
    expect(taste[Genre.CRIME.ordinal], `crime above drama`).toBeGreaterThan(taste[Genre.DRAMA.ordinal] as number)
    expect(taste[Genre.COMEDY.ordinal], `comedy never watched in a catalog full of it`).toBeLessThan(0)
  })

  it('thumbsDownCountAgainstAGenre', () => {
    const none = new Array<number>(Genre.entries.length).fill(0)
    const liked = genreAffinity(vec([Genre.HORROR, 2], [Genre.COMEDY, 4]), none, null)
    const also = genreAffinity(vec([Genre.HORROR, 2], [Genre.COMEDY, 4]), vec([Genre.HORROR, 3]), null)
    expect(also[Genre.HORROR.ordinal] as number).toBeLessThan(liked[Genre.HORROR.ordinal] as number)
    expect(also[Genre.HORROR.ordinal] as number).toBeLessThan(0)
  })

  it('littleHistoryStaysCloseToNeutral', () => {
    const none = new Array<number>(Genre.entries.length).fill(0)
    const first = genreAffinity(vec([Genre.WESTERN, 0.7]), none, null)[Genre.WESTERN.ordinal] as number
    const many = genreAffinity(vec([Genre.WESTERN, 9]), none, null)[Genre.WESTERN.ordinal] as number
    expect(first, `${first} well under ${many}`).toBeLessThan(many / 2)
  })

  // ---- what favourites point to

  it('namedByTwoFavouritesBeatsNamedByOne', () => {
    const near = neighbours([[1, ['a', 'both']], [1, ['b', 'both']]])
    expect(near.get('both') as number).toBeGreaterThan(near.get('a') as number)
  })

  it('higherInTheListCountsMore', () => {
    const near = neighbours([[1, ['first', 'x', 'y', 'last']]])
    expect(near.get('first') as number).toBeGreaterThan(near.get('last') as number)
  })

  it('whatADislikedTitlePointsToCountsAgainst', () => {
    const near = neighbours([[1, ['good']], [-1, ['bad']]])
    expect((near.get('bad') as number) < 0 && (near.get('good') as number) > 0).toBe(true)
  })

  it('nothingKnownGivesNothing', () => expect(neighbours([[1, []]]).size).toBe(0))

  // ---- spreading a row out

  interface T {
    name: string
    genres: number
    kind: number
  }
  const T = (name: string, genres: number, kind = 0): T => ({ name, genres, kind })

  it('lookAlikesAreNotPutSideBySide', () => {
    const crime = maskOr(Genre.CRIME.bit, Genre.DRAMA.bit)
    const ranked: Array<[T, number]> = [[T('c1', crime), 3.0], [T('c2', crime), 2.9], [T('c3', crime), 2.8], [T('comedy', Genre.COMEDY.bit, 1), 2.5]]
    const out = spread(ranked, 4, (it) => it.genres, (it) => it.kind)
    expect((out[0] as T).name).toBe('c1')
    expect((out[1] as T).name).toBe('comedy')
    expect(new Set(out).size).toBe(4)
  })

  it('aWeakTitleIsNotPulledForwardJustForBeingDifferent', () => {
    const crime = Genre.CRIME.bit
    const out = spread([[T('c1', crime), 3.0], [T('c2', crime), 2.9], [T('odd', Genre.MUSIC.bit, 1), 0.5]] as Array<[T, number]>, 3, (it) => it.genres, (it) => it.kind)
    expect(out.map((it) => it.name)).toEqual(['c1', 'c2', 'odd'])
  })

  it('sameGenresAndKindAreFullyAlike', () => expect(alike(Genre.CRIME.bit, 0, Genre.CRIME.bit, 0)).toBeCloseTo(1, 3))

  // ---- small things

  it('partsOfTheWeek', () => {
    expect(daypart(new Date(2026, 10, 30, 10, 0))).toBe(0) // a Monday morning
    expect(daypart(new Date(2026, 10, 30, 20, 0))).toBe(1)
    expect(daypart(new Date(2026, 10, 30, 23, 30))).toBe(2)
    expect(daypart(new Date(2026, 10, 29, 10, 0))).toBe(3) // a Sunday morning
  })

  it('ratingAroundNeutral', () => {
    expect(quality(8.2)).toBeGreaterThan(0.8)
    expect(quality(5.0)).toBeLessThan(-0.5)
    expect(quality(0.0) < 0 && quality(0.0) > -0.3).toBe(true)
  })
})
