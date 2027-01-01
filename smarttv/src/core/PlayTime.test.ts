import { describe, expect, it } from 'vitest'
import { PlayTime } from './PlayTime'

/** Same cases as PlayTimeTest.kt. */
describe('PlayTime', () => {
  const made = () => {
    const kept: Array<[string, number]> = []
    const o = { at: 0, kept, time: null as unknown as PlayTime, play: (key: string, seconds: number, playing = true) => { for (let i = 0; i < seconds; i++) { o.at += 1000; o.time.tick(key, playing) } } }
    o.time = new PlayTime(() => o.at, (key, ms) => kept.push([key, ms / 1000]))
    o.time.tick('a', true)
    return o
  }

  it('passes on what plays every five minutes, and the rest when it stops', () => {
    const o = made()
    o.play('a', 400)
    o.time.stop()
    o.time.stop()
    expect(o.kept).toEqual([['a', 300], ['a', 100]])
  })

  it('does not count a pause, nor a device that was asleep', () => {
    const o = made()
    o.play('a', 30)
    o.play('a', 600, false)
    o.play('a', 31)
    o.at += 3_600_000
    o.play('a', 10)
    o.time.stop()
    expect(o.kept).toEqual([['a', 69]])
  })

  it('keeps titles apart', () => {
    const o = made()
    o.play('a', 20)
    o.play('b', 21)
    o.time.stop()
    expect(o.kept).toEqual([['a', 20], ['b', 20]])
  })
})
