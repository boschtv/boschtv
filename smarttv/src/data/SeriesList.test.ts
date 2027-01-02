import { describe, expect, it } from 'vitest'
import file from '../../../app/src/main/assets/filmseries.txt?raw'
import { ContentIds, type ProgressEntity } from './db/UserDatabase'
import { SeriesList, type SeriesPlace } from './SeriesList'

describe('SeriesListTest', () => {
  const all = SeriesList.parse(file)

  it('theListIsWhole', () => {
    expect(all.length).toBeGreaterThan(200)
    expect(new Set(all.map((it) => it.id)).size).toBe(all.length)
    expect(all.every((it) => it.keys.length >= 2 && it.name.trim() !== '')).toBe(true)
    expect(all.find((it) => it.id === 1241)!.keys[0]).toBe('m:t671')
  })

  it('onlyWithTwoFilmsOrMore', () => {
    const some = SeriesList.parse('# x\n1|One|10,11\n2|Two|20,21,22\n\nbroken')
    expect(SeriesList.inCatalog(some, new Set(['m:t10', 'm:t20', 'm:t22'])).map((it) => it.id)).toEqual([2])
  })

  it('whatTmdbSplitsInTwoIsOneSeries', () => {
    // "The Ballad of Songbirds & Snakes" is in TMDB's "The Hunger Games Prequel Collection".
    expect(SeriesList.whole(all, 1701563, ['m:t695721', 'm:t1300968', 'm:t9999999']))
      .toEqual([131635, ['m:t70160', 'm:t101299', 'm:t131631', 'm:t131634', 'm:t695721', 'm:t1300968', 'm:t9999999']])
    expect(SeriesList.whole(all, 5, ['m:t0'])).toEqual([5, ['m:t0']])
  })

  it('keys', () => {
    expect(SeriesList.idOf('c:1241')).toBe(1241)
    expect(SeriesList.idOf('m:t1241')).toBe(null)
  })

  it('theNameIsWithoutWhatTmdbPutsBehindIt', () => {
    expect(['The Godfather Collection', 'The Godfather Collectie', 'Der Pate Filmreihe', 'Alien - Saga', 'Collection', 'Star Wars'].map(SeriesList.shortName)).toEqual([
      'The Godfather', 'The Godfather', 'Der Pate', 'Alien', 'Collection', 'Star Wars',
    ])
  })

  it('thePageOpensAtTheFilmYouAreAt', () => {
    const row = (key: string, positionMs: number, finished: boolean) => ({ contentId: ContentIds.movie(key), titleKey: key, positionMs, finished }) as ProgressEntity
    const keys = ['m:t1', 'm:t2', 'm:t3']
    expect(SeriesList.at(keys, [])).toBe(0)
    expect(SeriesList.at(keys, [row('m:t1', 0, true)])).toBe(1)
    // The one being watched comes before an earlier one not seen yet.
    expect(SeriesList.at(keys, [row('m:t1', 0, true), row('m:t3', 40, false)])).toBe(2)
    expect(SeriesList.at(keys, keys.map((k) => row(k, 0, true)))).toBe(0)
    expect(SeriesList.at([], [])).toBe(0)
  })

  const now = 1_800_000_000
  const place = (id: number, liked: number, more: { busy?: boolean; seen?: boolean; daysAgo?: number[] } = {}): SeriesPlace => ({
    id, liked, busy: more.busy ?? false, seen: more.seen ?? false, added: (more.daysAgo ?? [400, 400]).map((it) => now - it * 86_400),
  })
  const to = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

  it('theOneYouAreInTheMiddleOfFirstThoseSeenWholeLast', () => {
    const all = [place(1, 9, { seen: true }), place(2, 1), place(3, 0.5, { busy: true }), place(4, 0.1, { daysAgo: [400, 3] }), place(5, 8, { busy: true, seen: true })]
    expect(SeriesList.order(all, 0, now)).toEqual([3, 4, 2, 1, 5])
  })

  it('theBestChangePlacesEveryDayAndTheOthersStay', () => {
    const all = to(1, 25).map((it) => place(it, 100 - it))
    expect(SeriesList.order(all, 0, now)).toEqual(to(1, 25))
    expect(SeriesList.order(all, 1, now)).toEqual([...to(8, 20), ...to(1, 7), ...to(21, 25)])
    expect(SeriesList.order(all, 2, now)).toEqual([...to(15, 20), ...to(1, 14), ...to(21, 25)])
  })

  it('aNewFilmBringsItsSeriesForwardForThreeWeeks', () => {
    const first = (daysAgo: number[]) => SeriesList.order([place(1, 2), place(2, 1, { daysAgo })], 0, now)[0]
    expect(first([400, 20])).toBe(2)
    expect(first([400, 22])).toBe(1)
    // A catalog put in anew, or without dates, has no new films.
    expect(first([2, 2])).toBe(1)
    expect(SeriesList.order([place(1, 2), { id: 2, liked: 1, busy: false, seen: false, added: [0, now] }], 0, now)[0]).toBe(1)
  })

  it('noMoreThanThreeWithANewFilmNewestFirst', () => {
    const all = [place(9, 50), ...to(1, 5).map((it) => place(it, it, { daysAgo: [400, it] }))]
    expect(SeriesList.order(all, 0, now)).toEqual([1, 2, 3, 9, 5, 4])
  })
})
