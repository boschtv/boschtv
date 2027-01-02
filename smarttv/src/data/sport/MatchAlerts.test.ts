// Port of the alerts half of LiveSearchAndAlertsTest.kt (the search half belongs to LiveSearch), plus
// tests of the watching itself, which the Kotlin app has none of.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MutableStateFlow } from '../../kit/flow'
import { Scope } from '../../kit/scope'
import { follow, type Follow } from './Follows'
import type { Prefs } from '../Prefs'
import type { LiveChannel } from '../LiveChannels'
import type { LiveSport } from './LiveSport'
import { AlertChoice } from './AlertChoice'
import { MatchAlerts } from './MatchAlerts'
import { Driver, EventState, F1Session, Moment, MomentKind, SessionKind, Sport, SportEvent, Team } from './Model'

const { Change } = MatchAlerts

const team = (name: string, score: number | null) => new Team(name, name, name.slice(0, 3).toUpperCase(), name.slice(0, 3).toUpperCase(), [], null, score)
const match = (state: EventState, clock: string, h: number | null, a: number | null, moments: Moment[] = []) =>
  new SportEvent('7', Sport.SOCCER, 'ned.1', 'Eredivisie', 0, 0, state, clock, team('Ajax', h), team('PSV', a), null, null, moments)

describe('LiveSearchAndAlertsTest (alerts)', () => {
  it('alerts tell kick-off, goals, red cards, half and full time, once each', () => {
    const pre = match(EventState.PRE, '', null, null)
    expect(MatchAlerts.changes(null, pre)).toEqual([])
    const ko = match(EventState.LIVE, "1'", 0, 0)
    expect(MatchAlerts.changes(pre, ko)).toEqual([Change.KickOff])
    const goal = new Moment(MomentKind.GOAL, "23'", 'Taylor', true, null)
    const scored = match(EventState.LIVE, "24'", 1, 0, [goal])
    expect(MatchAlerts.changes(ko, scored)).toEqual([new Change.Scored(goal)])
    expect(MatchAlerts.changes(scored, scored)).toEqual([])
    const red = new Moment(MomentKind.RED, "40'", 'Til', false, null)
    const ht = match(EventState.LIVE, 'HT', 1, 0, [goal, red])
    expect(MatchAlerts.changes(scored, ht)).toEqual([new Change.SentOff(red), Change.HalfTime])
    const ft = match(EventState.DONE, 'FT', 1, 0, [goal, red])
    expect(MatchAlerts.changes(ht, ft)).toEqual([Change.FullTime])
  })

  it('a goal on the scoreboard before its scorer is still a goal', () => {
    const before = match(EventState.LIVE, "60'", 0, 0)
    const after = match(EventState.LIVE, "61'", 0, 1)
    const goals = MatchAlerts.changes(before, after).filter((it): it is InstanceType<typeof Change.Scored> => it instanceof Change.Scored)
    expect(goals.length).toBe(1)
    // The away side's score went up: the alert says it is theirs.
    expect(goals[0]!.moment.home).toBe(false)
  })

  it('a race says when it starts and who won', () => {
    const f1 = (state: EventState) =>
      new SportEvent('9', Sport.F1, 'f1', 'F1', 0, 0, state, '', null, null,
        new F1Session('Abu Dhabi GP', SessionKind.RACE, 0, 'Race', null, state === EventState.DONE ? [new Driver(1, 'Max Verstappen', 'VER', null)] : []))
    expect(MatchAlerts.changes(f1(EventState.PRE), f1(EventState.LIVE))).toEqual([Change.KickOff])
    expect(MatchAlerts.changes(f1(EventState.LIVE), f1(EventState.DONE))).toEqual([new Change.Finished(new Driver(1, 'Max Verstappen', 'VER', null))])
  })

  it('saved alerts past their time are dropped', () => {
    expect(MatchAlerts.parse('1@200\n2@50\nbroken', 100)).toEqual(new Map([['1', 200]]))
  })

  it('an alert for a match days ahead reads nothing until it is near', () => {
    const start = 10 * 86_400_000
    expect(MatchAlerts.soonest(new Map([[MatchAlerts.key('0/espn 1', start), start + 3_600_000]]))).toBe(start)
    expect(MatchAlerts.soonest(new Map())).toBe(Number.MAX_VALUE)
  })
})

describe('Change kinds', () => {
  it('are told apart by name', () => {
    expect(Change.KickOff.name).toBe('KickOff')
    expect(Change.HalfTime).not.toEqual(Change.FullTime)
    expect(MatchAlerts.momentOf(Change.HalfTime)).toBeNull()
    const m = new Moment(MomentKind.RED, "9'", 'x', true, null)
    expect(MatchAlerts.momentOf(new Change.SentOff(m))).toBe(m)
  })
})

describe('saved names', () => {
  it('are read line by line, tabs inside a name are kept after the first', () => {
    expect(MatchAlerts.parseNames('e:1\tAjax - PSV\n\tno key\nbroken\na:0/x|5\tA\tB')).toEqual(new Map([['e:1', 'Ajax - PSV'], ['a:0/x|5', 'A\tB']]))
  })
})

/** What the watch loop needs of the rest of the app: today's matches, and a place to keep what it saved. */
function setup(today: () => LiveSport.Match[], follows: Follow[] = []) {
  const store = { alerts: '', names: '', choices: '' }
  const prefs = {
    async matchAlerts() { return store.alerts },
    async saveMatchAlerts(v: string) { store.alerts = v },
    async alertNames() { return store.names },
    async saveAlertNames(v: string) { store.names = v },
    async alertChoices() { return store.choices },
    async saveAlertChoices(v: string) { store.choices = v },
  } as unknown as Prefs
  const sport = { async today() { return today() } } as unknown as LiveSport
  const scope = new Scope()
  return { alerts: new MatchAlerts(sport, prefs, scope, new MutableStateFlow<Follow[]>(follows)), store, scope }
}

const channel = { family: '0/ziggo', name: 'Ziggo Sport', archive: true } as unknown as LiveChannel
const shown = (e: SportEvent, start: number, stop: number) =>
  ({ event: e, versions: [{ channel, language: 'nl', start, stop, guess: false, switching: false }], unsure: false, best: { channel, language: 'nl', start, stop, guess: false, switching: false } }) as unknown as LiveSport.Match

describe('MatchAlerts watching', () => {
  const NOW = Date.parse('2026-12-09T20:00:00Z')
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => vi.useRealTimers())

  it('turns an alert on and off, saves it, and names it', async () => {
    const e = match(EventState.PRE, '', null, null)
    const { alerts, store, scope } = setup(() => [])
    expect(await alerts.toggle(MatchAlerts.key(e), NOW + 3_600_000, e)).toBe(true)
    expect(Array.from(alerts.on.value.keys())).toEqual(['e:7'])
    expect(store.alerts).toBe(`e:7@${NOW + 3_600_000}`)
    expect(store.names).toBe('e:7\tAjax - PSV')
    expect(await alerts.toggle(MatchAlerts.key(e), NOW + 3_600_000, e)).toBe(false)
    expect(alerts.on.value.size).toBe(0)
    expect(store.alerts).toBe('')
    scope.cancel()
  })

  it('reads the scoreboard once a minute, tells what changed, and stops after full time', async () => {
    let now = match(EventState.PRE, '', null, null)
    const { alerts, scope } = setup(() => [shown(now, NOW, NOW + 7_200_000)])
    const told: string[] = []
    alerts.alerts.collect((a) => told.push(a.change.name))
    await alerts.toggle(MatchAlerts.key(now), MatchAlerts.until(now) + NOW, now)
    // The first look ends with nothing new, as the match was added with its state.
    await vi.advanceTimersByTimeAsync(0)
    expect(told).toEqual([])
    now = match(EventState.LIVE, "1'", 0, 0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(told).toEqual(['KickOff'])
    now = match(EventState.LIVE, "20'", 1, 0, [new Moment(MomentKind.GOAL, "19'", 'Taylor', true, null)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(told).toEqual(['KickOff', 'Scored'])
    now = match(EventState.DONE, 'FT', 1, 0, [new Moment(MomentKind.GOAL, "19'", 'Taylor', true, null)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(told).toEqual(['KickOff', 'Scored', 'FullTime'])
    expect(alerts.on.value.size).toBe(0)
    // Nothing more is read when no alert is on; switching one on again starts the watch again.
    await alerts.toggle('e:7', NOW + 9_000_000, now)
    expect(alerts.on.value.size).toBe(1)
    scope.cancel()
  })

  it('reminds once, a quarter of an hour before the start, when asked for', async () => {
    const at = NOW + 40 * 60_000
    let now = match(EventState.PRE, '', null, null).copy({ start: at })
    const { alerts, scope } = setup(() => [shown(now, at, at + 7_200_000)])
    const told: string[] = []
    alerts.alerts.collect((a) => told.push(a.change.name + ' ' + Math.round((at - Date.now()) / 60_000)))
    await alerts.toggle('e:7', at + 6 * 3_600_000, now)
    await alerts.choose('e:7', new AlertChoice().with('BEFORE', true))
    await vi.advanceTimersByTimeAsync(24 * 60_000)
    expect(told).toEqual([])
    await vi.advanceTimersByTimeAsync(14 * 60_000)
    expect(told).toEqual(['Soon 15'])
    now = match(EventState.LIVE, "1'", 0, 0).copy({ start: at })
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(told.length).toBe(2)
    expect(told[1]).toContain('KickOff')
    scope.cancel()
  })

  it('does not remind of a start that was in sight when the alert went on', async () => {
    const at = NOW + 10 * 60_000
    const now = match(EventState.PRE, '', null, null).copy({ start: at })
    const { alerts, scope } = setup(() => [shown(now, at, at + 7_200_000)])
    const told: string[] = []
    alerts.alerts.collect((a) => told.push(a.change.name))
    await alerts.toggle('e:7', at + 6 * 3_600_000, now)
    await alerts.choose('e:7', new AlertChoice().with('BEFORE', true))
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(told).toEqual([])
    scope.cancel()
  })

  it('tells only what was chosen, and how', async () => {
    let now = match(EventState.PRE, '', null, null)
    const { alerts, store, scope } = setup(() => [shown(now, NOW, NOW + 7_200_000)])
    const told: string[] = []
    alerts.alerts.collect((a) => told.push([a.change.name, a.look, a.score].join(' ')))
    await alerts.toggle('e:7', MatchAlerts.until(now) + NOW, now)
    expect(store.choices).toBe('e:7\tsgrhe:CARD:1')
    await alerts.choose('e:7', new AlertChoice(['GOALS'], 'LINE', false))
    await vi.advanceTimersByTimeAsync(0)
    now = match(EventState.LIVE, "1'", 0, 0)
    await vi.advanceTimersByTimeAsync(60_000)
    now = match(EventState.LIVE, "20'", 1, 0, [new Moment(MomentKind.GOAL, "19'", 'Taylor', true, null)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(told).toEqual(['Scored LINE false'])
    // Off and on again keeps it; a next match starts with it.
    await alerts.toggle('e:7', NOW + 9_000_000, now)
    expect(store.choices).toBe('last\tg:LINE:0')
    await alerts.toggle('e:7', NOW + 9_000_000, now)
    await alerts.toggle('a:x|1', NOW + 9_000_000)
    expect(store.choices.split('\n').sort()).toEqual(['a:x|1\tg:LINE:0', 'e:7\tg:LINE:0', 'last\tg:LINE:0'])
    scope.cancel()
  })

  it('tells by itself when a match left at half time goes on, and no goals of it', async () => {
    let now = match(EventState.LIVE, "40'", 0, 0)
    const today = vi.fn(() => [shown(now, NOW, NOW + 7_200_000)])
    const { alerts, scope } = setup(today)
    const told: string[] = []
    alerts.alerts.collect((a) => told.push(a.change.name + ' ' + (a.channel?.family ?? '')))
    for (let i = 0; i < 12; i++) {
      alerts.watching(now, channel)
      await vi.advanceTimersByTimeAsync(60_000)
    }
    now = match(EventState.LIVE, 'HT', 0, 0)
    alerts.watching(now, channel)
    expect(today).not.toHaveBeenCalled()
    alerts.left()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(told).toEqual([])
    now = match(EventState.LIVE, "47'", 1, 0, [new Moment(MomentKind.GOAL, "46'", 'Taylor', true, null)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(told).toEqual(['Resumed ' + channel.family])
    expect(alerts.on.value.size).toBe(0)
    // Once, and then the scoreboard is left alone.
    const reads = today.mock.calls.length
    now = match(EventState.LIVE, "60'", 2, 0, [])
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(told.length).toBe(1)
    expect(today.mock.calls.length).toBeLessThanOrEqual(reads + 1)
    scope.cancel()
  })

  it('a whole competition: every match of it, as chosen for the competition', async () => {
    let now = match(EventState.PRE, '', null, null)
    const league = follow(1, 'LEAGUE:ned.1', 'Eredivisie', null, true)
    const { alerts, scope } = setup(() => [shown(now, NOW, NOW + 7_200_000)], [league])
    const told: string[] = []
    alerts.alerts.collect((a) => told.push(a.change.name + ' ' + a.look))
    await alerts.choose(MatchAlerts.followKey(league), new AlertChoice(['GOALS'], 'LINE', true))
    alerts.start()
    await vi.advanceTimersByTimeAsync(60_000)
    now = match(EventState.LIVE, "1'", 0, 0)
    await vi.advanceTimersByTimeAsync(60_000)
    now = match(EventState.LIVE, "20'", 1, 0, [new Moment(MomentKind.GOAL, "19'", 'Taylor', true, null)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(told).toEqual(['Scored LINE'])
    scope.cancel()
  })

  it('does not read the scoreboard for a match that is more than half an hour away', async () => {
    const today = vi.fn(() => [] as LiveSport.Match[])
    const { alerts, scope } = setup(today)
    const start = NOW + 3 * 3_600_000
    await alerts.toggle(MatchAlerts.key('0/x', start), start + 3_600_000, null, 'Later')
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(today).not.toHaveBeenCalled()
    scope.cancel()
  })

  it('start() loads what was saved, without the ones that ran out', async () => {
    const { alerts, store, scope } = setup(() => [])
    store.alerts = `e:7@${NOW + 1000}\ne:8@${NOW - 1000}`
    store.names = 'e:7\tAjax - PSV\ne:8\tOld'
    alerts.start()
    await vi.advanceTimersByTimeAsync(1)
    expect(Array.from(alerts.on.value.keys())).toEqual(['e:7'])
    expect(Array.from(alerts.names.value.entries())).toEqual([['e:7', 'Ajax - PSV']])
    scope.cancel()
  })
})
