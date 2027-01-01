import { describe, expect, it } from 'vitest'
import { LiveChannel } from '../data/LiveChannels'
import { TimelineUi, dayLabel, dayTime, floorHalfHour, hm } from './Timeline'

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime()

describe('clock texts', () => {
  it('hm is the time of day with two digits each', () => {
    expect(hm(at(2026, 3, 9, 7, 5))).toBe('07:05')
    expect(hm(at(2026, 3, 9, 20, 30))).toBe('20:30')
  })

  it('dayLabel is empty today, names tomorrow and yesterday, and otherwise the weekday', () => {
    const now = at(2026, 12, 17, 23, 50) // a Thursday
    expect(dayLabel(at(2026, 12, 17, 0, 1), now)).toBe('')
    expect(dayLabel(at(2026, 12, 18, 0, 5), now)).toBe('Tomorrow ')
    expect(dayLabel(at(2026, 12, 16, 23, 59), now)).toBe('Yesterday ')
    expect(dayLabel(at(2026, 12, 20, 12), now)).toBe('Sunday ')
    // The same day of a later week is not this one.
    expect(dayLabel(at(2026, 12, 23, 12), now)).toBe('Wednesday ')
    expect(dayLabel(at(2026, 12, 24, 12), now)).toBe('Thu 24 Dec ')
    expect(dayLabel(at(2026, 12, 10, 12), now)).toBe('Thu 10 Dec ')
  })

  it('counts calendar days across a clock change', () => {
    // Europe moves the clock on the last Sunday of March: that day has 23 hours.
    const now = at(2026, 3, 28, 12)
    expect(dayLabel(at(2026, 3, 29, 23, 30), now)).toBe('Tomorrow ')
    expect(dayLabel(at(2026, 3, 30, 0, 30), now)).toBe('Monday ')
  })

  it('dayTime puts the day in front of the time, and nothing in front today', () => {
    const today = Date.now()
    expect(dayTime(today)).toBe(hm(today))
    expect(dayTime(today + 24 * 3_600_000)).toBe('Tomorrow ' + hm(today + 24 * 3_600_000))
  })

  it('floorHalfHour goes down to the half hour, also before 1970', () => {
    expect(floorHalfHour(31 * 60_000)).toBe(30 * 60_000)
    expect(floorHalfHour(-1)).toBe(-30 * 60_000)
  })
})

describe('the strip of days', () => {
  const now = at(2026, 12, 27, 14, 10)
  const opened = () => {
    const g = new TimelineUi()
    g.open(0, now)
    return g
  }

  it('goes to another day at the same time of day, and today is now', () => {
    const g = opened()
    expect(g.dayShown(now)).toBe(0)
    g.pickDay(-1, now)
    expect(g.cursor.value).toBe(at(2026, 12, 26, 14, 10))
    expect(g.dayShown(now)).toBe(-1)
    g.cursor.value = at(2026, 12, 28, 20, 30)
    g.pickDay(2, now)
    expect(g.cursor.value).toBe(at(2026, 12, 29, 20, 30))
    g.pickDay(0, now)
    expect(g.cursor.value).toBe(now)
  })

  it('stops at both ends, and the moment stays in the window', () => {
    const g = opened()
    for (const d of [-3, -2, 4, 5]) {
      g.cursor.value = at(2026, 12, 27, 23, 50)
      g.pickDay(d, now)
      expect(g.dayShown(now)).toBe(Math.min(Math.max(d, -2), 4))
      expect(g.cursor.value).toBeGreaterThanOrEqual(g.windowStart.value)
      expect(g.cursor.value).toBeLessThanOrEqual(g.latest)
      expect(g.cursor.value).toBeGreaterThanOrEqual(g.earliest)
    }
  })

  it('counts days across a clock change', () => {
    const before = at(2026, 3, 28, 12)
    const g = new TimelineUi()
    g.open(0, before)
    g.pickDay(2, before)
    expect(g.cursor.value).toBe(at(2026, 3, 30, 12))
    expect(g.dayShown(before)).toBe(2)
  })

  it('another list opens at the channel that plays, and its strip stops at both ends', () => {
    const ch = (n: number) => new LiveChannel('f' + n, 'Channel ' + n, null, [], n, [])
    const g = opened()
    g.toLists()
    expect(g.onLists.value).toBe(false) // nothing to choose
    g.lists.value = [['a', 'A'], ['b', 'B']]
    g.show('a', [ch(1), ch(2), ch(3)], 'f3')
    expect(g.row.value).toBe(2)
    g.toLists()
    expect([g.onDays.value, g.onLists.value]).toEqual([true, true])
    expect(g.nextList(-1)).toBeNull()
    expect(g.nextList(1)).toBe('b')
    g.show('b', [ch(4), ch(5)], 'f3')
    expect(g.row.value).toBe(0)
    expect(g.listShown).toBe('b')
    expect(g.nextList(1)).toBeNull()
    g.leaveStrips()
    expect([g.onDays.value, g.onLists.value]).toEqual([false, false])
  })
})
