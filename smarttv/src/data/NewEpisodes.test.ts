import { describe, it, expect } from 'vitest'
import { EpisodeEntity } from './db/Entities'
import { newEpisodes, newSeason } from './NewEpisodes'

describe('NewEpisodesTest', () => {
  const day = 86_400
  const now = 1_800_000_000
  const ep = (id: string, season: number, added: number) =>
    EpisodeEntity({ id, titleKey: 's:t1', season, number: 1, name: 'x', container: null, durationSecs: 0, image: null, plot: null, addedTs: added })

  it('newSeasonOnAnOldSeries', () => {
    const eps = [ep('1', 1, now - 400 * day), ep('2', 1, now - 400 * day), ep('3', 2, now - 3 * day), ep('4', 2, now - 1 * day)]
    expect(newEpisodes(eps, now)).toEqual(new Set(['3', '4']))
  })

  it('aSeriesPutUpWholeIsNotNewEpisodes', () => {
    const eps = [ep('1', 1, now - 5 * day), ep('2', 2, now - 5 * day + 3600)]
    expect(newEpisodes(eps, now)).toEqual(new Set())
  })

  it('olderThanTwoWeeksIsNotNew', () => {
    const eps = [ep('1', 1, now - 400 * day), ep('2', 2, now - 20 * day)]
    expect(newEpisodes(eps, now)).toEqual(new Set())
  })

  it('unknownDatesSayNothing', () => {
    expect(newEpisodes([ep('1', 1, 0), ep('2', 2, 0)], now)).toEqual(new Set())
  })

  it('aWholeNewSeasonIsANewSeason', () => {
    const eps = [ep('1', 1, now - 400 * day), ep('2', 2, now - 3 * day), ep('3', 2, now - 2 * day)]
    expect(newSeason(eps, newEpisodes(eps, now))).toBe(2)
  })

  it('moreEpisodesOfASeasonAreNotANewSeason', () => {
    const eps = [ep('1', 2, now - 60 * day), ep('2', 2, now - 2 * day)]
    expect(newSeason(eps, newEpisodes(eps, now))).toBeNull()
  })
})
