// InProgressTest.kt: the next-episode guard and the credits rule.
import { describe, expect, it } from 'vitest'
import { NextGuard, seenToCredits } from './EpisodeRules'

describe('NextGuard', () => {
  it('many presses are one episode', () => {
    const g = new NextGuard()
    expect(g.holdsNext(0)).toBe(false)
    g.begin(1000)
    for (let at = 1100; at <= 4000; at += 200) expect(g.holdsOk(at)).toBe(true)
    g.playing(4000)
    g.playing(4500)
    expect(g.holdsOk(4600)).toBe(true)
    expect(g.holdsOk(5200)).toBe(true) // playing for a while, but still the same burst
    expect(g.holdsOk(6000)).toBe(false)
    expect(g.holdsNext(6050)).toBe(false)
  })

  it('an episode that does not start gives the keys back', () => {
    const g = new NextGuard()
    g.begin(0)
    expect(g.holdsOk(9_900)).toBe(true)
    expect(g.holdsOk(10_100)).toBe(false)
  })

  it('on another button OK is the viewer\'s again', () => {
    const g = new NextGuard()
    g.begin(0)
    g.move()
    expect(g.holdsOk(500)).toBe(false)
    expect(g.holdsNext(600)).toBe(true)
  })
})

describe('seenToCredits', () => {
  it('leaving in the credits is seen', () => {
    expect(seenToCredits(2_200_000, 2_400_000, 2_150_000)).toBe(true)
    expect(seenToCredits(2_100_000, 2_400_000, 2_150_000)).toBe(false)
    expect(seenToCredits(1_300_000, 2_400_000, 1_200_000)).toBe(false) // "credits" halfway: not trusted
    expect(seenToCredits(2_200_000, 2_400_000, null)).toBe(false)
    expect(seenToCredits(2_200_000, 0, 2_150_000)).toBe(false)
  })
})
