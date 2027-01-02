import { describe, expect, it } from 'vitest'
import { AlertChoice } from './AlertChoice'
import { type Follow, Follows } from './Follows'
import { MatchAlerts } from './MatchAlerts'
import { Moment, MomentKind, SportKind } from './Model'

const Change = MatchAlerts.Change
const follow = (profile: number, key: string, name: string): Follow => ({ profile, key, name, logo: null, alerts: false })
const goal = new Change.Scored(new Moment(MomentKind.GOAL, "23'", 'Bakker', true, null))
const red = new Change.SentOff(new Moment(MomentKind.RED, "40'", 'Smit', false, null))

describe('AlertChoice (as AlertChoiceTest.kt)', () => {
  it('tells everything until chosen otherwise', () => {
    for (const c of [Change.KickOff, goal, red, Change.HalfTime, Change.FullTime, new Change.Finished(null), Change.Resumed]) expect(new AlertChoice().tells(c)).toBe(true)
    const few = new AlertChoice().with('GOALS', false).with('END', false)
    expect([goal, Change.FullTime, new Change.Finished(null), red].map((c) => few.tells(c))).toEqual([false, false, false, true])
    // The second half of a match you left comes whatever was chosen.
    expect(new AlertChoice([]).tells(Change.Resumed)).toBe(true)
    // The reminder before the start only when asked for, whichever sport.
    expect(new AlertChoice().tells(Change.Soon)).toBe(false)
    expect(new AlertChoice().with('BEFORE', true).tells(Change.Soon)).toBe(true)
    expect(few.with('GOALS', true).with('END', true)).toEqual(new AlertChoice())
  })

  it('is kept and read back', () => {
    const all = new Map([['e:1', new AlertChoice()], ['a:espn|12', new AlertChoice(['GOALS', 'END'], 'LINE', false)], [MatchAlerts.LAST, new AlertChoice([], 'LIST')]])
    expect(AlertChoice.parseAll(AlertChoice.lines(all))).toEqual(all)
    expect(AlertChoice.parseAll('').size).toBe(0)
    expect(AlertChoice.parseAll('e:1\tnonsense\n\t\ne:2\tsg:BANNER:1').size).toBe(0)
    // The same text as the Google TV app writes: a phone and a TV may share it one day.
    expect(new AlertChoice().code()).toBe('sgrhe:CARD:1')
    expect(new AlertChoice().with('BEFORE', true).code()).toBe('bsgrhe:CARD:1')
  })

  it('offers only what a sport has', () => {
    expect(AlertChoice.offered(SportKind.FOOTBALL).length).toBe(6)
    expect(AlertChoice.offered(null).length).toBe(6)
    expect(AlertChoice.offered(SportKind.BASKETBALL)).toEqual(['BEFORE', 'START', 'END'])
    // Only goals the last time: a basketball match would say nothing at all.
    const goals = new AlertChoice(['GOALS'], 'LINE')
    expect(goals.fitting(SportKind.BASKETBALL)).toEqual(new AlertChoice(undefined, 'LINE'))
    expect(goals.fitting(SportKind.FOOTBALL)).toBe(goals)
  })

  it('makes one alert of two choices for one match', () => {
    const quiet = new AlertChoice(['GOALS'], 'LIST', false)
    const card = new AlertChoice(['END'])
    expect(AlertChoice.together([quiet, card], red)).toBeNull()
    expect(AlertChoice.together([quiet, card], goal)?.look).toBe('LIST')
    const both = AlertChoice.together([quiet, new AlertChoice()], goal)
    expect([both?.look, both?.score]).toEqual(['CARD', false])
  })

  it('knows the sport of what you follow', () => {
    expect(Follows.sportOf(follow(1, 'FOOTBALL:6', 'Club 6'))).toBe(SportKind.FOOTBALL)
    expect(Follows.sportOf(follow(1, 'AMERICAN_FOOTBALL:6', 'Club 6'))).toBe(SportKind.AMERICAN_FOOTBALL)
    expect(Follows.sportOf(follow(1, Follows.driverKey('Max Verstappen'), 'Max Verstappen'))).toBe(SportKind.MOTORSPORT)
    expect(MatchAlerts.followKey(follow(2, 'FOOTBALL:6', 'Club 6'))).toBe('f:2:FOOTBALL:6')
  })
})
