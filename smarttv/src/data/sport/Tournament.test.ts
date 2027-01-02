import { describe, expect, it } from 'vitest'
import { asObj } from '../../core/Json'
import { sortedByDescending } from '../../kit/collections'
import { DartsParser } from './DartsParser'
import { EspnParser } from './EspnParser'
import { EventChannels } from './EventChannels'
import { FightNight } from './FightNight'
import { at, fixture } from './Fixtures'
import drawn from './fixtures/drawn.txt?raw'
import quarters from './fixtures/quarters.txt?raw'
import page from './fixtures/worlds.txt?raw'
import { GuideItem, MatchFinder } from './MatchFinder'
import { EventState, SportKind } from './Model'
import { Names } from './Names'
import { type Bout, Stage, Tournament } from './Tournament'

const worlds = (now: string) => DartsParser.worlds(2027, page, at(now))!
const item = (title: string, start: string, stop: string, channel: string = 'a', subtitle: string | null = null, category: string | null = null) =>
  new GuideItem(channel, `Channel ${channel}`, 'NL', at(start), at(stop), title, subtitle, null, category)

describe('TournamentTest', () => {
  it('dartsSchedule', () => {
    const t = worlds('2026-12-27T10:00:00Z')
    expect(t.sessions.map((it) => it.start)).toEqual(['2026-12-11T19:00:00Z', '2027-01-01T12:30:00Z', '2027-01-01T19:00:00Z', '2027-01-03T19:00:00Z'].map(at))
    const first = t.sessions[0]!.bouts[0]!
    expect(first.one!.name).toBe('Joe Cullen')
    expect(first.one!.shortName).toBe('J. Cullen')
    expect(first.one!.score).toBe(3)
    expect(first.two!.score).toBe(1)
    expect(first.one!.parts).toEqual([3, 3, 1, 3])
    expect(first.two!.parts).toEqual([2, 0, 3, 0])
    expect(first.one!.average).toBeCloseTo(96.96, 3)
    expect(first.one!.winner && !first.two!.winner).toBe(true)
    expect(first.state).toBe(EventState.DONE)
    expect(t.sessions[0]!.bouts.every((it) => it.stage === Stage.ROUND && it.round === 1)).toBe(true)
    // Nobody knows yet who play the quarter-finals.
    expect(t.sessions[1]!.bouts.map((it) => it.stage)).toEqual([Stage.QUARTER_FINAL, Stage.QUARTER_FINAL])
    expect(t.sessions[1]!.bouts.every((it) => it.sides.length === 0 && it.state === EventState.PRE)).toBe(true)
    expect(t.sessions[3]!.bouts.map((it) => it.stage)).toEqual([Stage.FINAL])
    expect(t.averages.map((it) => it.average)).toEqual(sortedByDescending(t.averages.map((it) => it.average), (it) => it))
  })

  it('theSessionItIsAbout', () => {
    expect(worlds('2026-12-27T10:00:00Z').event(at('2026-12-27T10:00:00Z'))!.start).toBe(at('2027-01-01T12:30:00Z'))
    const on = at('2027-01-01T13:00:00Z')
    expect(worlds('2027-01-01T13:00:00Z').event(on)!.state).toBe(EventState.LIVE)
    expect(worlds('2027-01-05T13:00:00Z').event(at('2027-01-05T13:00:00Z'))!.state).toBe(EventState.DONE)
    expect(DartsParser.worlds(2027, '== Schedule ==\nTo be announced.\n== Draw ==', on)).toBe(null)
  })

  /** 28 December, 16:26: two results in the bracket, none in the schedule yet, and the third match being played. */
  it('resultsFromTheBracket', () => {
    const day = (now: string, text: string = drawn) => DartsParser.worlds(2027, text, at(now))!
    const states = (t: Tournament) => t.sessions.map((s) => s.bouts.map((it) => it.state))
    const [pre, live, done] = [EventState.PRE, EventState.LIVE, EventState.DONE]
    const now = '2026-12-28T16:26:00Z'
    const t = day(now)
    expect(states(t)).toEqual([[done, done, live], [pre, pre, pre]])
    const [soutar, self, hood] = t.sessions[0]!.bouts as [Bout, Bout, Bout]
    expect(soutar.sides.map((it) => it.score)).toEqual([4, 1])
    expect(soutar.sides.map((it) => it.average)).toEqual([99.41, 87.54])
    expect(soutar.one!.winner && !soutar.two!.winner).toBe(true)
    expect(self.sides.map((it) => [it.name, it.score])).toEqual([['Archie Self', 2], ['Andrew Gilding', 4]])
    expect(self.two!.winner && !self.one!.winner).toBe(true)
    expect(hood.sides.map((it) => it.score)).toEqual([null, null])
    expect(t.featured(at(now))!.sides.map((it) => it.last)).toEqual(['Hood', 'Anderson'])
    expect(t.pair(at(now))).toBe('Hood – Anderson')
    expect(t.event(at(now))!.state).toBe(live)
    expect(t.averages[0]!.name).toBe('Alan Soutar')
    // Nobody wrote anything down: by the clock. Never a result, and what must be over is not what comes next.
    const empty = drawn.split('==Draw==')[0]!
    expect(states(day('2026-12-28T12:29:00Z', empty))[0]).toEqual([pre, pre, pre])
    expect(states(day('2026-12-28T12:31:00Z', empty))[0]).toEqual([live, pre, pre])
    expect(states(day('2026-12-28T14:00:00Z', empty))[0]).toEqual([pre, live, pre])
    expect(day('2026-12-28T14:00:00Z', empty).next(at('2026-12-28T14:00:00Z')).slice(1).map((it) => it.id)).toEqual(['105'])
    expect(states(day('2026-12-28T16:26:00Z', empty))[0]).toEqual([pre, pre, pre])
    // The evening began: nothing of the afternoon is on any more.
    expect(states(day('2026-12-28T19:05:00Z'))).toEqual([[done, done, pre], [live, pre, pre]])
    // A match under way in the bracket.
    const under = day('2026-12-28T13:00:00Z', drawn.replace('| RD3-score01= 4\n| RD3-seed02 = 30', '| RD3-score01= 2\n| RD3-seed02 = 30')).sessions[0]!.bouts[0]!
    expect([under.state, under.sides.map((it) => it.score)]).toEqual([live, [2, 1]])
  })

  it('theLastEight', () => {
    const now = at('2027-01-01T15:50:00Z')
    const t = DartsParser.worlds(2027, quarters, now, 7)!
    expect(t.updated).toBe(7)
    expect(t.bracket.map((it) => [it.one?.last ?? null, it.two?.last ?? null])).toEqual([
      ['Littler', 'Cross'], ['Humphries', 'Gilding'], ['Anderson', 'Smith'], ['Soutar', 'Joyce'], [null, null], ['Smith', 'Joyce'], [null, null],
    ])
    expect(t.bracket.map((it) => it.stage)).toEqual([Stage.QUARTER_FINAL, Stage.QUARTER_FINAL, Stage.QUARTER_FINAL, Stage.QUARTER_FINAL, Stage.SEMI_FINAL, Stage.SEMI_FINAL, Stage.FINAL])
    expect(([] as Array<number | null>).concat(...t.bracket.slice(0, 4).map((b) => b.sides.map((it) => it.seed)))).toEqual([1, 24, 4, 28, 18, 7, null, 27])
    expect(t.bracket[2]!.state).toBe(EventState.DONE)
    expect(t.bracket[2]!.sides.map((it) => it.score)).toEqual([2, 5])
    expect(t.bracket[5]!.state).toBe(EventState.PRE)
    expect(Math.floor(t.bracket[5]!.start / 86_400_000)).toBe(Math.floor(at('2027-01-02T19:30:00Z') / 86_400_000))
    // The winner goes on, also when the page has not moved them there yet.
    const early = DartsParser.worlds(2027, quarters.replace('| RD2-team3  = {{PDCFlag|Ross Smith|avg=}}', '| RD2-team3  = {{PDCFlag|flag=ENG|avg=}}'), now)!
    expect(early.bracket[5]!.one!.name).toBe('Ross Smith')
    expect(early.bracket[5]!.one!.seed).toBe(7)
    expect(t.highest.get('Rob Cross')).toBe(2)
    expect(t.highest.get('Ross Smith')).toBe(1)
    expect(Array.from(t.perfect)).toEqual(['Martin Schindler'])
    // Nothing to draw before anyone is known.
    expect(worlds('2026-12-27T10:00:00Z').bracket).toEqual([])
  })

  it('theTileBetweenSessions', () => {
    const tile = (now: string) => {
      const t = DartsParser.worlds(2027, quarters, at(now))!
      return [t.event(at(now))!.state, t.pair(at(now))]
    }
    expect(tile('2027-01-01T16:20:00Z')).toEqual([EventState.DONE, 'Anderson – Smith'])
    expect(tile('2027-01-01T18:00:00Z')).toEqual([EventState.PRE, 'Humphries – Gilding'])
  })

  it('oneAfterTheOther', () => {
    const t = DartsParser.worlds(2027, quarters, at('2027-01-01T16:20:00Z'))!
    const evening = t.sessions.find((it) => it.start === at('2027-01-01T19:00:00Z'))!.bouts
    expect(evening.map((it) => it.one!.last)).toEqual(['Humphries', 'Littler'])
    expect(t.before(evening[0])).toBeNull()
    expect(t.before(evening[1])).toBe(evening[0])
  })

  it('aPlayersWay', () => {
    const t = DartsParser.worlds(2027, quarters, at('2027-01-01T15:50:00Z'))!
    const littler = t.run('Luke Littler')
    expect(littler.played.map((it) => it.bout.round)).toEqual([1, 2, 3, 4])
    expect(littler.average).toBeCloseTo(100.945, 3)
    expect(littler.sets).toEqual([14, 3])
    expect(littler.legs).toEqual([46, 24])
    expect(t.run('Alan Soutar', t.bracket[3]!).played.map((it) => it.own.average)).toEqual([96.69, 89.35, 99.41, 91.04, 91.67])
    expect(t.run('Alan Soutar', t.run('Alan Soutar').played[3]!.bout).played.length).toBe(4)
    // The legs of the match that is only in the bracket are not known: then not those of the tournament either.
    expect(t.run('Ross Smith').legs).toBe(null)
    expect(t.run('Nobody').played).toEqual([])
    // This evening's first match is next; of the afternoon's session, the last that was played.
    const session = (start: string) => t.sessions.find((it) => it.start === at(start))!
    expect(t.opening(session('2027-01-01T19:00:00Z'))!.one!.last).toBe('Humphries')
    expect(t.opening(session('2027-01-01T12:30:00Z'))!.one!.last).toBe('Anderson')
  })

  /** During a match only the legs of each set are written down: 13:54 that day, five sets played. */
  it('setsDuringAMatch', () => {
    const swap = (text: string, from: string, to: string) => text.split(from).join(to)
    let during = swap(quarters, '{{PDCFlag|Alan Soutar|avg=91.67}} || {{dart score|1|5}}', '{{PDCFlag|Alan Soutar|avg=}} || ')
    during = swap(during, '{{PDCFlag|Ryan Joyce|avg=95.55|b=1}}', '{{PDCFlag|Ryan Joyce|avg=}}')
    during = swap(during, '{{dart score|1|3}} || {{dart score|2|3}}', '{{dart score|1|3}} || ').split('==Draw==')[0]!
    const b = DartsParser.worlds(2027, during, at('2027-01-01T13:55:00Z'))!.sessions.find((it) => it.start === at('2027-01-01T12:30:00Z'))!.bouts[0]!
    expect(b.state).toBe(EventState.LIVE)
    expect(b.sides.map((it) => it.score)).toEqual([1, 4])
    expect(b.one!.parts).toEqual([2, 3, 1, 0, 1])
  })

  it('photosOfPlayers', () => {
    const json = (s: string) => asObj(JSON.parse(s))
    const found = DartsParser.photos(['Ross Smith', 'Ann Other', 'Luke Littler'], 'darts player', json(`{"query":{"redirects":[{"from":"Luke Littler","to":"Luke J. Littler"}],"pages":[
      {"title":"Ross Smith","description":"Topics referred to by the same term"},
      {"title":"Ross Smith (darts player)","description":"English darts player","pageimage":"Ross_S.jpg","thumbnail":{"source":"r.jpg"}},
      {"title":"Ann Other","description":"Painter","pageimage":"A.jpg","thumbnail":{"source":"a.jpg"}},
      {"title":"Luke J. Littler","description":"English darts player (born 2007)","pageimage":"L.jpg","thumbnail":{"source":"l.jpg"}}]}}`))
    expect(Array.from(found.entries())).toEqual([['Ross Smith', ['r.jpg', 'Ross_S.jpg']], ['Luke Littler', ['l.jpg', 'L.jpg']]])
    const credits = DartsParser.credits(json(`{"query":{"pages":[{"title":"File:Ross S.jpg","imageinfo":[{"extmetadata":{"Artist":{"value":"<a href='x'>Sandro</a> &amp; Co"},"LicenseShortName":{"value":"CC BY-SA 4.0"}}}]},{"title":"File:B.jpg","missing":true}]}}`))
    expect(Array.from(credits.entries())).toEqual([['Ross S.jpg', ['Sandro & Co', 'CC BY-SA 4.0']]])
  })

  it('aSessionThatRunsLate', () => {
    const hour = 3_600_000
    const t = worlds('2027-01-01T13:00:00Z')
    const s = t.sessions[1]!
    const withState = (b: (typeof s.bouts)[number], state: EventState) => Object.assign(Object.create(Object.getPrototypeOf(b)), b, { state }) as typeof b
    const withBouts = (bouts: typeof s.bouts) => Object.assign(Object.create(Object.getPrototypeOf(s)), s, { bouts }) as typeof s
    // Its two matches, one played and one still to come.
    const half = withBouts([withState(s.bouts[0]!, EventState.DONE), s.bouts[1]!])
    expect(half.state(s.end + 1)).toBe(EventState.LIVE)
    expect(half.state(s.end + hour)).toBe(EventState.LIVE)
    expect(half.state(s.end + 4 * hour)).toBe(EventState.DONE)
    // Played, or nothing known of it: over at the time planned.
    expect(withBouts(half.bouts.map((it) => withState(it, EventState.DONE))).state(s.end + 1)).toBe(EventState.DONE)
    expect(s.state(s.end + 1)).toBe(EventState.DONE)
    // The evening's matches began: the afternoon is over, whatever the page still says.
    const late = Object.assign(Object.create(Object.getPrototypeOf(t)), t, { sessions: t.sessions.map((it) => (it.start === s.start ? half : it)) }) as Tournament
    expect(late.event(s.end + 1)!.start).toBe(s.start)
    expect(late.event(Math.max(t.sessions[2]!.start, s.end) + 1)!.start).toBe(t.sessions[2]!.start)
  })

  it('dartsOnAChannel', () => {
    const e = worlds('2027-01-01T13:00:00Z').event(at('2027-01-01T13:00:00Z'))!
    const shows = (i: GuideItem) => MatchFinder.matches(e, i)
    expect(shows(item('WK Darts', '2027-01-01T12:00:00Z', '2027-01-01T16:30:00Z'))).toBe(true)
    expect(shows(item('Darts: PDC World Darts Championship', '2027-01-01T13:30:00Z', '2027-01-01T17:00:00Z'))).toBe(true)
    expect(shows(item('Darts: Premier League', '2027-01-01T12:30:00Z', '2027-01-01T16:30:00Z'))).toBe(false)
    expect(shows(item('WK Darts: samenvatting', '2027-01-01T12:30:00Z', '2027-01-01T16:30:00Z'))).toBe(false)
    expect(shows(item('WK Darts', '2027-01-01T19:00:00Z', '2027-01-01T23:30:00Z'))).toBe(false)
    // What other channels call it, and the shows about it.
    expect(shows(item('WK Darts 2027', '2027-01-01T12:30:00Z', '2027-01-01T16:30:00Z'))).toBe(true)
    expect(shows(item('Live: WK Darts 2027', '2027-01-01T12:30:00Z', '2027-01-01T16:30:00Z'))).toBe(true)
    expect(shows(item('Darten: Wereldkampioenschap', '2027-01-01T12:30:00Z', '2027-01-01T16:30:00Z'))).toBe(true)
    expect(shows(item('Live: Darts', '2027-01-01T12:30:00Z', '2027-01-01T16:30:00Z'))).toBe(true)
    expect(shows(item('Darts Helden', '2027-01-01T12:30:00Z', '2027-01-01T16:30:00Z'))).toBe(false)
    expect(shows(item('Live: Darts Highlights', '2027-01-01T12:30:00Z', '2027-01-01T16:30:00Z'))).toBe(false)
    // Two programmes on one channel are one version, from the first to the last.
    const versions = MatchFinder.find([e], [item('WK Darts', '2027-01-01T12:30:00Z', '2027-01-01T14:00:00Z'), item('WK Darts', '2027-01-01T14:00:00Z', '2027-01-01T16:00:00Z')]).get(e.id)!
    expect(versions.map((v) => [v.start, v.stop])).toEqual([[at('2027-01-01T12:30:00Z'), at('2027-01-01T16:00:00Z')]])
    // With the picture of the first that has one.
    const pictured = (t: string, start: string, stop: string, image: string | null) => new GuideItem('a', 'A', 'NL', at(start), at(stop), t, null, null, null, false, image)
    expect(MatchFinder.find([e], [pictured('WK Darts', '2027-01-01T12:30:00Z', '2027-01-01T14:00:00Z', null), pictured('WK Darts', '2027-01-01T14:00:00Z', '2027-01-01T16:00:00Z', 'poster.jpg')]).get(e.id)!.map((v) => v.image)).toEqual(['poster.jpg'])
    // A row of event channels with the same programme is no choice.
    const on = (...names: string[]) => MatchFinder.find([e], names.map((n) => new GuideItem(n, n, null, at('2027-01-01T12:30:00Z'), at('2027-01-01T16:30:00Z'), 'WK Darts', null, null, null))).get(e.id)!.map((it) => it.channelName)
    expect(on('SKY SPORTS+ EVENT 1', 'Viaplay TV+', 'SKY SPORTS+ EVENT 2', 'Sky Sports Darts')).toEqual(['Viaplay TV+', 'Sky Sports Darts'])
    expect(on('SKY SPORTS+ EVENT 1', 'SKY SPORTS+ EVENT 2')).toEqual(['SKY SPORTS+ EVENT 1'])
  })

  it('tennis', () => {
    const all = EspnParser.tennis(fixture('tennis.json'))
    expect(all.length).toBe(1)
    const t = all[0]!
    expect(t.name).toBe('Rolex Paris Masters')
    expect(t.kind).toBe(SportKind.TENNIS)
    expect(t.words).toEqual(['rolex paris masters', 'rolex', 'paris'])
    expect(t.sessions.every((s) => s.bouts.every((it) => it.group === "Men's Singles"))).toBe(true)
    const final = t.rounds[t.rounds.length - 1]!
    expect(final[0][0]).toBe(Stage.FINAL)
    expect(final[1].length).toBe(1)
    const winners = final[1][0]!.sides.filter((it) => it.winner)
    expect(winners.length).toBe(1)
    const won = winners[0]!
    expect(won.score! >= 2 && won.parts.length >= 2 && won.flag !== null).toBe(true)
    const broken = t.sessions.reduce<Bout[]>((l, it) => l.concat(it.bouts), []).filter((b) => b.sides.some((s) => s.tiebreaks.some((it) => it !== null)))
    expect(broken.map((b) => [b.one!.tiebreaks, b.two!.tiebreaks])).toContainEqual([[null, 3], [null, 7]])
  })

  it('ufc', () => {
    const all = EspnParser.ufc(fixture('ufc.json'))
    expect(all.length).toBe(1)
    const t = all[0]!
    expect(t.kind).toBe(SportKind.FIGHTING)
    expect(t.sessions.length).toBe(1)
    expect(t.sessions[0]!.bouts.length).toBe(4)
    expect(t.sessions[0]!.bouts.every((it) => it.group !== null && it.one!.record !== null)).toBe(true)
  })

  const night = (name: string) => new Tournament('ufc.1', name, SportKind.FIGHTING, null, [Names.fold(name.split(':')[0]!), 'ufc'], [])

  it('whichNight', () => {
    const t = night('UFC 335: Oliveira vs. Lopes')
    expect(FightNight.shows(t, 'UFC 335') && FightNight.shows(t, 'Vechtsport: UFC') && FightNight.shows(t, 'MMA: Charles Oliveira vs Diego Lopes')).toBe(true)
    expect(FightNight.shows(t, 'UFC 300')).toBe(false)
    expect(FightNight.shows(t, 'Boksen: Fury vs Joshua')).toBe(false)
    expect(FightNight.shows(night('UFC Fight Night: Rodriguez vs. Garcia'), 'UFC 335')).toBe(false)
  })

  it('nightsOfTheGuide', () => {
    const now = at('2027-01-09T18:00:00Z')
    const guide = [
      item('Boksen: Tyson Fury - Anthony Joshua', '2027-01-09T20:00:00Z', '2027-01-09T23:30:00Z', 'a'),
      item('Boxing: Anthony Joshua vs Tyson Fury', '2027-01-09T19:30:00Z', '2027-01-10T00:30:00Z', 'b'),
      item('Boxing: Ali v Frazier', '2027-01-09T20:00:00Z', '2027-01-09T22:00:00Z', 'c'),
    ]
    const nights = FightNight.nights(guide, [], now)
    expect(nights.length).toBe(1)
    expect(nights[0]!.name).toBe('Anthony Joshua vs Tyson Fury')
    const e = nights[0]!.event(now)!
    expect(MatchFinder.find([e], guide).get(e.id)!.map((it) => it.channelKey).sort()).toEqual(['a', 'b'])
  })

  /** A pay-per-view channel gives two names and no sport: with the guide's boxing night beside it, it is that night. */
  it('nightOnPayPerView', () => {
    const now = at('2026-12-20T12:00:00Z')
    const channel = (key: string, name: string) => EventChannels.read(key, name, null, now)!
    const ppv = channel('p', 'EVENT 2 | FURY VS JOSHUA UK SUN 20 DEC 8:00PM')
    expect(FightNight.nights([ppv], [], now).length).toBe(0)
    const nights = FightNight.nights([ppv, item('Boxing: Tyson Fury - Anthony Joshua', '2026-12-20T20:00:00Z', '2026-12-20T23:00:00Z', 'a')], [], now)
    expect(nights.map((it) => it.name)).toEqual(['Tyson Fury - Anthony Joshua'])
    expect(FightNight.nights([channel('q', 'BOXING 1 | FURY VS JOSHUA UK SUN 20 DEC 8:00PM')], [], now).length).toBe(1)
  })

  it('eventChannels', () => {
    const now = at('2026-12-20T12:00:00Z')
    const read = (name: string) => EventChannels.read('x', name, null, now)
    const fury = read('NL| EVENT 2 | FURY VS JOSHUA UK SUN 20 DEC 8:00PM ET SUN 20 DEC 3:00PM')!
    expect([fury.title, fury.start]).toEqual(['FURY VS JOSHUA', at('2026-12-20T20:00:00Z')])
    const players = read('Player A vs Player B @ Dec 20 1:00 PM ET')!
    expect([players.title, players.start]).toEqual(['Player A vs Player B', at('2026-12-20T18:00:00Z')])
    expect(read('UFC event 01 : CAGE FURY FC 163 start:2026-12-20 02:55:00 stop:2026-12-20 08:00:00')!.title).toBe('CAGE FURY FC 163')
    expect(read('NL| EVENT 2 | FURY VS JOSHUA UK SAT 24 MAY 8:00PM ET SAT 24 MAY 3:00PM')).toBe(null)
    expect(read('PPV EVENT 1 HD')).toBe(null)
    expect(read('Sports 1 | 14:00 Nottingham Forest vs Brest')).toBe(null)
  })

  /** Under the event's own title only the channel is named. */
  it('channelWithoutItsEvent', () => {
    expect(EventChannels.channelName('PPV EVENT 2 | ADAMS VS SILVA UK SUN 27 DEC 8:00PM')).toBe('PPV EVENT 2')
    expect(EventChannels.channelName('PPV EVENT 1 | ADAMS VS SILVA @ Dec 27 21:00 PM CET')).toBe('PPV EVENT 1')
    expect(EventChannels.channelName('EVENT 04: Adams vs Silva (2026-12-27 20:00:00)')).toBe('EVENT 04')
    expect(EventChannels.channelName('Sport 2')).toBe('Sport 2')
  })
})
