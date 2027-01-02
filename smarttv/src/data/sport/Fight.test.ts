import { describe, expect, it } from 'vitest'
import { asObj, type JsonObj } from '../../core/Json'
import type { Http } from '../../kit/http'
import { Boxing } from './Boxing'
import { BoxingParser } from './BoxingParser'
import { EspnParser } from './EspnParser'
import { UfcParser } from './Fight'
import paulJoshua from './fixtures/boxing_paul_joshua.json'
import furyUsyk from './fixtures/boxing_fury_usyk.json'
import ufcFight from './fixtures/ufc_fight.json'
import { EventState, SportKind } from './Model'
import { Session, Side, Tournament } from './Tournament'

const HOUR = 3_600_000
const json = (x: unknown): JsonObj => asObj(x)!
const night = (key: string, start: string) => {
  const at = Date.parse(start)
  return new Tournament('fight.' + key, 'Boxing: ' + key, SportKind.FIGHTING, null, [key], [new Session(at, at + 4 * HOUR, [])])
}

describe('FightTest', () => {
  it('aBoxingNight', () => {
    const { tour, main } = BoxingParser.night(json(paulJoshua), night('joshua paul', '2025-12-20T01:00:00Z'))!
    expect(tour.place).toBe('Kaseya Center, Miami, Florida')
    expect(tour.credit).toBe('Wikipedia, CC BY-SA 4.0')
    const bouts = tour.sessions[0]!.bouts
    expect(bouts.length).toBe(9)
    const last = bouts[8]!
    expect([last.group, last.one!.name, last.one!.record, last.two!.name, last.two!.record]).toEqual(['Heavyweight', 'Jake Paul', '12-1', 'Anthony Joshua', '28-4'])
    expect([last.state, last.one!.winner, last.two!.winner, last.card!.rounds]).toEqual([EventState.DONE, false, true, 8])
    expect(main.end).toEqual({ how: 'KO', round: 6, clock: '1:31' })
    expect(main.one).toEqual({ nickname: 'El Gallo', record: '12-1', age: 28, height: 185, reach: null, weight: 98.2, stance: 'ORTHODOX', photo: null })
  })

  it('whoWonIsNotGivenAwayByTheOrder', () => {
    const bouts = BoxingParser.night(json(paulJoshua), night('joshua paul', '2025-12-20T01:00:00Z'))!.tour.sessions[0]!.bouts.slice(0, -1)
    bouts.forEach((b) => expect(b.one!.last.toLowerCase() <= b.two!.last.toLowerCase()).toBe(true))
    expect(bouts.some((b) => b.one!.winner) && bouts.some((b) => b.two!.winner)).toBe(true)
  })

  it('theJudges', () => {
    const { tour, main } = BoxingParser.night(json(furyUsyk), night('fury usyk', '2024-05-18T18:00:00Z'))!
    const last = tour.sessions[0]!.bouts.slice(-1)[0]!
    expect(last.card!.judges).toEqual([[112, 115], [113, 114], [114, 113]])
    expect(main.end!.how).toBe('SPLIT')
    expect(main.titles).toEqual(['WBA', 'WBC', 'IBF', 'WBO', 'IBO', 'The Ring'])
    expect(main.two!.stance).toBe('SOUTHPAW')
  })

  it('aRematchIsAnotherNight', () => {
    expect(BoxingParser.night(json(furyUsyk), night('fury usyk', '2024-12-21T20:00:00Z'))!.tour.place).toContain('Kingdom Arena')
    expect(BoxingParser.night(json(furyUsyk), night('fury usyk', '2024-12-21T20:00:00Z'))!.main.end!.how).toBe('UNANIMOUS')
    expect(BoxingParser.night(json(furyUsyk), night('fury usyk', '2026-12-21T20:00:00Z'))).toBe(null)
    expect(BoxingParser.night(json(furyUsyk), night('dubois usyk', '2024-05-18T18:00:00Z'))).toBe(null)
  })

  it('beforeTheFight', () => {
    const text = JSON.stringify(paulJoshua).replace(/\| ?result *= [^\\]*/, '| result = ').replace(/\|def\./g, '|vs.').replace(/\| align=\\"center\\" \|(KO|TKO|\{\{abbr[^}]*\}\})/g, '|')
    const { tour, main } = BoxingParser.night(json(JSON.parse(text)), night('joshua paul', '2025-12-20T01:00:00Z'))!
    expect(main.end).toBe(null)
    const bouts = tour.sessions[0]!.bouts
    expect(bouts.length).toBe(9)
    expect(bouts.every((b) => b.state === EventState.PRE && !b.one!.winner && !b.two!.winner)).toBe(true)
  })

  it('onlyTheNightsCalledAfterTwo', async () => {
    let asked = 0
    const http = { withTimeout: () => http, get: async () => { asked++; return { json: async () => paulJoshua } } } as unknown as Http
    const boxing = new Boxing(http)
    expect(await boxing.night(night('ufc 335', '2025-12-20T01:00:00Z'))).toBe(null)
    expect(asked).toBe(0)
    const t = night('joshua paul', '2025-12-20T01:00:00Z')
    expect((await boxing.night(t))!.tour.id).toBe(t.id)
    await boxing.night(t)
    expect(asked).toBe(1)
  })

  it('aFightOfTheUfc', () => {
    expect(UfcParser.end(json(ufcFight.status))).toEqual({ how: 'UNANIMOUS', round: 5, clock: '5:00' })
    const n = UfcParser.numbers(json(ufcFight.statistics))!
    expect(n).toEqual({ knockdowns: 0, strikes: [114, 202], head: 40, body: 31, leg: 43, takedowns: [0, 0], submissions: 0, control: 0 })
    expect(UfcParser.numbers(json({ splits: { categories: [] } }))).toBe(null)
    expect(UfcParser.fighter(json({ height: 70, weight: 155.5, reach: 74, age: 37, stance: { text: 'Orthodox' }, nickname: 'Do Bronxs', headshot: { href: 'x.png' } })))
      .toEqual({ nickname: 'Do Bronxs', record: null, age: 37, height: 178, reach: 188, weight: 70.5, stance: 'ORTHODOX', photo: 'x.png' })
  })

  it('howItEnded', () => {
    const how = (name: string) => UfcParser.end(json({ period: 2, displayClock: '2:31', type: { state: 'post' }, result: { name } }))!.how
    expect(['kotko', 'tko---doctors-stoppage', 'submission', 'decision---split', 'draw', 'something'].map(how)).toEqual(['STOPPED', 'DOCTOR', 'SUBMISSION', 'SPLIT', 'DRAW', null])
    expect(UfcParser.end(json({ period: 2, displayClock: '2:31', type: { state: 'in' } }))).toEqual({ how: null, round: 2, clock: '2:31' })
    expect(UfcParser.end(json({ type: { state: 'pre' } }))).toBe(null)
  })

  it('judgesOfTheUfc', () => {
    const judges = (a: number, b: number, c: number) => [{ value: a + b + c, linescores: [{ value: a }, { value: b }, { value: c }] }]
    const t = EspnParser.ufc(json({ events: [{ id: '1', name: 'UFC 1: A vs. B', competitions: [{
      id: '2', date: '2026-12-06T03:00Z', type: { abbreviation: 'Middleweight' }, format: { regulation: { periods: 5 } }, status: { type: { state: 'post' } },
      competitors: [{ id: '8', order: 2, winner: true, athlete: { displayName: 'B' }, linescores: judges(49, 48, 47) }, { id: '7', order: 1, winner: false, athlete: { displayName: 'A' }, linescores: judges(46, 47, 48) }],
    }] }] }))[0]!
    const b = t.sessions[0]!.bouts[0]!
    expect(b.card).toEqual({ rounds: 5, judges: [[46, 49], [47, 48], [48, 47]], fighters: ['7', '8'], ending: null })
    expect([b.one!.score, b.one!.parts.length]).toEqual([null, 0])
  })

  it('juniorKeepsHisName', () => {
    expect([new Side('Floyd Mayweather Jr.').last, new Side('Michael van Gerwen').last, new Side('Diego Lopes').last]).toEqual(['Mayweather Jr.', 'van Gerwen', 'Lopes'])
  })
})
