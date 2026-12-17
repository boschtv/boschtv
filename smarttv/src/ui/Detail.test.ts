import { describe, expect, it } from 'vitest'
import { seasonLabel } from './Detail'
import { t } from './Texts'

describe('seasonLabel', () => {
  it('names the season and its year', () => {
    expect(seasonLabel(5, 2001)).toBe(t('season_n', 5) + ' · 2001')
  })
  it('leaves the year out when it is not known', () => {
    expect(seasonLabel(2, null)).toBe(t('season_n', 2))
    expect(seasonLabel(2, undefined)).toBe(t('season_n', 2))
  })
})
