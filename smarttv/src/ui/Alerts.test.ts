// alertText in every kind of change, and scoreLine (the Kotlin tests have none of them).
import { describe, expect, it } from 'vitest'
import { LiveChannel } from '../data/LiveChannels'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { Driver, EventState, F1Session, Moment, MomentKind, SessionKind, Sport, SportEvent, Team } from '../data/sport/Model'
import { alertWords } from './AlertCard'
import { hm } from '../player/TimelineClock'
import { alertText, scoreLine } from './Alerts'

const { Change } = MatchAlerts

const team = (name: string, short: string, score: number | null) => new Team(name, name, short, short, [], null, score)
const event = (h: number | null, a: number | null, moments: Moment[] = []) =>
  new SportEvent('7', Sport.SOCCER, 'ned.1', 'Eredivisie', 0, 0, EventState.LIVE, "24'", team('Ajax', 'AJA', h), team('PSV', 'PSV', a), null, null, moments)
const channel = new LiveChannel('ziggo2', 'Ziggo Sport 2', null, [], 2, [])
const alert = (e: SportEvent, c: MatchAlerts.Change, sure = true, ch: LiveChannel | null = channel) => new MatchAlerts.Alert(e, c, ch, sure)

describe('alertText', () => {
  it('kick-off: what it is, then the league and the channel', () => {
    expect(alertText(alert(event(0, 0), Change.KickOff))).toEqual(['Kick-off · Ajax - PSV', 'Eredivisie · Ziggo Sport 2'])
  })

  it('before the start: when it starts', () => {
    expect(alertText(alert(event(null, null), Change.Soon))).toEqual(['Starts at ' + hm(0) + ' · Ajax - PSV', 'Eredivisie · Ziggo Sport 2'])
  })

  it('a channel that is only a guess is not named', () => {
    expect(alertText(alert(event(0, 0), Change.KickOff, false))).toEqual(['Kick-off · Ajax - PSV', 'Eredivisie'])
    expect(alertText(alert(event(0, 0), Change.KickOff, true, null))[1]).toBe('Eredivisie')
  })

  it('a goal: the side, and who when ESPN has said', () => {
    const goal = new Moment(MomentKind.GOAL, "23'", 'Taylor', true, null, true)
    expect(alertText(alert(event(1, 0, [goal]), new Change.Scored(goal)))).toEqual(["⚽ Goal AJA · 23' Taylor (P)", 'AJA 1 – 0 PSV · Ziggo Sport 2'])
    const unnamed = new Moment(MomentKind.GOAL, '', '', false, null)
    expect(alertText(alert(event(1, 1), new Change.Scored(unnamed)))).toEqual(['⚽ Goal PSV', 'AJA 1 – 1 PSV · Ziggo Sport 2'])
  })

  it('a red card reads as in the list of moments', () => {
    const red = new Moment(MomentKind.RED, "40'", 'Til', false, null)
    expect(alertText(alert(event(1, 0), new Change.SentOff(red)))).toEqual(["🟥 40' Til", 'AJA 1 – 0 PSV · Ziggo Sport 2'])
  })

  it('half and full time say the score', () => {
    expect(alertText(alert(event(1, 0), Change.HalfTime))).toEqual(['Half time', 'AJA 1 – 0 PSV'])
    expect(alertText(alert(event(2, 0), Change.FullTime))).toEqual(['Full time', 'AJA 2 – 0 PSV'])
  })

  it('without the score: the match in its place', () => {
    const goal = new Moment(MomentKind.GOAL, "23'", 'Taylor', true, null)
    const quiet = (c: MatchAlerts.Change) => alertText(new MatchAlerts.Alert(event(1, 0, [goal]), c, channel, true, 'CARD', false))
    expect(quiet(new Change.Scored(goal))).toEqual(["⚽ Goal AJA · 23' Taylor", 'Ajax - PSV · Ziggo Sport 2'])
    expect(quiet(Change.HalfTime)).toEqual(['Half time', 'Ajax - PSV'])
    expect(quiet(Change.FullTime)).toEqual(['Full time', 'Ajax - PSV'])
  })

  it('a race: who won, or just that it is over', () => {
    const f1 = new SportEvent('9', Sport.F1, 'f1', 'F1', 0, 0, EventState.DONE, '', null, null, new F1Session('Abu Dhabi GP', SessionKind.RACE, 0, 'Race', null, []))
    expect(alertText(alert(f1, new Change.Finished(new Driver(1, 'Max Verstappen', 'VER', null))))).toEqual(['Max Verstappen wins', 'Abu Dhabi GP · Race'])
    expect(alertText(alert(f1, new Change.Finished(null)))).toEqual(['Full time', 'Abu Dhabi GP · Race'])
    expect(alertText(alert(f1, Change.KickOff, false, null))[0]).toBe('Started · Abu Dhabi GP · Race')
  })
})

describe('scoreLine', () => {
  it('writes the short names and the score, nil for no score yet', () => {
    expect(scoreLine(event(null, null))).toBe('AJA 0 – 0 PSV')
    expect(scoreLine(event(3, 1))).toBe('AJA 3 – 1 PSV')
  })

  it('a blank short name falls back to the name', () => {
    const e = new SportEvent('1', Sport.SOCCER, 'x', 'X', 0, 0, EventState.LIVE, '', team('Heracles', ' ', 0), team('Elche', '', 2))
    expect(scoreLine(e)).toBe('Heracles 0 – 2 Elche')
  })
})

describe('alertWords', () => {
  it('what happened, and who or what it is about', () => {
    const goal = new Moment(MomentKind.GOAL, "23'", 'Taylor', true, null, true)
    const red = new Moment(MomentKind.RED, "40'", '', false, null)
    expect(alertWords(alert(event(0, 0), Change.KickOff))).toEqual(['Kick-off', 'Ajax - PSV'])
    expect(alertWords(alert(event(1, 0, [goal]), new Change.Scored(goal)))).toEqual(['⚽ Goal', "23' Taylor (P)"])
    expect(alertWords(alert(event(1, 1), new Change.Scored(new Moment(MomentKind.GOAL, '', '', false, null))))).toEqual(['⚽ Goal', 'PSV'])
    expect(alertWords(alert(event(1, 0), new Change.SentOff(red)))).toEqual(['🟥 Red card', "40' PSV"])
    expect(alertWords(alert(event(1, 0), Change.FullTime))).toEqual(['Full time', 'Ajax - PSV'])
  })
})
