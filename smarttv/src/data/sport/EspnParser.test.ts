// Port of EspnParserTest.kt
import { describe, expect, it } from 'vitest'
import { JsonObj } from '../../core/Json'
import { sortedBy } from '../../kit/collections'
import { EspnParser } from './EspnParser'
import { at, fixture } from './Fixtures'
import { Football, Pattern, Shirt } from './Football'
import { Formation } from './Formation'
import { EventState, Form, Leagues, LineUp, type MatchStats, Moment, MomentKind, SessionKind, ShotEnd, Sport, Tries } from './Model'

const cl = EspnParser.soccer(fixture('champions-league.json'), Leagues.soccer.find((it) => it.code === 'uefa.champions')!)

describe('EspnParserTest', () => {
  it('championsLeagueScoreboard', () => {
    expect(cl.length).toBe(9)
    const m = cl.find((it) => it.id === '401915367')!
    expect(m.sport).toBe(Sport.SOCCER)
    expect(m.leagueName).toBe('Champions League')
    expect(m.state).toBe(EventState.LIVE)
    expect(m.clock).toBe("53'")
    expect(m.start).toBe(at('2026-12-09T20:00:00Z'))
    expect(m.home!.name).toBe('Arsenal')
    expect(m.home!.score).toBe(2)
    expect(m.away!.name).toBe('Real Madrid')
    expect(m.away!.score).toBe(4)
    expect(m.away!.abbreviation).toBe('RMA')
    expect(m.home!.logo!.startsWith('https://')).toBe(true)
  })

  it('finishedMatchAndNicknames', () => {
    const betis = cl.find((it) => it.id === '401915283')!
    expect(betis.state).toBe(EventState.DONE)
    expect(betis.clock).toBe('FT')
    expect(betis.home!.score).toBe(0)
    const inter = cl.find((it) => it.id === '401915368')!.away!
    expect(inter.name).toBe('Internazionale')
    expect(inter.aliases.indexOf('Inter') >= 0 && inter.aliases.indexOf('Inter Milan') >= 0).toBe(true)
    expect(cl.find((it) => it.id === '401915366')!.away!.aliases.indexOf('Atletico de Madrid') >= 0).toBe(true)
  })

  it('leagueFromTheAnswerWhenNotGiven', () => {
    expect(EspnParser.soccer(fixture('champions-league.json'))[0]!.league).toBe('uefa.champions')
  })

  it('f1WeekendIsOneEventPerSession', () => {
    const s = EspnParser.f1(fixture('f1-abu-dhabi.json'))
    expect(s.map((it) => it.f1!.name)).toEqual(['Practice 1', 'Practice 2', 'Practice 3', 'Qualifying', 'Race'])
    expect(s.every((it) => it.sport === Sport.F1 && it.state === EventState.DONE && it.home === null)).toBe(true)
    const race = s[s.length - 1]!
    expect(race.f1!.grandPrix).toBe('Abu Dhabi Grand Prix')
    expect(race.f1!.circuit).toBe('Yas Marina Circuit')
    expect(race.f1!.kind).toBe(SessionKind.RACE)
    expect(race.start).toBe(at('2026-12-06T13:00:00Z'))
    expect(race.f1!.top.map((it) => it.name)).toEqual(['Max Verstappen', 'Oscar Piastri', 'Kimi Antonelli'])
    expect(race.f1!.top[0]!.country).toBe('Netherlands')
    expect(s[1]!.f1!.number).toBe(2)
  })

  it('sprintWeekend', () => {
    const s = EspnParser.f1(fixture('f1-sao-paulo-sprint.json'))
    expect(s.map((it) => it.f1!.kind)).toEqual([SessionKind.PRACTICE, SessionKind.SPRINT_QUALIFYING, SessionKind.SPRINT, SessionKind.QUALIFYING, SessionKind.RACE])
    expect(s[0]!.f1!.grandPrix).toBe('São Paulo Grand Prix')
  })

  it('eredivisieTable', () => {
    const t = EspnParser.tables(fixture('eredivisie-table.json'))[0]!.rows
    expect(t.length).toBe(18)
    expect(t.map((it) => it.rank)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1))
    const psv = t[0]!
    expect(psv.team).toBe('PSV Eindhoven')
    expect(psv.shortName).toBe('PSV')
    expect([psv.played, psv.won, psv.drawn, psv.lost, psv.goalsFor, psv.goalsAgainst, psv.goalDifference, psv.points]).toEqual([15, 11, 2, 2, 50, 17, 33, 35])
    expect(psv.note).toBe('Champions League')
    expect(t[1]!.team).toBe('Ajax Amsterdam')
  })

  it('matchSummary', () => {
    const s = EspnParser.summary(fixture('summary-arsenal-real.json'))!
    expect(Math.abs(s.home.possession! - 51.7)).toBeLessThanOrEqual(0.01)
    expect([s.home.shots, s.home.onTarget, s.home.corners, s.home.fouls, s.home.yellowCards, s.home.redCards]).toEqual([9, 3, 4, 8, 1, 0])
    expect([s.away.shots, s.away.onTarget, s.away.corners, s.away.fouls]).toEqual([8, 5, 3, 3])
    expect(s.goals.length).toBe(6)
    expect(s.goals.filter((it) => it.home).length).toBe(2)
    const first = s.goals[0]!
    expect(first.scorer).toBe('Kylian Mbappé')
    expect(first.minute).toBe("2'")
    expect(first.home).toBe(false)
    expect(s.goals[s.goals.length - 1]!.minute).toBe("45'+3'")
    expect(s.goals[s.goals.length - 1]!.scorer).toBe('Jude Bellingham')
    expect(s.redCards.length).toBe(0)
  })

  it('lineUps', () => {
    const s = EspnParser.summary(fixture('summary-lineups.json'))!
    const away = s.awayLineUp!
    expect(away.formation).toBe('5-4-1')
    // From the goalkeeper forward, each row from left to right.
    expect(away.rows.map((r) => r.map((it) => it.shortName).join(', ')))
      .toEqual(['K. De Leeuw', 'N. Tjoe-A-On, K. Boogaard, M. Dekker, M. Lemmens, H. ter Avest', 'V. van Crooij, T. Vilhena, C. Twigt, E. Gürbüz', 'D. Haen'])
    expect(away.rows[2]![away.rows[2]!.length - 1]!.off).toBe("59'")
    const on = away.bench.find((it) => it.name === 'Jaden Slory')!
    expect([on.on, on.forName]).toEqual(["59'", 'Eser Gürbüz'])
    expect(s.homeLineUp!.color).toBe('ffffff')
    // Not known yet: no line-up, the rest of the summary as before.
    expect(EspnParser.summary(fixture('summary-arsenal-real.json'))!.homeLineUp).toBe(null)
  })

  it('shotsPassesAndForm', () => {
    const s = EspnParser.summary(fixture('summary-shots.json'))!
    expect([true, false].map((h) => s.shots.filter((it) => it.home === h).length)).toEqual([10, 17])
    expect([s.home.shots, s.away.shots]).toEqual([10, 17])
    expect([true, false].map((h) => s.shots.filter((it) => it.home === h && it.end === ShotEnd.GOAL).length)).toEqual([1, 4])
    // The one against the post went wide.
    expect(s.shots.filter((it) => it.home && it.end === ShotEnd.OFF).length).toBe(5)
    expect(s.home.passes).toEqual(new Tries(373, 443))
    expect(s.home.passes!.percent).toBe(84)
    expect([s.away.crosses, s.away.longBalls, s.away.tackles]).toEqual([new Tries(0, 6), new Tries(17, 37), new Tries(11, 18)])
    expect([s.away.offsides, s.away.saves, s.away.blocked, s.away.interceptions, s.away.clearances]).toEqual([2, 2, 6, 7, 13])
    expect(s.homeForm).toEqual([Form.DRAWN, Form.LOST, Form.LOST, Form.LOST, Form.WON])
    expect(s.awayForm).toEqual([Form.WON, Form.LOST, Form.LOST, Form.LOST, Form.WON])
    expect(s.homeLineUp!.photos).toBe(true)
    // A league without positions: no shots, the rest as before.
    expect(EspnParser.summary(fixture('summary-lineups.json'))!.shots).toEqual([])
  })

  it('fiveMinutesAndShooters', () => {
    expect(["1'", "5'", "6'", "45'+2'", "46'", "90'+6'", "91'"].map((it) => Football.slot(it))).toEqual([0, 0, 1, 8, 9, 17, 18])
    expect(Football.slot('')).toBe(null)
    const s = EspnParser.summary(fixture('summary-shots.json'))!
    const sum = (l: number[]): number => l.reduce((a, b) => a + b, 0)
    expect(Football.perSlot(s, true).length).toBe(18)
    expect([sum(Football.perSlot(s, true)), sum(Football.perSlot(s, false))]).toEqual([10, 17])
    const most = Football.shooters(s)
    expect(most.length).toBe(3)
    expect(most[0]!.shots >= most[1]!.shots && most[1]!.shots >= most[2]!.shots && most[2]!.shots > 1).toBe(true)
  })

  it('marks over the bars: none covers another, and the words only stand where nothing else does', () => {
    const goal = (minute: string, player: string, home = true) => new Moment(MomentKind.GOAL, minute, player, home, null)
    const moments = [goal("20'", 'Kane'), goal("21'", 'Saka'), new Moment(MomentKind.YELLOW, "21'", 'Rice', true, null), goal("90'+4'", 'Messi', false)]
    const s: MatchStats = Object.assign(Object.create(EspnParser.summary(fixture('summary-shots.json'))!) as MatchStats, { moments })
    const home = Football.marks(s, true, 400)
    expect(home.map((it) => it.moment.player)).toEqual(['Kane', 'Saka', 'Rice'])
    ;[86.67, 106.11, 127.11].forEach((x, i) => expect(home[i]!.x).toBeCloseTo(x, 2))
    // Kane's name has room at the left only, Saka's nowhere.
    expect(home.map((it) => it.label)).toEqual(["Kane 20'", null, null])
    expect(home[0]!.before).toBe(true)
    const away = Football.marks(s, false, 400)
    expect(away.length).toBe(1)
    expect([away[0]!.x, away[0]!.label, away[0]!.before]).toEqual([393, "Messi 90'+4'", true])
  })

  it('shirts', () => {
    const of = (id: string, color: string | null, trim: string | null, home = true): Shirt =>
      Football.shirt(new LineUp(null, [], [], color, trim, home, id))
    expect(of('142', 'ff0000', 'ffffff')).toEqual(new Shirt(Pattern.HALVES, '#ff0000', '#ffffff', '#ffffff'))
    // Ajax: a white shirt with a red band, whichever colour comes first.
    const ajax = [of('139', 'ffffff', 'ff0000'), of('139', 'ff0000', 'ffffff')].map((it) => [it.main, it.second])
    expect(ajax[0]).toEqual(ajax[1])
    // Away from home, or without a second colour, nothing is drawn on it.
    expect(of('142', '000000', 'ffffff', false).pattern).toBe(Pattern.PLAIN)
    expect(of('148', 'ffffff', null)).toEqual(new Shirt(Pattern.PLAIN, '#ffffff', '#ffffff', '#1c2340'))
    expect(of('1', null, null).main).toBe('#ffffff')
    expect(Football.keeper(of('1', 'ffff00', null)).main).not.toBe(Football.keeper(of('1', 'ff0000', null)).main)
  })

  it('formations', () => {
    const rows = (formation: string | null, ...p: string[]) =>
      Formation.rows(formation, p.map((it) => [it, it] as const)).slice(1).map((it) => it.join(' ')).join(' | ')
    expect(rows('4-2-3-1', 'G', 'RB', 'LB', 'LM', 'CD-R', 'CD-L', 'AM-R', 'RM', 'F', 'AM', 'AM-L')).toBe('LB CD-L CD-R RB | LM RM | AM-L AM AM-R | F')
    expect(rows('3-1-4-2', 'G', 'RM', 'LM', 'CD', 'CD-R', 'CD-L', 'CM-R', 'SW', 'CF-R', 'CF-L', 'CM-L')).toBe('CD-L CD CD-R | SW | LM CM-L CM-R RM | CF-L CF-R')
    // The one in the middle is the striker, the two behind him are a row of their own.
    expect(rows('3-4-2-1', 'G', 'RM', 'LM', 'CD-L', 'CD', 'CD-R', 'CM-R', 'CM-L', 'F', 'CF-R', 'CF-L')).toBe('CD-L CD CD-R | LM CM-L CM-R RM | CF-L CF-R | F')
    // A formation that does not add up: by position.
    expect(rows('4-3', 'G', 'RB', 'LB', 'CM', 'CD-R', 'CD-L', 'RM', 'LM', 'F', 'RF', 'LF')).toBe('LB CD-L CD-R RB | LM CM RM | LF F RF')
  })

  it('momentsHaveTheirClockTime', () => {
    const s = EspnParser.summary(fixture('summary-arsenal-real-final.json'))!
    const m = s.moments
    expect(m.filter((it) => it.kind === MomentKind.GOAL).length).toBe(6)
    expect(m.filter((it) => it.kind === MomentKind.YELLOW).length).toBe(5)
    const first = m[0]!
    expect(first.kind).toBe(MomentKind.GOAL)
    expect(first.minute).toBe("2'")
    expect(first.player).toBe('Kylian Mbappé')
    expect(first.home).toBe(false)
    expect(first.at).toBe(Date.parse('2026-12-09T20:02:15Z'))
    const card = m.find((it) => it.kind === MomentKind.YELLOW)!
    expect(card.minute).toBe("25'")
    expect(card.home).toBe(true)
    expect(sortedBy(m, (it) => it.at)).toEqual(m)
  })

  it('scoreboardMomentsAndHalfTime', () => {
    const ev = EspnParser.soccer(fixture('scoreboard-europa-halftime.json'))
    const az = ev.find((it) => it.home?.name.startsWith('AZ') === true)!
    expect(az.atBreak).toBe(true)
    expect(az.secondHalf).toBe(true)
    expect(az.copy({ clock: "67'" }).secondHalf).toBe(true)
    expect(az.copy({ clock: "45'+2'" }).secondHalf).toBe(false)
    expect(az.copy({ clock: "12'" }).secondHalf).toBe(false)
    expect(az.moments.map((it) => it.minute)).toEqual(["26'", "29'", "31'", "33'"])
    expect(az.moments.every((it) => it.kind === MomentKind.YELLOW && it.at === null)).toBe(true)
    expect(az.moments[0]!.player).toBe('Ro-Zangelo Daal')
    expect(az.moments[0]!.home).toBe(true)
    const jag = ev.find((it) => it.away?.name.indexOf('Palace') !== undefined && it.away!.name.indexOf('Palace') >= 0)!
    const pen = jag.moments[jag.moments.length - 1]!
    expect(pen.kind).toBe(MomentKind.GOAL)
    expect(pen.penalty).toBe(true)
    expect(pen.minute).toBe("45'+5'")
    expect(jag.moments.filter((it) => it.kind === MomentKind.GOAL).length).toBe(3)
  })

  it('f1Championship', () => {
    const s = EspnParser.f1Standings(fixture('f1-standings.json'))
    expect(s.drivers[0]!.name).toBe('Kimi Antonelli')
    expect(s.drivers[0]!.abbreviation).toBe('ANT')
    expect(s.drivers[0]!.points).toBe(442)
    expect(s.constructors[0]!.name).toBe('Mercedes')
    expect(s.constructors[0]!.points).toBe(736)
    expect(s.constructors[0]!.abbreviation).toBeNull()
  })

  it('tablesOfOtherSports', () => {
    const nba = EspnParser.tables(fixture('nba-table.json'))
    expect(nba.map((it) => it.short)).toEqual(['East', 'West'])
    expect([nba[0]!.name, nba[0]!.seasonName, nba[0]!.season]).toEqual(['Eastern Conference', '2026–27', 2027])
    // ESPN gives them in no order: the seed is the place.
    nba[0]!.rows.forEach((it, i, all) => expect(i === 0 || all[i - 1]!.rank <= it.rank).toBe(true))
    nba[0]!.rows.forEach((it) => expect(it.played > 0 && it.played === it.won + it.lost).toBe(true))
    const hurricanes = EspnParser.tables(fixture('nhl-table.json'))[0]!.rows.find((it) => it.teamId === '7')!
    expect([hurricanes.played, hurricanes.won, hurricanes.lost, hurricanes.lostLate, hurricanes.points]).toEqual([40, 31, 6, 3, 65])
    const bills = EspnParser.tables(fixture('nfl-table.json'))[0]!.rows.find((it) => it.teamId === '2')!
    expect([bills.played, bills.won, bills.lost, bills.drawn]).toEqual([15, 13, 2, 0])
    const prem = EspnParser.tables(fixture('rugby-prem-table.json'))
    expect(prem.length).toBe(1)
    expect(prem[0]!.seasonName).toBe('2026–27')
    const first = prem[0]!.rows[0]!
    expect([first.rank, first.played, first.won, first.drawn, first.lost, first.points]).toEqual([1, 8, 6, 0, 2, 32])
    // A league ESPN no longer keeps up gives the table of years ago.
    expect(EspnParser.tables(fixture('rugby-top14-table.json'))[0]!.season).toBe(2023)
  })

  it('nonsenseGivesNothing', () => {
    expect(EspnParser.soccer(new JsonObj({ events: 'oops' })).length).toBe(0)
    expect(EspnParser.f1(new JsonObj({})).length).toBe(0)
    expect(EspnParser.tables(new JsonObj({})).length).toBe(0)
    expect(EspnParser.summary(new JsonObj({}))).toBeNull()
  })
})
