// Port of ClubsTest.kt
import { describe, expect, it } from 'vitest'
import { Clubs } from './Clubs'
import { EspnParser } from './EspnParser'
import { fixture } from './Fixtures'
import { follow } from './Follows'
import { EventState, Leagues, Sport, SportEvent, SportKind, Team } from './Model'

const match = (id: string, start: number, state: EventState, home = '1', league = 'ned.1') =>
  new SportEvent(id, Sport.SOCCER, league, '', start, start + 1, state, '', new Team(home, 'Club ' + home, 'C' + home, 'C' + home, [], null, null), new Team('99', 'Away', 'Away', 'AWA', [], null, null))

const ajax = [follow(1, 'FOOTBALL:139', 'Ajax', 'https://x/139.png')]

describe('ClubsTest', () => {
  it('theSeasonOfAClubInEveryCompetition', () => {
    const season = EspnParser.soccer(fixture('club-season.json'))
    expect(season.map((e) => e.league)).toEqual(['club.friendly', 'ned.1', 'ned.1', 'ned.1', 'ned.1', 'ned.1'])
    expect(season[1]!.leagueName).toBe(Leagues.of('ned.1')!.name)
    // The score is an object here, and there is none before the match.
    expect([season[0]!, season[3]!, season[4]!, season[5]!].map((e) => [e.home!.score, e.away!.score])).toEqual([[null, null], [0, 0], [2, 1], [4, 0]])
    expect(Clubs.results(season).map((e) => e.id)).toEqual(['401875507', '401875520', '401875528'])
    expect(Clubs.coming(season).map((e) => e.id)).toEqual(['401934397', '401875499', '401875492'])
    const club = Clubs.of(ajax)[0]!
    expect(season.every((e) => Clubs.plays(club, e))).toBe(true)
  })

  it('anAmericanSeasonHasItsLeague', () => {
    const season = EspnParser.other(fixture('club-season-nba.json'), Leagues.of('nba')!)
    expect(season.map((e) => e.league)).toEqual(['nba', 'nba'])
    expect(new Set([season[0]!.home!.score, season[0]!.away!.score])).toEqual(new Set([111, 116]))
  })

  it('theSquadWithItsScorers', () => {
    const squad = EspnParser.squad(fixture('club-squad.json'))
    expect(squad.map((m) => m.role)).toEqual(['KEEPER', 'KEEPER', 'DEFENDER', 'DEFENDER', 'MIDFIELDER', 'MIDFIELDER', 'FORWARD', 'FORWARD'])
    expect(new Set(Clubs.scorers(squad).slice(0, 2).map((m) => m.name))).toEqual(new Set(['Tolu Arokodare', 'Julian Brandt']))
    expect(Clubs.scorers(squad).every((m) => m.goals > 0)).toBe(true)
    expect(squad[0]!.photo).toMatch(/^https:/)
  })

  it('aSquadByLineIsOneList', () => {
    const squad = EspnParser.squad(fixture('club-squad-nhl.json'))
    expect(squad.length).toBe(5)
    expect(squad.every((m) => m.role === null && m.position !== null)).toBe(true)
    expect(Clubs.byRole(squad).map(([role, members]) => [role, members.length])).toEqual([[null, 5]])
  })

  it('todayHasYourClubsFirstThenWhatIsOn', () => {
    const { DONE, LIVE, PRE } = EventState
    const events = [match('done', 10, DONE), match('later', 60, PRE), match('soon', 50, PRE), match('live', 40, LIVE), match('liveKnown', 41, LIVE, '1', 'eng.1'), match('mine', 70, PRE, '139'), match('justDone', 20, DONE)]
    expect(Clubs.today(events, ajax, (e) => e.league === 'eng.1').map((e) => e.id)).toEqual(['mine', 'liveKnown', 'live', 'soon', 'later', 'justDone', 'done'])
  })

  it('whatIsShownStaysWhereItIs', () => {
    const { DONE, LIVE, PRE } = EventState
    const shown = [match('a', 1, LIVE), match('b', 2, PRE)]
    const now = [match('c', 0, LIVE), match('b', 2, LIVE), match('a', 1, DONE)]
    expect(Clubs.refreshed(shown, now).map((e) => [e.id, e.state])).toEqual([['a', DONE], ['b', LIVE], ['c', LIVE]])
  })

  it('onlyClubsAreClubs', () => {
    const follows = ajax.concat(follow(1, 'LEAGUE:ned.1', 'Eredivisie'), follow(1, 'SPORT:FOOTBALL', 'Football'), follow(1, 'DRIVER:max verstappen', 'Max Verstappen'), follow(1, 'BASKETBALL:13', 'Lakers'))
    expect(Clubs.of(follows).map((c) => [c.kind, c.id])).toEqual([[SportKind.FOOTBALL, '139'], [SportKind.BASKETBALL, '13']])
    expect(Clubs.ownFirst([Leagues.of('uefa.champions')!, Leagues.of('ned.1')!]).map((l) => l.code)).toEqual(['ned.1', 'uefa.champions'])
  })
})
