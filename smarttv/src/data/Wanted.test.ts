import { beforeAll, describe, expect, it } from 'vitest'
import { Genre } from '../core/Taxonomy'
import { maskOr } from '../core/Kt'
import { Texts, counted, listed, partTitle, wantedTitle, yearsTitle } from '../ui/Texts'
import { Sort } from './Catalog'
import { Wanted, yearChoices } from './Wanted'

const y = (from: number, to: number) => ({ from, to })

describe('WantedTest', () => {
  it('this year and the last by themselves, then what is left of the decade, then whole decades', () => {
    const all = yearChoices(2027)
    expect(all.slice(0, 4)).toEqual([y(2027, 2027), y(2026, 2026), y(2020, 2025), y(2010, 2019)])
    expect(all[all.length - 1]).toEqual(y(1900, 1909))
  })
  it('no year is missed or counted twice, whatever year it is', () => {
    for (let now = 2027; now <= 2041; now++) {
      const years: number[] = []
      for (const c of yearChoices(now)) for (let n = c.from; n <= c.to; n++) years.push(n)
      expect(years.sort((a, b) => a - b)).toEqual(Array.from({ length: now - 1899 }, (_, i) => 1900 + i))
    }
  })
  it('one letter is not a question yet, a filter or an order is', () => {
    expect(new Wanted().asked).toBe(false)
    expect(new Wanted({ text: 'b' }).asked).toBe(false)
    expect(new Wanted({ text: 'ba' }).asked).toBe(true)
    expect(new Wanted({ kind: 0 }).asked).toBe(true)
    expect(new Wanted({ sort: Sort.RATING }).asked).toBe(true)
    expect(new Wanted({ sort: Sort.MATCH }).asked).toBe(false)
  })
  it('the best match comes first only with something typed', () => {
    expect(new Wanted({ text: 'batman' }).order).toBe(Sort.MATCH)
    expect(new Wanted({ genres: Genre.HORROR.bit }).order).toBe(Sort.NEW)
    expect(new Wanted({ genres: Genre.HORROR.bit, sort: Sort.MATCH }).order).toBe(Sort.NEW)
    expect(new Wanted({ text: 'batman', sort: Sort.RATING }).order).toBe(Sort.RATING)
  })
  it('years stay newest first, and choosing one again takes it off', () => {
    const w = new Wanted().toggleYears(y(1930, 1939)).toggleYears(y(1940, 1949))
    expect(w.years).toEqual([y(1940, 1949), y(1930, 1939)])
    expect(w.toggleYears(y(1940, 1949)).years).toEqual([y(1930, 1939)])
  })
  it('a filter can be dropped by itself', () => {
    const w = new Wanted({ text: 'bat', kind: 0 }).toggleGenre(Genre.HORROR).toggleYears(y(1930, 1939))
    expect(w.parts).toEqual(['YEARS', 'GENRES', 'KIND'])
    expect(w.without('GENRES').parts).toEqual(['YEARS', 'KIND'])
    expect(w.plain().id).toBe(new Wanted({ text: 'bat' }).id)
    expect(w.toggleGenre(Genre.HORROR).genres).toBe(0)
  })
  it("sport and children's titles show when asked for by name, and a child finds nothing else", () => {
    expect(new Wanted({ text: 'batman' }).query().genresNone).toBe(0)
    expect(new Wanted({ kind: 0 }).query().genresNone).toBe(maskOr(Genre.SPORT.bit, Genre.KIDS.bit))
    expect(new Wanted({ text: 'batman', kids: true }).query().genresAny).toBe(Genre.KIDS.bit)
  })
})

describe('in words', () => {
  beforeAll(() => Texts.init('en'))
  it('names years, lists and what was asked', () => {
    expect(yearsTitle(y(1994, 1994))).toBe('1994')
    expect(yearsTitle(y(1990, 1999))).toBe('1990s')
    expect(yearsTitle(y(2020, 2025))).toBe('2020 to 2025')
    expect(listed(['A', 'B', 'C'])).toBe('A, B and C')
    const w = new Wanted({ text: 'bat ', kind: 0 }).toggleGenre(Genre.HORROR).toggleYears(y(1930, 1939)).toggleYears(y(1940, 1949))
    expect(partTitle(w, 'YEARS')).toBe('1940s and 1930s')
    expect(wantedTitle(w)).toContain('Horror, 1940s and 1930s')
    expect(wantedTitle(new Wanted({ text: 'bat' }))).toBe('Films and series')
    expect(counted(w, 1)).toBe('1 film')
  })
})
