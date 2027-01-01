import { expect, test } from 'vitest'
import { carried, knownFirst } from './choosing'

test('what is carried takes the place it is put at, and the rest closes up', () => {
  const order = ['nl', 'en', 'de', 'fr']
  expect(carried(order, 'nl', 2)).toEqual(['en', 'de', 'nl', 'fr'])
  expect(carried(order, 'fr', 0)).toEqual(['fr', 'nl', 'en', 'de'])
  expect(carried(order, 'en', 1)).toEqual(order)
  expect(order).toEqual(['nl', 'en', 'de', 'fr'])
})

test('what the provider has comes first, the most of it on top; the rest goes by name', () => {
  const counts = new Map([['de', 5], ['en', 900]])
  expect(knownFirst(['fr', 'de', 'ar', 'en'], counts, (it) => it)).toEqual([['en', 'de'], ['ar', 'fr']])
})
