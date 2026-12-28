import { describe, expect, it } from 'vitest'
import { BackGuard } from './BackGuard'

describe('BackGuard', () => {
  it('takes a press held a little long as one step', () => {
    const g = new BackGuard()
    expect(g.skips(1000, 0)).toBe(false)
    g.acts(1000, 1000)
    g.shown(1016)
    expect(g.skips(1000, 1)).toBe(true)
    expect(g.skips(1000, 0)).toBe(false)
  })

  it('does not count every press made while the TV was busy', () => {
    const g = new BackGuard()
    // Pressed at 1000, 1400 and 1800, all handled at 2000; the panel is gone from the screen at 2200.
    g.acts(1000, 2000)
    expect(g.skips(1400, 0)).toBe(true)
    g.shown(2200)
    expect(g.skips(1800, 0)).toBe(true)
    expect(g.skips(2100, 0)).toBe(true)
    expect(g.skips(2300, 0)).toBe(false)
  })

  it('counts quick presses when the screen keeps up', () => {
    const g = new BackGuard()
    for (const t of [1000, 1150, 1300]) {
      expect(g.skips(t, 0)).toBe(false)
      g.acts(t, t + 5)
      g.shown(t + 25)
    }
  })

  it('does not lock the viewer in when the screen never shows', () => {
    const g = new BackGuard()
    g.acts(1000, 1000)
    expect(g.skips(2000, 0)).toBe(true)
    expect(g.skips(4100, 0)).toBe(false)
  })
})
