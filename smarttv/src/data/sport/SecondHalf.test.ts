// Port of SecondHalfTest.kt.
import { describe, expect, it } from 'vitest'
import type { LiveChannel } from '../LiveChannels'
import { EventState, Sport, SportEvent } from './Model'
import { SecondHalf } from './SecondHalf'

const MIN = 60_000
const ch = { family: '0/c1', name: 'Channel 1' } as unknown as LiveChannel
const match = (clock: string, state: EventState = EventState.LIVE, id = '7', sport: Sport = Sport.SOCCER) =>
  new SportEvent(id, sport, 'eng.1', 'Premier League', 0, 120 * MIN, state, clock)
const watch = (s: SecondHalf, e: SportEvent, from: number, to: number) => {
  for (let m = from; m <= to; m++) s.watching(e, ch, m * MIN)
}

describe('SecondHalf', () => {
  it('left at half time after a while, told once when it goes on', () => {
    const s = new SecondHalf()
    watch(s, match("30'"), 0, 12)
    s.watching(match('HT'), ch, 13 * MIN)
    expect(s.left(14 * MIN)).toBe(true)
    expect(s.started([match('HT')], 20 * MIN)).toEqual([])
    expect(s.started([match("46'")], 28 * MIN).map(([e, c]) => [e.clock, c])).toEqual([["46'", ch]])
    expect(s.waiting).toBe(false)
    expect(s.started([match("47'")], 29 * MIN)).toEqual([])
  })

  it('the scoreboard is a little behind, so the last minutes are the break too', () => {
    expect(SecondHalf.nearBreak(match("45'+2'"))).toBe(true)
    expect(SecondHalf.nearBreak(match("43'"))).toBe(true)
    expect(SecondHalf.nearBreak(match("30'"))).toBe(false)
    expect(SecondHalf.nearBreak(match("60'"))).toBe(false)
    expect(SecondHalf.nearBreak(match('FT', EventState.DONE))).toBe(false)
    expect(SecondHalf.nearBreak(match('HT', EventState.LIVE, '7', Sport.OTHER))).toBe(false)
  })

  it('not for a look in passing, nor for leaving in the middle of a half', () => {
    const short = new SecondHalf()
    watch(short, match('HT'), 0, 5)
    expect(short.left(6 * MIN)).toBe(false)
    const middle = new SecondHalf()
    watch(middle, match("30'"), 0, 20)
    expect(middle.left(21 * MIN)).toBe(false)
    // A TV that slept did not watch.
    const slept = new SecondHalf()
    slept.watching(match('HT'), ch, 0)
    expect(slept.left(60 * MIN)).toBe(false)
  })

  it('another match on is leaving too, and coming back is not being away', () => {
    const s = new SecondHalf()
    watch(s, match('HT'), 0, 12)
    s.watching(match("20'", EventState.LIVE, '8'), ch, 13 * MIN)
    expect(s.waiting).toBe(true)
    s.watching(match('HT'), ch, 14 * MIN)
    expect(s.waiting).toBe(false)
    // The time of before the look elsewhere counts.
    expect(s.left(15 * MIN)).toBe(true)
  })

  it('given up when it is over or takes too long', () => {
    const away = () => {
      const s = new SecondHalf()
      watch(s, match('HT'), 0, 12)
      s.left(12 * MIN)
      return s
    }
    const over = away()
    over.started([match('FT', EventState.DONE)], 20 * MIN)
    expect(over.waiting).toBe(false)
    const long = away()
    long.started([], 30 * MIN)
    expect(long.waiting).toBe(true)
    long.started([], 60 * MIN)
    expect(long.waiting).toBe(false)
  })
})
