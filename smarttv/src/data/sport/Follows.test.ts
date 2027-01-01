import { describe, expect, it } from 'vitest'
import { Follows, follow, type Follow } from './Follows'
import { EventState, F1Session, Leagues, SessionKind, Sport, SportEvent, SportKind, Team } from './Model'

describe('FollowsTest', () => {
  const team = (id: string) => new Team(id, `Club ${id}`, `C${id}`, `C${id}`, [], null, null)
  const match = (id: string, home: string, away: string, state: EventState = EventState.PRE, league: string = 'ned.1') =>
    new SportEvent(id, league !== 'ned.1' ? Sport.OTHER : Sport.SOCCER, league, '', 0, 1, state, '', team(home), team(away))

  it('keptAndReadBack', () => {
    const list = [follow(1, 'FOOTBALL:6', 'Club\t6', 'https://x/6.png', true), follow(2, 'DRIVER:max verstappen', 'Max Verstappen')]
    expect(Follows.parse(Follows.lines(list))).toEqual([{ ...list[0]!, name: 'Club 6' }, list[1]!])
    expect(Follows.parse('')).toEqual([])
  })

  it('followedFirstUntilOver', () => {
    const all = [match('a', '1', '2', EventState.LIVE), match('b', '3', '4'), match('c', '5', '6'), match('d', '6', '7', EventState.DONE)]
    const mine = [follow(1, 'FOOTBALL:6', 'Club 6')]
    expect(Follows.first(all, mine, (it) => it).map((it) => it.id)).toEqual(['c', 'a', 'b', 'd'])
    expect(Follows.first(all, [], (it) => it)).toEqual(all)
  })

  it('chosenSportsBeforeTheOthers', () => {
    const all = [match('nfl', '1', '2', EventState.PRE, 'nfl'), match('over', '3', '4', EventState.DONE), match('voetbal', '5', '6'), match('nba', '7', '8', EventState.PRE, 'nba')]
    const order = (...f: Follow[]) => Follows.first(all, f, (it) => it).map((it) => it.id)
    const football = follow(1, Follows.sportKey(SportKind.FOOTBALL), 'FOOTBALL')
    expect(order(football)).toEqual(['voetbal', 'nfl', 'nba', 'over'])
    // A club you follow still goes before a whole sport.
    expect(order(football, follow(1, 'BASKETBALL:8', 'Club 8'))).toEqual(['nba', 'voetbal', 'nfl', 'over'])
    expect(Array.from(Follows.sports([football, follow(1, 'BASKETBALL:8', 'Club 8')]))).toEqual([SportKind.FOOTBALL])
    expect(Follows.concerns(all[2]!, [football])).toBe(false)
  })

  it('numbersArePerSport', () => {
    const mine = [follow(1, 'FOOTBALL:6', 'Club 6')]
    expect(Follows.concerns(match('a', '6', '2'), mine)).toBe(true)
    expect(Follows.concerns(match('a', '6', '2', EventState.PRE, 'nba'), mine)).toBe(false)
  })

  it('driversDriveInEverySession', () => {
    const race = new SportEvent('r', Sport.F1, 'f1', '', 0, 1, EventState.PRE, '', null, null, new F1Session('GP', SessionKind.RACE, 0, 'Race', null, []))
    expect(Follows.concerns(race, [follow(1, Follows.driverKey('Max Verstappen'), 'Max Verstappen')])).toBe(true)
    expect(Follows.concerns(race, [follow(1, 'FOOTBALL:6', 'Club 6')])).toBe(false)
  })

  it('aWholeCompetition', () => {
    const eredivisie = Leagues.toFollow.find((it) => it.code === 'ned.1')!
    const whole = follow(1, Follows.leagueKey(eredivisie), 'Eredivisie')
    const club = follow(1, 'FOOTBALL:6', 'Club 6')
    expect(Follows.isLeague(whole)).toBe(true)
    expect(Follows.isLeague(club)).toBe(false)
    expect(Follows.leagueOf(whole)).toBe(eredivisie)
    expect(Follows.sportOf(whole)).toBe(SportKind.FOOTBALL)
    expect(Follows.concerns(match('a', '1', '2'), [whole])).toBe(true)
    expect(Follows.concerns(match('a', '1', '2', EventState.PRE, 'nba'), [whole])).toBe(false)
    // A club you follow goes first, then its competition, then the rest; what is over does not.
    const all = [match('nba', '1', '2', EventState.PRE, 'nba'), match('over', '3', '4', EventState.DONE), match('b', '3', '4'), match('c', '5', '6')]
    expect(Follows.first(all, [whole, club], (it) => it).map((it) => it.id)).toEqual(['c', 'b', 'nba', 'over'])
    // What was chosen for the club goes before what was chosen for the competition.
    expect(Follows.closest(all[3]!, [whole, club])).toEqual([club])
    expect(Follows.closest(all[2]!, [whole, club])).toEqual([whole])
    expect(Follows.closest(all[0]!, [whole, club])).toEqual([])
  })

  it('logosOfCompetitions', () => {
    const eredivisie = Leagues.of('ned.1')!
    expect(eredivisie.logo(true)).toContain('/soccer/500-dark/11.png')
    expect(eredivisie.logo(false)).toContain('/soccer/500/11.png')
    expect(Leagues.of('rugby.worldcup')!.logo(true)).toBeNull()
    expect(Leagues.of('pdc')).toBeNull()
  })
})
