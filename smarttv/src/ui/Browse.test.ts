import { describe, expect, it } from 'vitest'
import { thisYear, yearChoices, yearText } from './Browse'
import { t } from './Texts'

describe('yearText', () => {
  it('shows a single year stored as its negative', () => {
    expect(yearText(-thisYear)).toBe(String(thisYear))
    expect(yearText(-1999)).toBe('1999')
  })
  it('shows the recent range for 0', () => {
    expect(yearText(0)).toBe('2020 – ' + (thisYear - 3))
  })
  it('looks up a string resource', () => {
    expect(yearText('all_years')).toBe(t('all_years'))
  })
})

describe('yearChoices', () => {
  it('starts with all years and ends with older', () => {
    expect(yearChoices[0]).toEqual(['all_years', null, null])
    expect(yearChoices[yearChoices.length - 1]).toEqual(['older', null, 1989])
  })
  it('has the last three years singly, then the range', () => {
    expect(yearChoices.slice(1, 4).map((c) => c[1])).toEqual([thisYear, thisYear - 1, thisYear - 2])
    expect(yearChoices[4]).toEqual([0, 2020, thisYear - 3])
  })
  it('lists decades without overlap', () => {
    const decades = yearChoices.filter((c) => typeof c[0] === 'string' && String(c[0]).startsWith('years_'))
    expect(decades.map((c) => [c[1], c[2]])).toEqual([[2010, 2019], [2000, 2009], [1990, 1999]])
  })
})
