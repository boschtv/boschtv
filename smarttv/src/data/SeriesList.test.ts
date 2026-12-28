import { describe, expect, it } from 'vitest'
import file from '../../../app/src/main/assets/filmseries.txt?raw'
import { SeriesList } from './SeriesList'

describe('SeriesListTest', () => {
  const all = SeriesList.parse(file)

  it('theListIsWhole', () => {
    expect(all.length).toBeGreaterThan(200)
    expect(new Set(all.map((it) => it.id)).size).toBe(all.length)
    expect(all.every((it) => it.keys.length >= 2 && it.name.trim() !== '')).toBe(true)
    expect(all.find((it) => it.id === 1241)!.keys[0]).toBe('m:t671')
  })

  it('onlyWithTwoFilmsOrMore', () => {
    const some = SeriesList.parse('# x\n1|One|10,11\n2|Two|20,21,22\n\nbroken')
    expect(SeriesList.inCatalog(some, new Set(['m:t10', 'm:t20', 'm:t22'])).map((it) => it.id)).toEqual([2])
  })

  it('keys', () => {
    expect(SeriesList.idOf('c:1241')).toBe(1241)
    expect(SeriesList.idOf('m:t1241')).toBe(null)
  })
})
