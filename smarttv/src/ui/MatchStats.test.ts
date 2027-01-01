// Port of the statLines and goalText tests of LiveRowsAndStatsTest.kt (rowRank belongs to the Live TV page),
// plus momentText.
import { describe, expect, it } from 'vitest'
import { Goal, Moment, MomentKind, SideStats, Tries } from '../data/sport/Model'
import { goalText, momentText, statGroups, statLines } from './MatchStats'

const side = (possession: number | null = null, shots: number | null = null, onTarget: number | null = null) =>
  new SideStats(possession, shots, onTarget, null, null, null, null)

describe('LiveRowsAndStatsTest (stats)', () => {
  it('stat lines leave out what ESPN has no number for', () => {
    const lines = statLines(side(58, 9, 3), side(42, 4, null), (k) => 's' + k)
    expect(lines.length).toBe(3)
    expect(lines[0].home).toBe('58%')
    expect(lines[0].away).toBe('42%')
    expect(lines[0].homeShare).toBeCloseTo(0.58, 3)
    expect(lines[2].home).toBe('3')
    expect(lines[2].away).toBe('0')
    expect(lines[2].homeShare).toBeCloseTo(1, 3)
    expect(lines[1].label).toBe('sstat_shots')
  })

  it('all the numbers by group, without what there is no number for', () => {
    const numbers = (possession: number, shots: number, onTarget: number, corners: number, fouls: number, passes: Tries, crosses: Tries) =>
      new SideStats(possession, shots, onTarget, corners, fouls, 1, 0, null, null, null, passes, crosses)
    const groups = statGroups(numbers(63.5, 10, 3, 4, 9, new Tries(371, 443), new Tries(2, 8)), numbers(36.5, 17, 7, 1, 12, new Tries(430, 494), new Tries(0, 6)), (k) => 's' + k)
    expect(groups.map((it) => it.title)).toEqual([null, 'sgroup_attack', 'sgroup_passing', 'sgroup_discipline'])
    expect(groups[2].lines.map((it) => [it.home, it.away])).toEqual([['443', '494'], ['84%', '87%'], ['2/8', '0/6']])
    expect(groups[2].note).toBe('snumbers_arrived')
    // No red card for either: no line about them.
    expect(groups[3].lines.length).toBe(2)
    expect(statGroups(side(), side(), () => '')).toEqual([])
  })

  it('no numbers at all gives no lines and an even bar never divides by zero', () => {
    expect(statLines(side(), side(), () => '')).toEqual([])
    const l = statLines(side(null, 0), side(null, 0), () => '')
    expect(l.length).toBe(1)
    expect(l[0].homeShare).toBeCloseTo(0.5, 3)
  })

  it('a goal reads minute, scorer and how', () => {
    expect(goalText(new Goal("23'", 'Pavlidis', true, false, false))).toBe("23' Pavlidis")
    expect(goalText(new Goal("45'+2'", 'Parrott', true, true, false))).toBe("45'+2' Parrott (P)")
    expect(goalText(new Goal('', '', false, false, true))).toBe('? (OG)')
  })

  it('possession adds up to 100', () => {
    const l = statLines(side(63.5), side(36.5), () => '')
    expect([l[0].home, l[0].away]).toEqual(['64%', '36%'])
  })

  it('possession of 0 and 0 is no number yet', () => {
    expect(statLines(side(0), side(0), () => '')).toEqual([])
  })

  it('one side without possession is the rest of 100', () => {
    const l = statLines(side(null), side(30), () => '')
    expect([l[0].home, l[0].away]).toEqual(['70%', '30%'])
  })

  it('a goal or a card in the list to watch again', () => {
    expect(momentText(new Moment(MomentKind.GOAL, "23'", 'Pavlidis', true, null, true))).toBe("⚽ 23' Pavlidis (P)")
    expect(momentText(new Moment(MomentKind.YELLOW, "41'", 'Tchouaméni', false, null))).toBe("🟨 41' Tchouaméni")
    expect(momentText(new Moment(MomentKind.RED, "80'", '', false, null))).toBe("🟥 80'")
  })
})
