import { afterEach, describe, expect, it } from 'vitest'
import { MatchAlerts } from './MatchAlerts'
import { EventState, Moment, MomentKind, Sport, SportEvent } from './Model'
import { Scores } from './Scores'

const { Change } = MatchAlerts

describe('ScoresTest', () => {
  afterEach(() => {
    Scores.hide.value = false
    Scores.shown.value = new Set()
  })

  const event = (state: EventState) => new SportEvent('1', Sport.SOCCER, 'ned.1', 'Eredivisie', 0, 1, state, '')
  const goal = new Change.Scored(new Moment(MomentKind.GOAL, "10'", 'X', true, null))

  it('hiddenUntilAskedFor', () => {
    const e = event(EventState.LIVE)
    expect(Scores.visible(e)).toBe(true)
    Scores.hide.value = true
    expect(Scores.visible(e)).toBe(false)
    // Nothing happened yet: the time of the start may be seen.
    expect(Scores.visible(event(EventState.PRE))).toBe(true)
    Scores.toggle(e)
    expect(Scores.visible(e)).toBe(true)
    Scores.toggle(e)
    expect(Scores.visible(e)).toBe(false)
  })

  it('alertsGiveNothingAway', () => {
    const e = event(EventState.LIVE)
    expect(Scores.tells(e, goal)).toBe(true)
    Scores.hide.value = true
    expect(Scores.tells(e, goal)).toBe(false)
    expect(Scores.tells(e, Change.HalfTime)).toBe(true)
    expect(Scores.tells(e, Change.KickOff)).toBe(true)
  })
})
