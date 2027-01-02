/** Port of FinishedEarlyTest.kt. */
import { describe, expect, it } from 'vitest'
import { at } from './Fixtures'
import { FinishedEarly } from './FinishedEarly'
import { GuideItem, MatchFinder } from './MatchFinder'
import { EventState, Sport, SportEvent, SportKind, Team } from './Model'
import { Bout, Session, Stage, Tournament } from './Tournament'

const day = (time: string): number => at('2027-01-02T' + time + ':00Z')
const { DONE, LIVE, PRE } = EventState

const item = (key: string, title: string, subtitle: string | null, from: string, to: string): GuideItem =>
  new GuideItem(key, key, 'NL', day(from), day(to), title, subtitle, null, 'Sport')
const session = (from: string, to: string, ...states: EventState[]): Session =>
  new Session(day(from), day(to), states.map((s, i) => new Bout(from + i, Stage.ROUND, 1, day(from), s, null, null)))
const tournament = (id: string, name: string, kind: SportKind, words: string[], ...sessions: Session[]): Tournament => new Tournament(id, name, kind, null, words, sessions)
const team = (name: string): Team => new Team(name, name, name, name.slice(0, 3).toUpperCase(), [name], null, null)
const match = (id: string, home: string, away: string, from: string, state: EventState): SportEvent =>
  new SportEvent(id, Sport.SOCCER, 'ned.1', 'Eredivisie', day(from), day(from) + 2 * 3_600_000, state, '', team(home), team(away))
const darts = (...s: Session[]): Tournament => tournament('pdc', 'World Darts Championship', SportKind.DARTS, ['world darts championship'], ...s)

async function over(now: string, today: SportEvent[], tournaments: Tournament[], guide: GuideItem[]): Promise<string[]> {
  const open = today.concat(tournaments.flatMap((t) => t.sessions.filter((s) => s.bouts.some((b) => b.state === LIVE))
    .map((s) => new SportEvent(t.id, Sport.TOURNAMENT, t.id, t.name, s.start, s.end, LIVE, '', null, null, null, t))))
  const found = await FinishedEarly.find(FinishedEarly.events(today, tournaments, day(now)), open, MatchFinder.find(open, guide), guide, day(now))
  return found.map((it) => it.item.channelKey + ' ' + it.item.title)
}

describe('FinishedEarly', () => {
  const evening = item('viaplay', 'World Darts Championship', null, '19:00', '23:00')

  it('dartsPlayedBeforeTheGuideSaysSo', async () => {
    expect(await over('22:20', [], [darts(session('19:00', '23:00', DONE, DONE))], [evening])).toEqual(['viaplay World Darts Championship'])
    expect(await over('22:20', [], [darts(session('19:00', '23:00', DONE, LIVE))], [evening])).toEqual([])
    // Nothing is known of its matches.
    expect(await over('22:20', [], [darts(session('19:00', '23:00'))], [evening])).toEqual([])
  })

  it('theEveningSessionInTheSameProgramme', async () => {
    const day1 = item('viaplay', 'World Darts Championship', null, '12:30', '23:00')
    expect(await over('17:30', [], [darts(session('12:30', '17:00', DONE), session('19:00', '23:00', PRE))], [day1])).toEqual([])
  })

  it('aRepeatIsNotFinishedButASecondPartIs', async () => {
    const played = [darts(session('19:00', '23:00', DONE))]
    const again = item('viaplay', 'World Darts Championship', null, '22:00', '23:30')
    expect(await over('22:20', [], played, [again])).toEqual([])
    const first = item('viaplay', 'World Darts Championship', null, '19:00', '22:00')
    expect(await over('22:20', [], played, [first, again])).toEqual(['viaplay World Darts Championship'])
  })

  it('aMatchAndTheNextOneInTheSameProgramme', async () => {
    const one = match('1', 'Ajax', 'Feyenoord', '18:00', DONE)
    const guide = [item('espn', 'Ajax - Feyenoord', null, '17:45', '20:30')]
    expect(await over('20:05', [one], [], guide)).toEqual(['espn Ajax - Feyenoord'])
    const both = [item('espn', 'Eredivisie', 'Ajax - Feyenoord, PSV - Utrecht', '17:45', '22:30')]
    expect(await over('20:05', [one, match('2', 'PSV', 'Utrecht', '20:00', LIVE)], [], both)).toEqual([])
  })

  it('tennisWhileAnotherTournamentStillPlays', async () => {
    const guide = [item('ziggo', 'Tennis', null, '12:00', '18:00')]
    const brisbane = tournament('a', 'Brisbane International', SportKind.TENNIS, ['brisbane international', 'brisbane'], session('12:00', '18:00', DONE))
    expect(await over('16:00', [], [brisbane, tournament('b', 'Hong Kong Open', SportKind.TENNIS, ['hong kong open', 'hong kong'], session('12:00', '18:00', LIVE))], guide)).toEqual([])
    expect(await over('16:00', [], [brisbane], guide)).toEqual(['ziggo Tennis'])
  })
})
