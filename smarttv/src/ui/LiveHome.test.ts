// Port of the rowRank tests of LiveRowsAndStatsTest.kt (statLines and goalText are in MatchStats.test.ts),
// plus the page's own rules: which match a tile shows, the score line, the language of a version, airingKind.
import { describe, expect, it } from 'vitest'
import { GuideGenre } from '../core/GuideGenre'
import type { Airing } from '../data/db/Entities'
import type { LiveChannel, Snapshot } from '../data/LiveChannels'
import { DartsParser } from '../data/sport/DartsParser'
import page from '../data/sport/fixtures/worlds.txt?raw'
import { follow, Follows } from '../data/sport/Follows'
import { LiveSport } from '../data/sport/LiveSport'
import { EventState, Sport, SportEvent, SportKind, Team } from '../data/sport/Model'
import { Tournament } from '../data/sport/Tournament'
import { sortedBy } from '../kit/collections'
import { ChannelTile, continueWatching, languageName, matchOn, ProgrammeTile, programme, rowRank, scoreLine, ShortcutTile, MatchTile, sportRow, allSports, LiveRowData, matchNow, mySport, placeOf, todayRow, withTomorrow } from './LiveHome'
import { airingKind } from './ProgrammePage'

const ch = (family: string, name: string = family) => ({ family, name, archive: false }) as unknown as LiveChannel

function airing(o: Partial<Airing> = {}): Airing {
  return {
    channelId: 1, channelName: 'NPO 1', logo: null, family: '0/npo1', start: 0, stop: 3_600_000, title: 'Show', description: null,
    subtitle: null, categories: null, genres: 0, episode: null, image: null, year: null, ...o,
  }
}

const team = (name: string, score: number | null) => new Team(name, name, name, name.slice(0, 3).toUpperCase(), [], null, score)

function match(state: EventState, versions: LiveSport.Version[], start = 1_000_000): LiveSport.Match {
  const e = new SportEvent('1', Sport.SOCCER, 'ned.1', 'Eredivisie', start, start + 2 * 3_600_000, state, '', team('Ajax', 2), team('PSV', 1))
  return new LiveSport.Match(e, versions)
}

describe('rowRank', () => {
  it('programmes on now and tonight come before the film genres', () => {
    const ids = ['g/k/SPORT', 'films/64', 'tv/series', 'films/now', 'tonight/shows', 'now/tv', 'continue', 'tv/music']
    expect(sortedBy(ids, rowRank)).toEqual(['continue', 'now/tv', 'films/now', 'tonight/shows', 'tv/series', 'films/64', 'tv/music', 'g/k/SPORT'])
  })

  it('the channel rows come before the films', () => {
    const ids = ['films/now', 'popular', 'tonight/tv', 'g/k/GENERAL', 'films/64', 'favorites', 'now/tv', 'continue', 'g/k/SPORT']
    expect(sortedBy(ids, rowRank)).toEqual(['continue', 'now/tv', 'favorites', 'g/k/GENERAL', 'popular', 'tonight/tv', 'films/now', 'films/64', 'g/k/SPORT'])
  })
})

describe('sport on now', () => {
  it('comes first of the programmes', () => {
    expect(sortedBy(['favorites', 'now/tv', 'now/sport', 'continue'], rowRank)).toEqual(['continue', 'now/sport', 'now/tv', 'favorites'])
  })

  it('leaves out the matches, and with sports chosen the other sports', () => {
    const show = (n: number, title: string) => new ProgrammeTile(airing({ title, family: `0/c${n}`, genres: GuideGenre.SPORT, stop: 120 * 60_000 }), ch(`0/c${n}`))
    const rows = [show(1, 'Premier League'), show(2, 'Tennis: ATP'), show(3, 'NFL Total Access'), show(4, 'Darts: Premier League')]
    const matches = [match(EventState.LIVE, [new LiveSport.Version(ch('0/c1'), 'nl', 5 * 60_000, 115 * 60_000)])]
    const titles = (chosen: SportKind[]) => sportRow(rows, matches, new Set(chosen)).map((it) => (it as ProgrammeTile).a.title)
    expect(titles([])).toEqual(['Tennis: ATP', 'NFL Total Access', 'Darts: Premier League'])
    expect(titles([SportKind.DARTS, SportKind.FOOTBALL])).toEqual(['Darts: Premier League'])
  })
})

describe('the same evening of darts', () => {
  const H = 3_600_000
  const worlds = 'PDC World Darts Championship'
  const on = (n: number, name: string, title: string = worlds, from = 0, to = 4) =>
    new ProgrammeTile(airing({ title, family: `0/c${n}`, genres: GuideGenre.SPORT, start: from * H, stop: to * H }), ch(`0/c${n}`, name))
  const events = [1, 2, 3, 4].map((n) => on(n, `SKY SPORTS+ EVENT ${n}`))
  const names = (items: ProgrammeTile[], matches: LiveSport.Match[] = []) => sportRow(items, matches, new Set()).map((it) => (it as ProgrammeTile).ch!.name)

  it('is one tile', () => {
    expect(names(events)).toEqual(['SKY SPORTS+ EVENT 1'])
    expect(names([...events, on(9, 'Sky Sports Darts')])).toEqual(['Sky Sports Darts'])
    // Another evening, and other darts.
    expect(names([...events, on(8, 'A', worlds, 4, 7), on(9, 'B', 'Darts: Premier League')])).toEqual(['SKY SPORTS+ EVENT 1', 'A', 'B'])
    // Football under one title is several matches.
    expect(names([1, 2, 3, 4].map((n) => on(n, `SKY SPORTS+ EVENT ${n}`, 'EFL Championship'))).length).toBe(4)
  })

  it('is no tile when the evening has its own', () => {
    const e = new SportEvent('pdc', Sport.TOURNAMENT, 'pdc', worlds, 0, 4 * H, EventState.LIVE, '', null, null, null, new Tournament('pdc', worlds, SportKind.DARTS, null, [], []))
    const evening = new LiveSport.Match(e, [new LiveSport.Version(ch('0/c20'), 'nl', 0, 4 * H)])
    expect(names(events, [evening])).toEqual([])
    expect(allSports([new LiveRowData('now/sport', '', events)], [evening]).map((r) => r.items.map((it) => it.key))).toEqual([['m/pdc']])
  })

  it("has the guide's picture of a championship whose matches are known", () => {
    const now = Date.parse('2026-12-11T20:00:00Z')
    const e = DartsParser.worlds(2027, page, now)!.event(now)!
    const on = (id: string, image: string | null) => new LiveSport.Version(ch(id), 'nl', e.start, e.end, false, false, e.end, image)
    expect(new LiveSport.Match(e, [on('0/c1', null), on('0/c2', 'poster.jpg'), on('0/c3', 'other.jpg')]).picture).toBe('poster.jpg')
    expect(new LiveSport.Match(e, [on('0/c1', null)]).picture).toBe(null)
    // A night only the guide knows, and a match: they are drawn.
    const night = e.copy({ tournament: new Tournament('n', worlds, SportKind.FIGHTING, null, [], []) })
    expect(new LiveSport.Match(night, [on('0/c1', 'poster.jpg')]).picture).toBe(null)
    expect(match(EventState.LIVE, [on('0/c1', 'poster.jpg')]).picture).toBe(null)
  })
})

describe('all sports', () => {
  const football = match(EventState.LIVE, [new LiveSport.Version(ch('0/c1'), 'nl', 5 * 60_000, 115 * 60_000)])
  const darts = [follow(1, Follows.sportKey(SportKind.DARTS), '')]
  const show = (n: number, title: string, start = 0) => new ProgrammeTile(airing({ title, family: `0/c${n}`, genres: GuideGenre.SPORT, start, stop: 115 * 60_000 }), ch(`0/c${n}`))

  it('the matches are of your sports, and all of them with none chosen', () => {
    expect(mySport([football], [])).toEqual([football])
    expect(mySport([football], darts)).toEqual([])
    expect(mySport([football], [follow(1, Follows.sportKey(SportKind.FOOTBALL), '')])).toEqual([football])
  })

  it('today ends with the way to all sports, also when nothing of your own is on', () => {
    expect(todayRow([football], [])!.items.map((it) => it.key)).toEqual(['m/1', 's/sports'])
    expect(todayRow([football], darts)!.items.map((it) => it.key)).toEqual(['s/sports'])
    expect(todayRow([], darts, true)!.items.map((it) => it.key)).toEqual(['s/sports'])
    expect(todayRow([], darts)).toBeNull()
  })

  it('what starts after tonight is not today, but first in the row of tomorrow', () => {
    const now = new Date(2026, 11, 31, 16, 52).getTime()
    const on = (day: number, hour: number) => match(EventState.PRE, [new LiveSport.Version(ch('0/c1'), 'nl', 0, 1)], new Date(2026, 11, day, hour, 30).getTime())
    const today = (m: LiveSport.Match) => todayRow([m], [], false, now)!.items.map((it) => it.key)
    expect(today(on(31, 20))).toEqual(['m/1', 's/sports'])
    expect(today(on(32, 1))).toEqual(['m/1', 's/sports']) // tonight, after midnight
    expect(today(on(32, 13))).toEqual(['s/sports'])
    expect((todayRow([on(32, 13)], [], false, now)!.items[0] as ShortcutTile).count).toBe(0)

    const rows = [new LiveRowData('now/tv', '', []), new LiveRowData('tomorrow/sport', '', [show(2, 'Tennis: ATP')]), new LiveRowData('g/k/SPORT', '', [])]
    const keys = (r: LiveRowData[]) => r.map((it) => [it.id, it.items.length, it.items[0]?.key === 'm/1'])
    expect(keys(withTomorrow(rows, [on(32, 13)], [], now))).toEqual([['now/tv', 0, false], ['tomorrow/sport', 2, true], ['g/k/SPORT', 0, false]])
    expect(keys(withTomorrow([rows[0]!, rows[2]!], [on(32, 13)], [], now))).toEqual([['now/tv', 0, false], ['tomorrow/sport', 1, true], ['g/k/SPORT', 0, false]])
    expect(withTomorrow(rows, [on(31, 20)], [], now)).toBe(rows)
    expect(withTomorrow(rows, [on(32, 13)], darts, now)).toBe(rows)
  })

  it('the tile of all sports has the sports of today, or the usual ones without a count', () => {
    const tile = (sport: LiveSport.Match[]) => todayRow(sport, darts, true)!.items[0] as ShortcutTile
    expect([tile([football, football]).kinds, tile([football, football]).count]).toEqual([[SportKind.FOOTBALL], 2])
    expect([tile([]).kinds, tile([]).count]).toEqual([[SportKind.FOOTBALL, SportKind.DARTS, SportKind.TENNIS], 0])
  })

  it('has a row for each sport, with a match once and a tile once', () => {
    const tennis = show(2, 'Tennis: ATP')
    const rows = [
      new LiveRowData('now/sport', '', [show(1, 'Premier League', 5 * 60_000), tennis, tennis, show(4, 'Darts: Premier League')]),
      new LiveRowData('now/tv', '', [show(5, 'Darts: World Cup')]),
    ]
    const all = allSports(rows, [football])
    expect(all.map((it) => it.id).sort()).toEqual(['all/DARTS', 'all/FOOTBALL', 'all/TENNIS'])
    expect(all.find((it) => it.id === 'all/FOOTBALL')!.items.map((it) => it.key)).toEqual(['m/1'])
    expect(all.every((it) => it.items.length === 1)).toBe(true)
  })
})

describe('placeOf', () => {
  const show = (n: number, title: string) => new ProgrammeTile(airing({ title, family: `0/c${n}`, stop: 120 * 60_000 }), ch(`0/c${n}`))
  const darts = show(1, 'WK Darts')
  const other = show(2, 'Tennis')
  const m = match(EventState.LIVE, [new LiveSport.Version(ch('0/c1'), 'nl', 0, 120 * 60_000)])
  const today = new LiveRowData('sport', '', [new MatchTile(m), new ShortcutTile(false, false, false, true)])
  const row = (...items: ProgrammeTile[]) => new LiveRowData('now/sport', '', items)

  it('goes along with a programme that became a match of today, not to its neighbour', () => {
    expect(placeOf([today, row(darts, other)], 'now/sport', darts.key, 0, darts, [m])).toEqual(['now/sport', darts.key])
    expect(placeOf([today, row(other)], 'now/sport', darts.key, 0, darts, [m])).toEqual(['sport', 'm/1'])
    expect(placeOf([today], 'now/sport', darts.key, 0, darts, [m])).toEqual(['sport', 'm/1'])
  })

  it('else stays at the same place in the row', () => {
    expect(placeOf([today, row(other)], 'now/sport', darts.key, 3, darts, [])).toEqual(['now/sport', other.key])
    expect(placeOf([today, row(other)], 'now/sport', darts.key, 0, null, [m])).toEqual(['now/sport', other.key])
    expect(placeOf([today], 'now/sport', darts.key, 0, darts, [])).toBeNull()
  })
})

describe('tile keys', () => {
  it('are the Kotlin keys', () => {
    expect(new ChannelTile(ch('0/npo1'), null).key).toBe('c/0/npo1')
    expect(new ProgrammeTile(airing({ start: 5, title: 'Nieuws' }), null).key).toBe('p/0/npo1/5/Nieuws')
    expect(new ShortcutTile(true).key).toBe('s/guide')
    expect(new ShortcutTile(false).key).toBe('s/channels')
    expect(new ShortcutTile(false, true).key).toBe('s/search')
    expect(new ShortcutTile(false, false, false, true).key).toBe('s/sports')
    expect(new ShortcutTile(false, false, false, false, true).key).toBe('s/stats')
    expect(new MatchTile(match(EventState.PRE, [])).key).toBe('m/1')
  })

  it('programme() keeps what the guide said', () => {
    const p = programme(airing({ title: 'Journaal', episode: 'S1 E2', year: 2020 }))
    expect([p.title, p.episode, p.year, p.channelId]).toEqual(['Journaal', 'S1 E2', 2020, 1])
  })
})

describe('matchOn', () => {
  const espn = ch('0/espn')
  const m = match(EventState.LIVE, [new LiveSport.Version(espn, 'nl', 10 * 60_000, 120 * 60_000)])

  it('finds the match a channel shows at those times', () => {
    expect(matchOn([m], '0/espn', 20 * 60_000, 30 * 60_000)).toBe(m)
    expect(matchOn([m], '0/other', 20 * 60_000, 30 * 60_000)).toBeNull()
    expect(matchOn([m], null, 20 * 60_000, 30 * 60_000)).toBeNull()
  })

  it('the programme before a match is not that match', () => {
    // Darts until the football starts, on the same channel.
    expect(matchOn([m], '0/espn', -60 * 60_000, 10 * 60_000)).toBeNull()
    expect(matchOn([m], '0/espn', -60 * 60_000, -15 * 60_000)).toBeNull()
    expect(matchOn([m], '0/espn', 10 * 60_000, 120 * 60_000)).toBe(m)
    // After the match no more.
    expect(matchOn([m], '0/espn', 120 * 60_000, 150 * 60_000)).toBeNull()
  })

  it('a match that runs late stays on its channel past the guide', () => {
    const late = match(EventState.LIVE, LiveSport.runningLate(m.versions, 130 * 60_000))
    expect(matchNow([late], '0/espn', 130 * 60_000)).toBe(late)
    expect(matchNow([late], '0/espn', 150 * 60_000)).toBeNull()
    expect(matchNow([late], '0/other', 130 * 60_000)).toBeNull()
    // The next programme in the guide is a tile of its own.
    expect(matchOn([late], '0/espn', 120 * 60_000, 180 * 60_000)).toBeNull()
  })
})

describe('scoreLine', () => {
  it('is the kick-off before, the score after', () => {
    const start = new Date(2026, 11, 18, 20, 45).getTime()
    expect(scoreLine(match(EventState.PRE, [], start), true)).toBe('20:45')
    expect(scoreLine(match(EventState.LIVE, []), true)).toBe('2 – 1')
    expect(scoreLine(match(EventState.LIVE, []), false)).toBe('–')
  })
})

describe('languageName', () => {
  it('names the language in brackets, with its country', () => {
    expect(languageName(null)).toBeNull()
    expect(languageName('nl')).toMatch(/^\([A-Z][a-z]+\)$/)
    expect(languageName('nl-BE')).toMatch(/^\([A-Z][a-z]+ BE\)$/)
  })
})

describe('airingKind', () => {
  const shown = airing({ title: 'Ajax - PSV', genres: GuideGenre.SPORT, subtitle: 'Eredivisie' })

  it('tells highlights from the whole match', () => {
    const short = airing({ title: 'Ajax - PSV', genres: GuideGenre.SPORT, stop: 30 * 60_000 })
    const summary = airing({ title: 'Ajax - PSV', genres: GuideGenre.SPORT, stop: 90 * 60_000, description: '  Samenvatting van de wedstrijd' })
    const whole = airing({ title: 'Ajax - PSV', genres: GuideGenre.SPORT, stop: 110 * 60_000 })
    expect(airingKind(short, shown)).toBe('Highlights')
    expect(airingKind(summary, shown)).toBe('Highlights')
    expect(airingKind(whole, shown)).toBe('Full match')
  })

  it('names another episode, and nothing when nothing differs', () => {
    const a = airing({ subtitle: 'Part one', episode: 'S1 E1' })
    expect(airingKind(airing({ subtitle: 'Part two', episode: 'S1 E2' }), a)).toBe('Part two')
    expect(airingKind(airing({ subtitle: 'Part one', episode: 'S1 E2' }), a)).toBe('S1 E2')
    expect(airingKind(airing({ subtitle: 'Part one', episode: 'S1 E1' }), a)).toBeNull()
  })
})

describe('continueWatching', () => {
  const snap = (...all: LiveChannel[]) => ({ byFamily: new Map(all.map((c) => [c.family, c])) }) as unknown as Snapshot
  const a = ch('a')
  const b = ch('b')
  const c = ch('c')

  it('is the channel history only, last watched first, one per channel', () => {
    expect(continueWatching(snap(a, b, c), [{ family: 'c' }, { family: 'a' }, { family: 'c' }]).map((it) => it.family)).toEqual(['c', 'a'])
  })

  it('is empty on a fresh profile: the channel the big picture plays does not make a row', () => {
    expect(continueWatching(snap(a, b, c), [])).toEqual([])
  })

  it('leaves out a channel that is no longer on the list', () => {
    expect(continueWatching(snap(a), [{ family: 'gone' }, { family: 'a' }]).map((it) => it.family)).toEqual(['a'])
  })
})
