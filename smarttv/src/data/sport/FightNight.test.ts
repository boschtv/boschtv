import { describe, expect, it } from 'vitest'
import { FightNight } from './FightNight'

// Which official poster belongs to a fight night in the guide (FightNightTest.kt); the titles are TMDB's own of 2026.
const found: Array<[string, string | null]> = [
  ['UFC 324: Gaethje vs. Pimblett', '2026-01-24'], ['UFC 325: Volkanovski vs. Lopes 2', '2026-01-31'],
  ['Countdown to WWE Survivor Series: WarGames 2026', '2026-11-28'], ['WWE Survivor Series: WarGames 2026', '2026-11-28'], ['WWE Survivor Series 2011', '2011-11-21'],
  ['Rivals: Fury v Joshua', '2026-11-10'], ['Tyson Fury vs. Anthony Joshua', '2026-12-11'],
  ['Tyson Fury vs. Oleksandr Usyk', '2024-05-18'], ['Oleksandr Usyk vs. Tyson Fury II', '2024-12-21'], ['UFC 32: Showdown', null],
]
const at = (day: string) => Date.parse(day + 'T21:00:00Z')
const pick = (title: string, day: string) => {
  const i = FightNight.pick(title, at(day), found)
  return i < 0 ? null : found[i]![0]
}

describe('FightNight', () => {
  it('a numbered night is that number and no other', () => {
    expect(FightNight.ask('MMA: UFC 325 Volkanovski - Lopes', at('2026-01-31'))).toEqual({ query: 'ufc 325', year: null })
    expect(pick('UFC 325', '2026-01-31')).toBe('UFC 325: Volkanovski vs. Lopes 2')
    expect(pick('UFC 32', '2026-01-31')).toBe('UFC 32: Showdown')
    expect(pick('UFC 326', '2026-01-31')).toBeNull()
  })

  it('a fight is found by both names', () => {
    expect(FightNight.ask('Boksen: Tyson Fury - Anthony Joshua 2 (herhaling)', at('2026-12-11'))).toEqual({ query: 'fury joshua', year: null })
    expect(pick('Boksen: Fury tegen Joshua', '2026-12-12')).toBe('Tyson Fury vs. Anthony Joshua')
    // The rematch is another night: the nearest in time.
    expect(pick('Fury vs. Usyk', '2024-12-22')).toBe('Oleksandr Usyk vs. Tyson Fury II')
    expect(pick('Boxing: Fury vs Wilder', '2026-12-12')).toBeNull()
  })

  it('a name alone needs the week too', () => {
    expect(FightNight.ask('WWE Survivor Series', at('2026-11-28'))).toEqual({ query: 'wwe survivor series', year: 2026 })
    expect(pick('WWE Survivor Series', '2026-11-29')).toBe('WWE Survivor Series: WarGames 2026')
    expect(pick('WWE Survivor Series', '2026-10-01')).toBeNull()
    expect(FightNight.ask('Boxing', at('2026-10-01'))).toBeNull()
  })
})
