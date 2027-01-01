import { describe, expect, it } from 'vitest'
import { follow, Follows, type Follow } from './Follows'
import { Leagues, SportKind } from './Model'
import { StatsLeagues } from './StatsLeagues'

const follows = (...codes: string[]): Follow[] => codes.map((it) => follow(1, Follows.leagueKey(Leagues.of(it)!), it))

describe('StatsLeagues', () => {
  it('whatYouFollowStartsOn', () => {
    expect(StatsLeagues.starts(SportKind.FOOTBALL, follows('eng.1', 'ned.1', 'nba'), [], 'nl')).toEqual(['ned.1', 'eng.1'])
    expect(StatsLeagues.starts(SportKind.FOOTBALL, [], ['ned.1', 'uefa.champions'], 'de')).toEqual(['ned.1', 'uefa.champions'])
  })

  it('nothingFollowedStartsWithTheBigOnes', () => {
    expect(StatsLeagues.starts(SportKind.FOOTBALL, follows('nba'), [], 'nl')).toEqual(['ned.1', 'uefa.champions'])
    expect(StatsLeagues.starts(SportKind.FOOTBALL, [], [], 'tr')).toEqual(['eng.1', 'uefa.champions'])
    StatsLeagues.SPORTS.forEach((kind) => expect(StatsLeagues.starts(kind, [], [], 'nl').length).toBeGreaterThan(0))
  })

  it('switchesSurviveSaving', () => {
    const list = [{ profile: 1, code: 'ned.1', on: false }, { profile: 2, code: 'rugby.top14', on: true }]
    expect(StatsLeagues.parse(StatsLeagues.lines(list))).toEqual(list)
    expect(StatsLeagues.parse('')).toEqual([])
    expect(StatsLeagues.parse('x\tned.1\t1\nned.1')).toEqual([])
  })
})
