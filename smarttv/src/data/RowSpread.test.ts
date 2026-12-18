import { describe, it, expect } from 'vitest'
import { Card } from './Catalog'
import { HomeRow, RowStyle, spreadOut } from './Recommender'

describe('RowSpreadTest', () => {
  const card = (key: string) => new Card(key, 1, key, 2024, null, null, 7.0, 0, 0, 0, 0, 0, null)
  const row = (id: string, keys: string[], style: RowStyle = RowStyle.POSTER) => new HomeRow(id, id, keys.map(card), style)
  const keys = (r: HomeRow) => r.cards.map((it) => it.key)

  it('titleInViewAboveMovesPastTheVisiblePart', () => {
    const rows = spreadOut([row('action', ['a', 'b', 'c']), row('scifi', ['a', 'x', 'y', 'z'])], 2)
    expect(keys(rows[1]!)).toEqual(['x', 'y', 'a', 'z'])
  })

  it('titleStaysInEveryRowItBelongsTo', () => {
    const rows = spreadOut([row('action', ['a', 'b']), row('adventure', ['a', 'c']), row('scifi', ['a', 'd'])], 2)
    rows.forEach((r) => expect(keys(r)).toContain('a'))
    expect(keys(rows[0]!)).toEqual(['a', 'b'])
    expect(keys(rows[1]!)).toEqual(['c', 'a'])
    expect(keys(rows[2]!)).toEqual(['d', 'a'])
  })

  it('titleOnlyFurtherBackInAnEarlierRowDoesNotCount', () => {
    const rows = spreadOut([row('action', ['b', 'c', 'a']), row('scifi', ['a', 'x'])], 2)
    expect(keys(rows[1]!)).toEqual(['a', 'x'])
  })

  it('rankedAndPersonalRowsKeepTheirOrder', () => {
    const rows = spreadOut(
      [row('continue', ['a', 'b'], RowStyle.WIDE), row('top10', ['a', 'c'], RowStyle.TOP), row('mylist', ['a', 'd']), row('action', ['a', 'e'])],
      2,
    )
    expect(keys(rows[1]!)).toEqual(['a', 'c'])
    expect(keys(rows[2]!)).toEqual(['a', 'd'])
    expect(keys(rows[3]!)).toEqual(['e', 'a'])
  })

  it('filmSeriesKeepsItsOrderOfRelease', () => {
    const rows = spreadOut([row('action', ['part1', 'b']), row('col-10', ['part1', 'part2', 'part3'])], 2)
    expect(keys(rows[1]!)).toEqual(['part1', 'part2', 'part3'])
  })
})
