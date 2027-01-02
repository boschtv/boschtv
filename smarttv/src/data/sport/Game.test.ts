import { describe, expect, it } from 'vitest'
import { gameGroups, periodName } from '../../ui/GameStats'
import { asObj } from '../../core/Json'
import { onDark } from './EspnParser'
import { fixture } from './Fixtures'
import { Game } from './Game'
import { SportKind } from './Model'

/** GameTest.kt: what ESPN's summary of a basketball, American football or ice hockey game says. */
describe('GameTest', () => {
  const nba = Game.read(fixture('summary-nba.json'), SportKind.BASKETBALL)!
  const nfl = Game.read(fixture('summary-nfl.json'), SportKind.AMERICAN_FOOTBALL)!
  const nhl = Game.read(fixture('summary-nhl.json'), SportKind.ICE_HOCKEY)!
  const numbers = (g: typeof nba): string[] => gameGroups(g, (k) => k).reduce<string[]>((all, it) => all.concat(it.lines.map((l) => `${l.label} ${l.home} ${l.away}`)), [])

  it('basketball has its points by quarter, the chance to win and every player', () => {
    expect(nba.home.periods).toEqual([31, 23, 34, 27])
    expect(nba.away.periods).toEqual([23, 34, 14, 26])
    expect([nba.home.record, nba.away.record]).toEqual(['20-13', '8-27'])
    expect(nba.chance[0]).toEqual({ at: 0, home: 0.889 })
    expect(nba.chance[nba.chance.length - 1]).toEqual({ at: 4, home: 1 })
    expect(nba.best.map((it) => [it.what, it.home?.name, it.home?.value, it.away?.name, it.away?.value])).toEqual([
      ['points', 'Joe', '20', 'Mathurin', '20'],
      ['rebounds', 'Duren', '11', 'Queen', '10'],
      ['assists', 'Jenkins', '7', 'Queen', '6'],
    ])
    expect(nba.scores).toEqual([])
    const players = nba.home.tables[0]!
    expect(players.columns).toEqual(['MIN', 'PTS', 'REB', 'AST', '3P', '+/-'])
    expect([players.rows[0]!.name, players.rows[0]!.number, players.rows[0]!.values]).toEqual(['I. Joe', '17', ['31', '20', '4', '4', '1-5', '+20']])
  })

  it('American football has who scored, and the sacks of the side that made them', () => {
    expect(nfl.scores.length).toBe(9)
    expect([nfl.scores[8]!.period, nfl.scores[8]!.clock, nfl.scores[8]!.home, nfl.scores[8]!.homeScore, nfl.scores[8]!.awayScore]).toEqual([4, '3:27', false, 9, 26])
    expect(nfl.home.tables.map((it) => it.what)).toEqual(['passing', 'rushing', 'receiving', 'defending'])
    const all = numbers(nfl)
    // Atlanta lost the ball to four sacks and Tampa Bay to one.
    expect(all).toContain('game_sacks 1 4')
    expect(all).toContain('game_penalty_yards 106 70')
    expect(all).toContain('game_third_downs 3/11 10/17')
    expect(all).toContain('game_ball_time 20:50 39:10')
    // Neither side went for it on a fourth down.
    expect(all.some((it) => it.indexOf('game_fourth_downs') === 0)).toBe(false)
  })

  it('ice hockey has its goals with the score they made, and the goalkeepers apart', () => {
    expect(nhl.chance).toEqual([])
    expect(nhl.scores.map((it) => `${it.period} ${it.homeScore}-${it.awayScore}`).slice(-1)).toEqual(['3 2-4'])
    expect(nhl.scores[0]).toEqual({ period: 2, clock: '4:03', home: true, player: 'Emil Heineman', homeScore: 1, awayScore: 0 })
    expect(nhl.best.map((it) => it.what)).toEqual(['points', 'saves'])
    expect(nhl.away.tables.map((it) => it.what)).toEqual(['skaters', 'goalies'])
    expect(numbers(nhl)).toContain('game_power_play 0/1 1/3')
  })

  it('a game without numbers, and a sport that has none', () => {
    expect(Game.read(asObj({ boxscore: {}, header: { competitions: [{ competitors: [{ homeAway: 'home', id: '1' }] }] } })!, SportKind.BASKETBALL)).toBeNull()
    expect([SportKind.BASKETBALL, SportKind.ICE_HOCKEY, SportKind.RUGBY, SportKind.FOOTBALL].map((it) => Game.has(it))).toEqual([true, true, false, false])
  })

  it('the logo of an American club is the one for a dark ground', () => {
    const at = 'https://a.espncdn.com/i/teamlogos'
    expect(onDark(at + '/nhl/500/scoreboard/wsh.png')).toBe(at + '/nhl/500-dark/scoreboard/wsh.png')
    expect(onDark(at + '/soccer/500/139.png')).toBe(at + '/soccer/500/139.png')
  })

  it('overtime and the shoot-out have their own names', () => {
    const name = (kind: SportKind, n: number) => periodName(kind, n, (it) => 'Q' + it)
    expect([4, 5, 6].map((n) => name(SportKind.BASKETBALL, n))).toEqual(['Q4', 'OT', '2OT'])
    expect([3, 4, 5].map((n) => name(SportKind.ICE_HOCKEY, n))).toEqual(['3', 'OT', 'SO'])
  })
})
