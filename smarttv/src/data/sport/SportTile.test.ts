// Port of SportTileTest.kt. The other team sports from recorded ESPN answers of 2026-12-26, and how a sport tile looks without a picture.
import { describe, expect, it } from 'vitest'
import type { ProgrammeEntity } from '../db/Entities'
import { EspnParser } from './EspnParser'
import { fixture } from './Fixtures'
import { MatchAlerts } from './MatchAlerts'
import { GuideItem, MatchFinder } from './MatchFinder'
import { EventState, Leagues, Sport, SportEvent, SportKind, Team } from './Model'
import { SportTile } from './SportTile'

const league = (code: string) => Leagues.other.find((it) => it.code === code)!
const nba = EspnParser.other(fixture('nba.json'), league('nba'))
const jazz = nba.find((it) => it.id === '401910189')!
const panthers = EspnParser.other(fixture('nhl.json'), league('nhl'))[0]!
const bristol = EspnParser.other(fixture('rugby-prem.json'), league('rugby.prem')).find((it) => it.id === '604649')!
const arsenal = EspnParser.soccer(fixture('champions-league.json')).find((it) => it.id === '401915367')!

const team = (color: string | null, alternate: string | null = null) => new Team('1', 'A', 'A', 'A', [], null, null, color, alternate)
const on = (title: string, categories: string | null = null) => ({ title, categories, subtitle: null }) as unknown as ProgrammeEntity
const item = (title: string, e: SportEvent, category: string | null, subtitle: string | null = null) =>
  new GuideItem('k', 'Sport 1', 'NL', e.start - 5 * 60_000, e.start + 150 * 60_000, title, subtitle, null, category)

describe('SportTileTest', () => {
  it('otherSportsAreReadWithScoresAndColours', () => {
    expect(jazz.sport).toBe(Sport.OTHER)
    expect(jazz.leagueName).toBe('NBA')
    expect(jazz.state).toBe(EventState.LIVE)
    expect(jazz.clock).toBe('4:06 - 3rd')
    expect(jazz.home!.name).toBe('Utah Jazz')
    expect(jazz.home!.score).toBe(69)
    expect(jazz.away!.score).toBe(86)
    expect(jazz.home!.color).toBe('4e008e')
    expect(jazz.home!.alternateColor).toBe('79a3dc')
    expect(jazz.end).toBe(jazz.start + 150 * 60_000)
    expect(jazz.moments).toEqual([])
    const pre = nba.find((it) => it.state === EventState.PRE)!
    expect(pre.clock).toBe('')
    expect(pre.home!.score).toBeNull()
    // A club without a crest or a colour is still a match.
    expect(bristol.home!.logo).toBeNull()
    expect(bristol.state).toBe(EventState.DONE)
  })

  it('aGameClockIsNotAFootballMinute', () => {
    expect(jazz.copy({ clock: '59:00 - 2nd' }).secondHalf).toBe(false)
    expect(arsenal.secondHalf).toBe(true)
  })

  it('theGuideHasToNameBothTeamsInFull', () => {
    expect(MatchFinder.matches(jazz, item('NBA: Utah Jazz - Indiana Pacers', jazz, 'Basketbal'))).toBe(true)
    expect(MatchFinder.matches(jazz, item('NBA', jazz, null, 'Pacers @ Jazz'))).toBe(true)
    // The city alone: every American league has a team there.
    expect(MatchFinder.matches(jazz, item('Utah - Indiana', jazz, 'Sport'))).toBe(false)
    // With the league named the cities are enough.
    expect(MatchFinder.matches(panthers, item('NHL: Florida - Tampa Bay', panthers, 'Sport'))).toBe(true)
    expect(MatchFinder.matches(panthers, item('Live NHL Ice Hockey | Tampa Bay at Florida', panthers, null))).toBe(true)
    expect(MatchFinder.matches(panthers, item('NHL: Florida - Boston', panthers, 'Sport'))).toBe(false)
    expect(MatchFinder.matches(panthers, item('NHL: Florida Panthers - Tampa Bay Lightning', panthers, 'Hockey'))).toBe(true)
    // Another sport by its own words.
    expect(MatchFinder.matches(panthers, item('Panthers - Lightning', panthers, 'Rugby'))).toBe(false)
    expect(MatchFinder.matches(bristol, item('Bristol Rugby - Newcastle Falcons', bristol, 'Basketball'))).toBe(false)
  })

  it('aLeagueNameAloneIsNoGuess', () => {
    expect(MatchFinder.round([jazz], [item('NBA', jazz, 'Basketbal')], new Map()).size).toBe(0)
  })

  it('onlyTheStartAndTheEndAreNews', () => {
    const h = jazz.home!
    const more = jazz.copy({ home: new Team(h.id, h.name, h.shortName, h.abbreviation, h.aliases, h.logo, 72, h.color, h.alternateColor) })
    expect(MatchAlerts.changes(jazz.copy({ state: EventState.PRE }), jazz)).toEqual([MatchAlerts.Change.KickOff])
    expect(MatchAlerts.changes(jazz, more)).toEqual([])
    expect(MatchAlerts.changes(jazz, jazz.copy({ state: EventState.DONE }))).toEqual([MatchAlerts.Change.FullTime])
  })

  it('whichSportAProgrammeIs', () => {
    const kind = (title: string, ...categories: string[]) => SportTile.kindOf(categories, title)
    expect(kind('World Darts Championship')).toBe(SportKind.DARTS)
    expect(kind('World Grand Prix', 'Darts')).toBe(SportKind.DARTS)
    expect(kind('Colts - Bengals', 'American Football')).toBe(SportKind.AMERICAN_FOOTBALL)
    expect(kind('Studio', 'Sport', 'Voetbal')).toBe(SportKind.FOOTBALL)
    expect(kind('Basketball Champions League')).toBe(SportKind.BASKETBALL)
    expect(kind('NHL: Bruins - Islanders')).toBe(SportKind.ICE_HOCKEY)
    expect(kind('Hoofdklasse', 'Hockey')).toBe(SportKind.HOCKEY)
    expect(kind('Formule 1: Grand Prix van Abu Dhabi')).toBe(SportKind.MOTORSPORT)
    expect(kind('Veldrijden: Wereldbeker')).toBe(SportKind.CYCLING)
    expect(kind('NK Schaatsen')).toBe(SportKind.WINTER)
    expect(kind('Tafeltennis')).toBe(SportKind.OTHER)
    expect(kind('Fußball', 'Fußball')).toBe(SportKind.FOOTBALL)
    // A word inside another word is not the sport.
    expect(kind('Skippy')).toBeNull()
    expect(kind('Journaal', 'Nieuws')).toBeNull()
  })

  it('anEventsKindIsItsLeagues', () => {
    expect(SportTile.kindOfEvent(jazz)).toBe(SportKind.BASKETBALL)
    expect(SportTile.kindOfEvent(bristol)).toBe(SportKind.RUGBY)
    expect(SportTile.kindOfEvent(arsenal)).toBe(SportKind.FOOTBALL)
  })

  it('eachClubInItsOwnColour', () => {
    expect(SportTile.colours(jazz.home, jazz.away)).toEqual(['#4a0e7c', '#133867'])
    // Two red clubs: the second one's other colour.
    expect(SportTile.colours(team('e20520'), team('d01317', '1d428a'))).toEqual(['#7c0e1b', '#153065'])
    // No colour, white, grey or black: the calm blue.
    expect(SportTile.colours(team('', null), team('000000', 'ffffff'))).toEqual(['#2b3350', '#1f2540'])
    expect(SportTile.colours(null, team('9ca0a3'))).toEqual(['#2b3350', '#1f2540'])
  })
})

describe('faded', () => {
  it('goes into the night blue of the app', () => {
    expect(SportTile.faded('#0a0a24')).toBe('#0a0a24')
    expect(SportTile.faded('#ff0000')).toBe('#600717')
  })

  it('aChannelNamedAfterARaceShowsSomethingElse', () => {
    expect(SportTile.otherSport(null, on('World Darts Championship'))).toBe(true)
    expect(SportTile.otherSport(null, on('Studio', 'Sport|Voetbal'))).toBe(true)
    expect(SportTile.otherSport(null, on('Formule 1: Grand Prix van Abu Dhabi'))).toBe(false)
    // The scoreboard goes before the guide; not known is not another sport.
    expect(SportTile.otherSport(arsenal, on('Formule 1: Grand Prix van Abu Dhabi'))).toBe(true)
    expect(SportTile.otherSport(null, on('Journaal', 'Nieuws'))).toBe(false)
    expect(SportTile.otherSport(null, null)).toBe(false)
  })
})
