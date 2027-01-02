import { describe, expect, it } from 'vitest'
import { Language } from '../core/Language'
import { openIdb } from '../kit/idb'
import { KIND_MOVIE, KIND_SERIES, OTHER_LANGUAGE } from './db/Entities'
import { OtherTitle, OtherTitles, otherLine, otherListing, type OtherListing } from './OtherTitles'
import { Wanted } from './Wanted'

const film = (id: number, name: string, year: number | null, language: Language | null, tmdb: string | null = null, quality: string | null = null, poster: string | null = null): OtherListing =>
  ({ kind: KIND_MOVIE, id, name, year, language, tmdb, container: 'mkv', quality, poster })

const sirat = film(1, 'Sirât', 2025, Language.SPANISH, '1151272', null, 'https://image.tmdb.org/t/p/w600/a.jpg')
const all = [
  sirat, film(2, 'Sirat', 2025, Language.FRENCH, '1151272'), film(3, 'Sirat', 2025, Language.SPANISH, '1151272', '4K'),
  film(4, 'El Sirat', 2011, Language.ARABIC), film(5, 'Dune', 2021, Language.OTHER, '438631'), film(6, 'Dune', 2021, null),
  film(7, 'خانه دوست', 1987, Language.PERSIAN),
]
let n = 0
async function stored(list: readonly OtherListing[] = all) {
  const idb = await openIdb({ name: 'other-' + n++, version: 1, stores: [{ name: 'meta', keyPath: 'key' }, { name: 'chunks', keyPath: ['t', 'g', 'c'] }] } as never)
  const o = new OtherTitles(idb)
  const w = await o.writer(KIND_MOVIE)
  list.forEach((l) => w.add(l))
  await w.commit()
  await w.drop()
  return { o, idb }
}
const keys = (found: readonly OtherTitle[]) => found.map((it) => it.key)

/** The same cases as OtherTitlesTest.kt. */
describe('OtherTitles', () => {
  it('a listing comes back as it was', () => {
    for (const l of all.concat(film(8, 'Tab\there', null, null))) expect(otherListing(KIND_MOVIE, otherLine(l))).toEqual({ ...l, name: l.name.replace('\t', ' ') })
    expect(otherListing(KIND_MOVIE, 'cut off\t12')).toBeNull()
  })

  it('a title is found once, with its languages', async () => {
    const found = await (await stored()).o.search(new Wanted({ text: 'sirat' }))
    expect(keys(found)).toEqual(['m:t1151272', 'm:n:el sirat:2011'])
    expect(found[0]!.languages).toEqual([Language.SPANISH, Language.FRENCH])
    expect(found[0]!.listings.map((it) => it.id)).toEqual([1, 3, 2])
  })

  it('kind and years count', async () => {
    const { o } = await stored()
    expect(await o.search(new Wanted({ text: 'sirat', kind: KIND_SERIES }))).toEqual([])
    expect(keys(await o.search(new Wanted({ text: 'sirat', years: [{ from: 2010, to: 2019 }] })))).toEqual(['m:n:el sirat:2011'])
    expect(await o.search(new Wanted({ text: 'دوست' }))).toHaveLength(1)
    expect(await o.search(new Wanted({ text: 's' }))).toHaveLength(0)
  })

  it('what is stored plays in each language', async () => {
    const { o } = await stored()
    const core = (await o.search(new Wanted({ text: 'sirat' })))[0]!.core(5)
    expect(core.lang).toBe(OTHER_LANGUAGE)
    expect(core.poster).toBe('https://image.tmdb.org/t/p/w600/a.jpg')
    expect(core.alts).toBe('1;;main;es\n3;mkv;4K;same\n2;mkv;fr')
    // The same again with the next update: nothing to write.
    const again = await o.of(KIND_MOVIE, new Set(['m:t1151272']), new Set(['sirat|2025']))
    expect(again.map((it) => it.core(6).coreHash)).toEqual([core.coreHash])
  })

  it('a language that is not known is not named', async () => {
    // One without a number goes with the one of the same name and year that has it.
    const found = await (await stored()).o.search(new Wanted({ text: 'dune' }))
    expect(keys(found)).toEqual(['m:t438631'])
    expect(found[0]!.languages).toEqual([])
    expect(found[0]!.core(1).alts!.split('\n')[0]).toBe('5;;main;other')
  })

  it('without commit the old list stays', async () => {
    const { o, idb } = await stored()
    const w = await o.writer(KIND_MOVIE)
    w.add(film(9, 'Half', 2020, null))
    await w.drop()
    expect(await o.search(new Wanted({ text: 'sirat' }))).toHaveLength(2)
    expect(await idb.count('chunks')).toBe(1)
    await o.clear()
    expect(await o.search(new Wanted({ text: 'sirat' }))).toHaveLength(0)
    expect(await idb.count('chunks')).toBe(0)
  })

  it('a newer list takes the place of the old one, block for block', async () => {
    const { o, idb } = await stored(Array.from({ length: 4001 }, (_x, i) => film(i + 1, 'Title ' + i, 2000, Language.GERMAN)))
    expect(await idb.count('chunks')).toBe(3)
    expect(keys(await o.search(new Wanted({ text: 'title 4000' })))).toEqual(['m:n:title 4000:2000'])
    for (let i = 0; i < 2; i++) {
      const w = await o.writer(KIND_MOVIE)
      w.add(sirat)
      await w.commit()
      await w.drop()
      expect(await idb.count('chunks')).toBe(1)
      expect(await o.search(new Wanted({ text: 'sirat' }))).toHaveLength(1)
    }
  })

  it('English comes first', () =>
    expect(OtherTitle.of([film(1, 'A', 2000, Language.GERMAN), film(2, 'A', 2000, Language.ENGLISH)])[0]!.languages).toEqual([Language.ENGLISH, Language.GERMAN]))
})
