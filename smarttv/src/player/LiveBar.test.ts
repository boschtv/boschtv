/** The same cases as LiveBarTest.kt. */
import { expect, test } from 'vitest'
import { liveBar } from './LiveBar'

const m = (minutes: number) => minutes * 60_000

test('at the live moment the picture and live are in one place', () => {
  expect(liveBar(m(600), m(660), m(630), m(630), false)).toEqual({ at: 0.5, live: 0.5, end: null, left: 0 })
})
test('behind live in the programme that is on', () => {
  expect(liveBar(m(600), m(660), m(615), m(630), false)).toEqual({ at: 0.25, live: 0.5, end: null, left: m(15) })
})
test('from the start of a programme that is on shows live too', () => {
  expect(liveBar(m(600), m(660), m(600), m(630), true)).toEqual({ at: 0, live: 0.5, end: null, left: m(30) })
})
test('behind live in the programme before, the bar runs on to live', () => {
  expect(liveBar(m(600), m(660), m(640), m(680), false)).toEqual({ at: 0.5, live: 1, end: 0.75, left: m(40) })
})
test('a programme that is over has no live moment, only what is left of it', () => {
  expect(liveBar(m(600), m(660), m(615), m(900), true)).toEqual({ at: 0.25, live: null, end: null, left: m(45) })
})
test('without a guide it is the half hour', () => {
  expect(liveBar(null, null, m(615), m(622.5), false)).toEqual({ at: 0.5, live: 0.75, end: null, left: m(7.5) })
})
test('never a time left below zero', () => {
  expect(liveBar(m(600), m(660), m(631), m(630), false).left).toBe(0)
})
