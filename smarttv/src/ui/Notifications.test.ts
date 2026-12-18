import { describe, expect, it } from 'vitest'
import { hm } from '../player/TimelineClock'
import { noticeTime } from './Notifications'

describe('noticeTime', () => {
  const now = new Date(2026, 11, 17, 21, 0).getTime()

  it('today: the time alone', () => {
    const at = new Date(2026, 11, 17, 20, 15).getTime()
    expect(noticeTime(at, now)).toBe('20:15')
  })

  it('yesterday says so', () => {
    const at = new Date(2026, 11, 16, 23, 5).getTime()
    expect(noticeTime(at, now)).toBe('Yesterday 23:05')
  })

  it('earlier: the short name of the day, capitalised, then the time', () => {
    const at = new Date(2026, 11, 15, 20, 15).getTime()
    expect(noticeTime(at, now)).toBe('Tue ' + hm(at))
  })
})
