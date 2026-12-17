// Port of SportRankingTest.kt
import { describe, expect, it } from 'vitest'
import { EspnParser } from './EspnParser'
import { at, fixture } from './Fixtures'
import { EventState, SessionKind } from './Model'
import { SportRanking } from './SportRanking'

const now = at('2026-12-09T20:53:00Z')
const cl = EspnParser.soccer(fixture('champions-league.json'))
const f1 = EspnParser.f1(fixture('f1-abu-dhabi.json'))

const clEvent = (id: string) => cl.find((it) => it.id === id)!
const f1Event = (kind: SessionKind) => f1.find((it) => it.f1!.kind === kind)!

describe('SportRankingTest', () => {
  it('liveFirstThenSoonThenLaterThenRecentResults', () => {
    const eredivisie = clEvent('401915369').copy({ id: 'ere', league: 'ned.1', state: EventState.PRE, start: at('2026-12-10T13:30:00Z') })
    const premierLeague = clEvent('401915369').copy({ id: 'pl', league: 'eng.1', state: EventState.PRE, start: at('2026-12-09T22:00:00Z') })
    const race = f1Event(SessionKind.RACE).copy({ state: EventState.PRE, start: at('2026-12-09T22:30:00Z') })
    const practice = f1Event(SessionKind.PRACTICE).copy({ state: EventState.LIVE, start: at('2026-12-09T20:30:00Z') })
    const nextWeek = clEvent('401915369').copy({ id: 'far', league: 'ned.1', state: EventState.PRE, start: at('2026-12-12T15:30:00Z') })
    const oldResult = clEvent('401915283').copy({ id: 'old', start: at('2026-12-09T12:00:00Z'), end: at('2026-12-09T14:00:00Z') })

    const ranked = SportRanking.rank(cl.concat([eredivisie, premierLeague, race, practice, nextWeek, oldResult]), now).map((it) => it.id)
    expect(ranked).toEqual([
      // Live: PSV (a Dutch club) first, then the rest of the Champions League, F1 practice last.
      '401915366', '401915367', '401915368', '401915281', '401915370', '401915369', '401915365', practice.id,
      // Starting within three hours: the F1 race above the Premier League.
      race.id, 'pl',
      // Later.
      'ere',
      // Finished in the last three hours: most recent first.
      '401915283', '401915282',
    ])
  })

  it('f1RaceAndQualifyingAbovePractice', () => {
    const live = f1.map((it) => it.copy({ state: EventState.LIVE }))
    const order = SportRanking.rank(live, now).map((it) => it.f1!.kind)
    expect(order.slice(0, 2)).toEqual([SessionKind.RACE, SessionKind.QUALIFYING])
    expect(order[order.length - 1]).toBe(SessionKind.PRACTICE)
  })

  it('oldWeekendIsGone', () => {
    expect(SportRanking.rank(f1, now)).toEqual([])
  })
})
