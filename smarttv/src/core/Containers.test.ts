// The same cases as Android's ContainersTest.kt.
import { expect, it } from 'vitest'
import { Containers } from './Containers'

const MIN = 60_000

it('one channel that only comes in the other container says nothing about the next', () => {
  const c = new Containers()
  c.played('ts', 'a', 0)
  c.played('m3u8', 'b', MIN)
  expect(c.first(MIN)).toBe('ts')
})

it('two channels in a row: the next starts on the other container, for ten minutes', () => {
  const c = new Containers()
  c.played('ts', 'a', 0)
  c.played('m3u8', 'b', MIN)
  c.played('m3u8', 'c', 2 * MIN)
  expect(c.first(3 * MIN)).toBe('m3u8')
  expect(c.first(11 * MIN)).toBe('ts')
  c.played('ts', 'd', 4 * MIN)
  expect(c.first(4 * MIN)).toBe('ts')
})

it('a line that never played its own container uses the other after one channel', () => {
  const c = new Containers()
  c.played('m3u8', 'a', MIN)
  expect(c.first(2 * MIN)).toBe('m3u8')
  expect(c.first(12 * MIN)).toBe('ts')
  c.played('m3u8', 'a', 12 * MIN)
  expect(c.first(13 * MIN)).toBe('m3u8')
})

it('an account without MPEG-TS starts on HLS', () => {
  const c = new Containers()
  c.begin('m3u8')
  expect(c.first(0)).toBe('m3u8')
})
