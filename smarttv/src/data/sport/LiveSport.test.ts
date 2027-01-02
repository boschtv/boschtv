// The Kotlin app has no test for LiveSport; this checks how it joins ESPN's events and the guide, with fakes for both.
import { describe, expect, it, vi } from 'vitest'
import { ContentPrefs } from '../../core/Taxonomy'
import type { AppDatabase } from '../db/AppDatabase'
import type { Airing, ProgrammeEntity } from '../db/Entities'
import type { LiveChannel, LiveChannels } from '../LiveChannels'
import type { Prefs } from '../Prefs'
import type { Espn } from './Espn'
import type { Boxing } from './Boxing'
import type { Darts } from './Darts'
import type { F1Api } from './F1Api'
import { EspnParser } from './EspnParser'
import { at, fixture } from './Fixtures'
import { LiveSport } from './LiveSport'
import { EventState, MomentKind } from './Model'

const NOW = at('2026-12-09T20:53:00Z')
const events = EspnParser.soccer(fixture('champions-league.json'))
const arsenal = events.find((it) => it.id === '401915367')!

const channel = (family: string, name: string, archive: boolean = false) => ({ family, name, archive, main: { name }, copies: [{ id: 1 }] }) as unknown as LiveChannel

function airing(family: string, name: string, title: string, subtitle: string | null, from: string, to: string, id: number = 1): Airing {
  return { channelId: id, channelName: name, logo: null, family, start: at(from), stop: at(to), title, description: null, subtitle, categories: 'Sport|Voetbal', genres: 0, episode: null, image: null, year: null }
}

function make(opts: { guide?: Airing[]; channels?: LiveChannel[]; espn?: Partial<Espn>; after?: Partial<ProgrammeEntity>[] } = {}) {
  const channels = opts.channels ?? [channel('0/ziggo-sport-2', 'Ziggo Sport 2', true), channel('2/tnt-1', 'TNT Sports 1')]
  const airings = vi.fn(async (_from: number, _to: number, _genres: number, _without: number, _limit: number) =>
    opts.guide ?? [
      airing('0/ziggo-sport-2', 'Ziggo Sport 2', 'UEFA Champions League', 'Arsenal - Real Madrid', '2026-12-09T20:00:00Z', '2026-12-09T22:00:00Z', 1),
      airing('2/tnt-1', 'TNT Sports 1', 'Arsenal / Real Madrid', null, '2026-12-09T19:30:00Z', '2026-12-09T22:15:00Z', 2),
    ])
  const espn = { events: vi.fn(async () => events), summary: vi.fn(async () => null), tournaments: vi.fn(async () => []), ...opts.espn } as unknown as Espn
  const f1 = { lastRace: async () => null, season: async () => [] } as unknown as F1Api
  const darts = { worlds: async () => null } as unknown as Darts
  const db = { channels: () => ({ airings, programmes: async () => opts.after ?? [] }) } as unknown as AppDatabase
  const live = {
    async snapshot() {
      return { all: channels, byFamily: new Map(channels.map((it) => [it.family, it])), of: () => null }
    },
  } as unknown as LiveChannels
  const prefs = { contentNow: async () => new ContentPrefs() } as unknown as Prefs
  return { sport: new LiveSport(espn, f1, darts, {} as Boxing, db, live, prefs), espn, airings, channels }
}

describe('LiveSport', () => {
  it('puts the channels of a match in the viewer\'s language first', async () => {
    const { sport } = make()
    const today = await sport.today(NOW)
    const m = today.find((it) => it.event.id === arsenal.id)!
    expect(m.versions.map((it) => it.channel.name)).toEqual(['Ziggo Sport 2', 'TNT Sports 1'])
    expect(m.versions.map((it) => it.language)).toEqual(['nl', 'en'])
    expect(m.best.channel.name).toBe('Ziggo Sport 2')
    expect(m.unsure).toBe(false)
    expect(m.over).toBe(false)
    expect(m.onAir(NOW)).toBe(true)
    // Only the matches a channel shows are left.
    expect(today.map((it) => it.event.id)).toEqual([arsenal.id])
  })

  it('says what is finished before the guide does, and what comes next', async () => {
    const done = events.map((it) => (it.id === arsenal.id ? it.copy({ state: EventState.DONE }) : it))
    const same = { start: at('2026-12-09T22:00:00Z'), title: 'UEFA Champions League', subtitle: 'Arsenal - Real Madrid' }
    const next = { start: at('2026-12-09T22:30:00Z'), title: 'World\'s Strongest Man', subtitle: null }
    const { sport } = make({ espn: { events: vi.fn(async () => done) }, after: [same, next] })
    await sport.today(at('2026-12-09T21:55:00Z'))
    const on = sport.over.value.find((it) => it.family === '0/ziggo-sport-2')!
    expect([on.start, on.stop, on.next?.title]).toEqual([at('2026-12-09T20:00:00Z'), at('2026-12-09T22:00:00Z'), 'World\'s Strongest Man'])
    expect(LiveSport.finishedOn(sport.over.value, '0/ziggo-sport-2', on.start, on.stop)).toBe(on)
    expect(LiveSport.finishedOn(sport.over.value, '0/ziggo-sport-2', on.stop, on.stop + 1)).toBe(null)
    // Still being played: nothing is finished, whatever the clock says.
    const { sport: playing } = make()
    await playing.today(NOW)
    expect(playing.over.value).toEqual([])
  })

  it('keeps the score of a match that is on no channel up to date', async () => {
    const opened = events.find((it) => it.id !== arsenal.id && it.home !== null)!.copy({ state: EventState.LIVE, clock: "61'" })
    const matches = vi.fn(async () => [opened.copy({ clock: "63'" })])
    const { sport } = make({ espn: { matches } })
    const now = await sport.fresh(new LiveSport.Match(opened, []))
    expect(now.event.clock).toBe("63'")
    expect(now.versions).toEqual([])
    // What is over does not change any more, and is not asked for.
    await sport.fresh(new LiveSport.Match(opened.copy({ state: EventState.DONE }), []))
    expect(matches).toHaveBeenCalledTimes(1)
  })

  it('reads the guide and the scoreboard once a minute', async () => {
    const { sport, espn, airings } = make()
    await sport.today(NOW)
    await sport.today(NOW + 59_000)
    expect(espn.events).toHaveBeenCalledTimes(1)
    expect(airings).toHaveBeenCalledTimes(1)
    await sport.today(NOW + 61_000)
    expect(espn.events).toHaveBeenCalledTimes(2)
  })

  it('without any answer keeps the last matches, and asks again soon', async () => {
    let down = false
    const { sport, espn } = make({ espn: { events: vi.fn(async () => { if (down) throw new Error('down'); return events }) } })
    expect((await sport.today(NOW)).length).toBe(1)
    expect(sport.settled).toBe(true)
    down = true
    expect((await sport.today(NOW + 61_000)).length).toBe(1)
    expect(sport.settled).toBe(false)
    down = false
    await sport.today(NOW + 72_000)
    expect(sport.settled).toBe(true)
    expect(espn.events).toHaveBeenCalledTimes(3)
  })

  it('a match that is on goes to the channel that shows it now', () => {
    const min = 60_000
    const v = (family: string, start: number, stop: number) => new LiveSport.Version(channel(family, family), 'nl', start * min, stop * min)
    const m = new LiveSport.Match(arsenal, LiveSport.onNowFirst([v('a', 90, 150), v('b', 0, 120), v('c', 0, 130)], 60 * min))
    expect(m.versions.map((it) => it.channel.family)).toEqual(['b', 'c', 'a'])
    expect(m.onAir(60 * min)).toBe(true)
    // The one that starts later shows something else for now: its page, not the channel.
    expect(m.versions.map((it) => m.later(it, 60 * min))).toEqual([false, false, true])
    expect(new LiveSport.Match(arsenal, [v('a', 90, 150)]).onAir(60 * min)).toBe(false)
    expect(new LiveSport.Match(arsenal, [v('a', 65, 150)]).onAir(60 * min)).toBe(true)
  })

  it('keeps a match that runs late, past the guide', () => {
    const min = 60_000
    const v = (family: string, stop: number, guess: boolean = false) => new LiveSport.Version(channel(family, family), 'nl', 0, stop * min, guess)
    const until = (now: number, ...list: LiveSport.Version[]) => LiveSport.runningLate(list, now * min).map((it) => it.until / min)
    // Both channels stay; one that stopped long before the others had another part of it, and a guess is no promise.
    expect(until(250, v('a', 240), v('b', 225))).toEqual([265, 265])
    expect(until(250, v('a', 240), v('b', 100), v('c', 240, true))).toEqual([265, 100, 240])
    expect(until(200, v('a', 240))).toEqual([240])
    // Not for ever.
    expect(until(240 + 4 * 60 + 1, v('a', 240))).toEqual([240])
    const match = new LiveSport.Match(arsenal, LiveSport.runningLate([v('a', 240), v('b', 240)], 250 * min))
    expect(match.channelsNow('a', 250 * min).map((it) => it.channel.family)).toEqual(['a', 'b'])
  })

  it('reads yesterday too in the small hours only', async () => {
    const day = new Date(NOW)
    const night = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 1).getTime()
    const { sport, espn } = make()
    await sport.today(night)
    expect(espn.events).toHaveBeenCalledTimes(2)
    await sport.today(night + 4 * 3_600_000)
    expect(espn.events).toHaveBeenCalledTimes(3)
  })

  it('offers the other channels of the match being watched, not one that is off the air, and the ones that may have it last', async () => {
    const { sport } = make()
    const m = (await sport.today(NOW))[0]!
    const ch = m.best.channel
    const V = LiveSport.Version
    const other = (family: string) => channel(family, family)
    const versions = [new V(ch, 'nl', 0, 100), new V(other('6/signal-2'), 'nl-BE', 10, 90), new V(other('6/late'), 'nl-BE', 60, 200), new V(other('6/maybe'), 'nl-BE', 0, 100, true)]
    const match = new LiveSport.Match(m.event, versions)
    expect(match.channelsNow(ch.family, 50).map((it) => it.channel.family)).toEqual([ch.family, '6/signal-2', '6/maybe'])
    // The same when the finder keeps them apart.
    const apart = new LiveSport.Match(m.event, versions.slice(0, 3), [], versions.slice(3))
    expect(apart.channelsNow(ch.family, 50)).toEqual(match.channelsNow(ch.family, 50))
    expect(apart.channelsNow('6/maybe', 50)).toHaveLength(3)
    expect(apart.unsure).toBe(false)
    // The only one on air, and a channel that shows something else.
    expect(match.channelsNow(ch.family, 95)).toEqual([versions[0], versions[2], versions[3]])
    expect(match.channelsNow(ch.family, 5)).toEqual([versions[0], versions[3]])
    expect(new LiveSport.Match(m.event, versions.slice(0, 3)).channelsNow(ch.family, 5)).toEqual([])
    expect(match.channelsNow('0/npo-1', 50)).toEqual([])
    expect(match.channelsNow(null, 50)).toEqual([])
  })

  it('never throws: a failed read gives the last list, or nothing', async () => {
    let fail = false
    const { sport } = make({ espn: { events: async () => { if (fail) throw new Error('down'); return events } } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fail = true
    expect(await sport.today(NOW)).toEqual([])
    fail = false
    expect((await sport.today(NOW + 61_000)).length).toBe(1)
    fail = true
    expect((await sport.today(NOW + 122_000)).length).toBe(1)
  })

  it('knows what a channel can switch to at once, while the list is being made again', async () => {
    let wait: Promise<void> | null = null
    const { sport } = make({ espn: { events: async () => { await wait; return events } } })
    const family = '0/ziggo-sport-2'
    expect(sport.knownOn(family, NOW)).toBeNull()
    expect(sport.settled).toBe(false)
    await sport.today(NOW)
    expect(sport.settled).toBe(true)
    let go = () => {}
    wait = new Promise((r) => { go = () => r() })
    const next = sport.today(NOW + 61_000)
    expect(sport.knownOn(family, NOW + 61_000)?.channelsNow(family, NOW + 61_000).length).toBe(2)
    go()
    expect((await next).length).toBe(1)
  })

  it('tries again soon after a failed read, not a minute later', async () => {
    let fail = true
    const { sport } = make({ espn: { events: async () => { if (fail) throw new Error('down'); return events } } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await sport.today(NOW)).toEqual([])
    expect(sport.settled).toBe(false)
    fail = false
    expect((await sport.today(NOW + 11_000)).length).toBe(1)
    expect(sport.settled).toBe(true)
  })

  it('tells which match is on a channel now, and its moments when the channel has catch-up', async () => {
    const withGoals = arsenal.copy({ moments: [{ kind: MomentKind.GOAL, minute: "2'", player: 'Mbappé', home: false, at: null, penalty: false, ownGoal: false }] })
    const { sport } = make({ espn: { events: async () => [withGoals], summary: async () => null } })
    expect((await sport.onChannel('0/ziggo-sport-2', at('2026-12-09T20:30:00Z')))?.event.id).toBe(arsenal.id)
    expect(await sport.onChannel('0/ziggo-sport-2', at('2026-12-09T23:30:00Z'))).toBeNull()
    const moments = await sport.moments()
    expect(moments.map((it) => it.key)).toEqual([`${arsenal.id}|GOAL|2'|Mbappé`])
    expect(moments[0]!.channel.name).toBe('Ziggo Sport 2')
    // The scoreboard has no clock time: the summary is asked, and has none either.
    expect(await sport.timeOf(moments[0]!)).toBeNull()
  })

  it('finds a played match when the guide shows it again later', async () => {
    const played = arsenal.copy({ state: EventState.DONE, start: at('2026-12-08T20:00:00Z'), end: at('2026-12-08T22:00:00Z') })
    const guide = [airing('0/ziggo-sport-2', 'Ziggo Sport 2', 'UEFA Champions League', 'Arsenal - Real Madrid', '2026-12-10T02:00:00Z', '2026-12-10T04:00:00Z')]
    const { sport } = make({ guide, espn: { events: async () => [played] } })
    const repeats = await sport.repeats(NOW)
    expect(repeats.length).toBe(1)
    expect(repeats[0]!.channel.family).toBe('0/ziggo-sport-2')
    expect((await sport.repeatOn('0/ziggo-sport-2', at('2026-12-10T03:00:00Z'), at('2026-12-10T03:30:00Z')))?.event.id).toBe(arsenal.id)
    expect(await sport.repeatOn('2/tnt-1', 0, Number.MAX_VALUE)).toBeNull()
  })

  it('a match the guide only names by its league is a guess', async () => {
    const guide = [airing('0/ziggo-sport-2', 'Ziggo Sport 2', 'UEFA Champions League', null, '2026-12-09T20:00:00Z', '2026-12-09T22:00:00Z')]
    const { sport } = make({ guide })
    const today = await sport.today(NOW)
    expect(today.length).toBeGreaterThan(0)
    expect(today.every((it) => it.unsure)).toBe(true)
  })
})

describe('shownBefore', () => {
  const before = (title: string, list: Airing[]) => {
    const db = { channels: () => ({ airingsOf: async () => list }) } as unknown as AppDatabase
    const none = {} as unknown
    return new LiveSport(none as Espn, none as F1Api, none as Darts, none as Boxing, db, none as LiveChannels, none as Prefs)
      .shownBefore(airing('a', 'A', title, null, '2026-12-09T20:00:00Z', '2026-12-09T22:00:00Z'))
  }
  const on = (title: string, from: string, to: string) => airing('b', 'B', title, null, from, to)

  it('a match that was on hours before is shown again', async () => {
    expect(await before('Ajax - PSV', [on('Ajax - PSV', '2026-12-09T14:00:00Z', '2026-12-09T16:00:00Z')])).toBe(true)
  })

  it('not for the same match on another channel, a short summary, or a tournament of many days', async () => {
    expect(await before('Ajax - PSV', [on('Ajax - PSV', '2026-12-09T19:30:00Z', '2026-12-09T22:00:00Z')])).toBe(false)
    expect(await before('Ajax - PSV', [on('Ajax - PSV', '2026-12-09T14:00:00Z', '2026-12-09T14:15:00Z')])).toBe(false)
    expect(await before('Darts - World Championship', [on('Darts - World Championship', '2026-12-09T12:00:00Z', '2026-12-09T16:00:00Z')])).toBe(false)
  })
})
