// The Kotlin app has no test for Espn; this one checks the caching and the failure rules its comment promises.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Http, HttpError } from '../../kit/http'
import { Espn, summaryTtl } from './Espn'
import { EspnParser } from './EspnParser'
import { fixture } from './Fixtures'
import { EventState, Leagues, Sport, type SportEvent } from './Model'

const NOW = Date.parse('2026-12-09T20:53:00Z')

/** Answers by address: a recorded file, or a failure; counts the calls. */
function fakeHttp(answer: (url: string) => unknown | Error) {
  const urls: string[] = []
  const http = {
    async get(url: string) {
      urls.push(url)
      const a = answer(url)
      if (a instanceof Error) throw a
      return { json: async () => a }
    },
    withTimeout: () => http,
  } as unknown as Http
  return { http, urls }
}

const championsLeague = fixture('champions-league.json').map

describe('Espn', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => vi.useRealTimers())

  it('asksOnceForEveryLeagueAndOnceForF1 and keeps what it was told for a minute while a match is live', async () => {
    const { http, urls } = fakeHttp((u) => (u.indexOf('/uefa.champions/') >= 0 ? championsLeague : {}))
    const espn = new Espn(http)
    const first = await espn.events(new Date(NOW))
    expect(first.filter((it) => it.sport === Sport.SOCCER).length).toBe(9)
    expect(urls.length).toBe(30)
    expect(urls.filter((u) => u.indexOf('/racing/f1/scoreboard') >= 0)).toEqual(['https://site.api.espn.com/apis/site/v2/sports/racing/f1/scoreboard'])
    expect(urls[0]).toMatch(/\/soccer\/ned\.1\/scoreboard\?dates=\d{8}$/)
    await espn.events(new Date(NOW))
    expect(urls.length).toBe(30)
    // Live: the answer is a minute old at most. An empty answer has no live match: it is kept for half an hour.
    vi.setSystemTime(NOW + 61_000)
    await espn.events(new Date(NOW))
    expect(urls.length).toBe(31)
  })

  it('asksTheOtherSportsOnlyForToday, the American ones by the day it is there', async () => {
    // 02:00 in the Netherlands on 27 December: still the evening of the 26th in New York.
    vi.setSystemTime(Date.parse('2026-12-27T01:00:00Z'))
    const { http, urls } = fakeHttp(() => ({}))
    const espn = new Espn(http)
    await espn.events()
    expect(urls.filter((u) => u.indexOf('/basketball/nba/') >= 0)).toEqual(['https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20261226'])
    expect(urls.filter((u) => u.indexOf('/rugby/') >= 0).length).toBe(8)
    expect(urls.filter((u) => u.indexOf('/rugby/180659/') >= 0)[0]).toMatch(/dates=20261227$/)
    urls.length = 0
    await espn.events(new Date(Date.parse('2026-12-25T12:00:00Z')))
    expect(urls.length).toBe(19)
    expect(urls.some((u) => u.indexOf('/nba/') >= 0 || u.indexOf('/rugby/') >= 0)).toBe(false)
  })

  it('aFailedRequestGivesTheLastAnswer, and with none of any league it says so', async () => {
    let down = false
    const { http } = fakeHttp(() => (down ? new HttpError(503, 'x') : championsLeague))
    const espn = new Espn(http)
    const day = new Date(NOW)
    expect((await espn.events(day)).length).toBeGreaterThan(0)
    down = true
    vi.setSystemTime(NOW + 10 * 60_000)
    expect((await espn.events(day)).length).toBeGreaterThan(0)
    await expect(new Espn(http).events(day)).rejects.toThrow()
  })

  it('one league that answers is enough', async () => {
    const { http } = fakeHttp((u) => (u.indexOf('/ned.1/') >= 0 ? {} : new HttpError(503, 'x')))
    expect(await new Espn(http).events(new Date(NOW))).toEqual([])
  })

  it('anAnswerThatCannotBeReadIsNotKept', async () => {
    const { http } = fakeHttp(() => 'oops')
    const espn = new Espn(http)
    await expect(espn.events(new Date(NOW))).rejects.toThrow()
    expect(await espn.tables(Leagues.of('ned.1')!)).toEqual([])
    expect(await espn.f1Standings()).toBeNull()
  })

  it('summaryIsOnlyForSoccer', async () => {
    const { http, urls } = fakeHttp(() => fixture('summary-arsenal-real.json').map)
    const espn = new Espn(http)
    const cl = EspnParser.soccer(fixture('champions-league.json'))
    const f1 = EspnParser.f1(fixture('f1-abu-dhabi.json'))
    expect(await espn.summary(f1[0]!)).toBeNull()
    expect(urls.length).toBe(0)
    const live = cl.find((it) => it.state === EventState.LIVE)!
    expect((await espn.summary(live))!.goals.length).toBe(6)
    expect(urls).toEqual([`https://site.api.espn.com/apis/site/v2/sports/soccer/${live.league}/summary?event=${live.id}`])
  })

  it('tablesAndStandingsComeFromTheV2Path', async () => {
    const { http, urls } = fakeHttp((u) => (u.indexOf('racing') >= 0 ? fixture('f1-standings.json').map : fixture('eredivisie-table.json').map))
    const espn = new Espn(http)
    expect((await espn.tables(Leagues.of('ned.1')!))[0]!.rows.length).toBe(18)
    expect((await espn.f1Standings())!.drivers[0]!.name).toBe('Kimi Antonelli')
    expect(urls).toEqual(['https://site.api.espn.com/apis/v2/sports/soccer/ned.1/standings', 'https://site.api.espn.com/apis/v2/sports/racing/f1/standings'])
  })
})

describe('summaryTtl', () => {
  it('the line-ups are looked for every minute from an hour and a half before kick-off', () => {
    const min = 60_000
    const kept = (before: number, state: EventState = EventState.PRE) => summaryTtl({ start: 600 * min, state } as SportEvent, (600 - before) * min) / min
    expect([300, 120, 100, 90, 60, -5].map((it) => kept(it))).toEqual([30, 30, 10, 1, 1, 1])
    expect(kept(-30, EventState.LIVE)).toBe(1)
    expect(kept(-130, EventState.DONE)).toBe(30)
  })
})
