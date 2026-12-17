import { describe, expect, it } from 'vitest'
import { LAYER_FADE_IN, LAYER_FADE_OUT, parseLink, Tab, TAB_FADE } from './MainActivity'

describe('parseLink', () => {
  it('reads the host and the query of a boschtv link', () => {
    const l = parseLink('boschtv://search?q=Dune%20Part+Two&x=1')!
    expect(l.host).toBe('search')
    expect(l.query('q')).toBe('Dune Part Two')
    expect(l.query('x')).toBe('1')
    expect(l.query('y')).toBeNull()
    expect(parseLink('boschtv://play?key=m123')!.query('key')).toBe('m123')
    expect(parseLink('boschtv://live')!.host).toBe('live')
  })
  it('something that is not a link: null', () => {
    expect(parseLink('search')).toBeNull()
  })
})

describe('Tab and the fades', () => {
  it('has the Kotlin order and labels', () => {
    expect(Tab.entries.map((t) => t.name)).toEqual(['SEARCH', 'HOME', 'MOVIES', 'SERIES', 'GENRES', 'MYLIST', 'LIVE', 'SETTINGS'])
    expect(Tab.MYLIST.label).toBe('tab_my_list')
  })
  it('keeps the Kotlin milliseconds', () => {
    expect([LAYER_FADE_IN, LAYER_FADE_OUT, TAB_FADE]).toEqual([260, 180, 180])
  })
})
