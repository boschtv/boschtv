import { describe, expect, it } from 'vitest'
import { SleepTimer } from './SleepTimer'

// Kotlin has no test for SleepTimer.
describe('SleepTimer', () => {
  const make = () => {
    const clock = { t: 1_000_000 }
    return { clock, timer: new SleepTimer(() => clock.t) }
  }

  it('is off at first', () => {
    const { timer } = make()
    expect(timer.until.value).toBeNull()
    expect(timer.minutesLeft()).toBe(0)
    expect(timer.due()).toBe(false)
  })

  it('goes through the steps and then off again', () => {
    const { timer, clock } = make()
    const seen: number[] = []
    for (let i = 0; i < 5; i++) { timer.cycle(); seen.push(timer.minutesLeft()) }
    expect(seen).toEqual([15, 30, 60, 90, 0])
    expect(timer.until.value).toBeNull()
    // Part way through a step the next press goes to the next longer time.
    timer.cycle()
    timer.cycle()
    clock.t += 5 * 60_000
    expect(timer.minutesLeft()).toBe(25)
    timer.cycle()
    expect(timer.minutesLeft()).toBe(30)
  })

  it('rounds the minutes left up', () => {
    const { timer, clock } = make()
    timer.set(2)
    clock.t += 1
    expect(timer.minutesLeft()).toBe(2)
    clock.t += 60_000
    expect(timer.minutesLeft()).toBe(1)
  })

  it('is due once, when the time is up', () => {
    const { timer, clock } = make()
    timer.set(1)
    clock.t += 59_999
    expect(timer.due()).toBe(false)
    clock.t += 1
    expect(timer.due()).toBe(true)
    expect(timer.until.value).toBeNull()
    expect(timer.due()).toBe(false)
  })

  it('set(0) turns it off', () => {
    const { timer } = make()
    timer.set(30)
    timer.set(0)
    expect(timer.until.value).toBeNull()
  })
})
