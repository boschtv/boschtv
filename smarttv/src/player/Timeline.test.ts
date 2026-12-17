import { describe, expect, it } from 'vitest'
import { dayLabel, dayTime, floorHalfHour, hm } from './Timeline'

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
