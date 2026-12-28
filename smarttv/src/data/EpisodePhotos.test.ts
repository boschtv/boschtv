import { expect, it } from 'vitest'
import { delay } from '../kit/scope'
import { EpisodeEntity } from './db/Entities'
import { EpisodePhotos, photoOf } from './EpisodePhotos'

const ep = (n: number, image: string | null = `http://dead/${n}.jpg`, key = 's:t1') =>
  EpisodeEntity({ id: `${key}/${n}`, titleKey: key, season: 1, number: n, name: 'E' + n, container: null, durationSecs: 0, image, plot: null })

function make(answer: (e: EpisodeEntity) => string | null) {
  const asked: EpisodeEntity[][] = []
  const stored: EpisodeEntity[] = []
  const photos = new EpisodePhotos(
    async (eps) => {
      asked.push(eps)
      return eps.map((e) => ({ ...e, image: answer(e) }))
    },
    async (eps) => void stored.push(...eps),
    10,
  )
  return { photos, asked, stored }
}

it('replaces a photo that does not load, a row in one go', async () => {
  const { photos, asked, stored } = make((e) => (e.number === 3 ? null : 'tmdb/' + e.number))
  const row = [1, 2, 3].map((n) => ep(n))
  row.forEach((e) => photos.missing(e))
  row.forEach((e) => photos.missing(e))
  // At once: no longer the dead one.
  expect(photoOf(row[0]!, photos.instead.value)).toBeNull()
  await delay(60)
  expect(asked.map((l) => l.map((e) => e.image))).toEqual([[null, null, null]])
  expect(row.map((e) => photoOf(e, photos.instead.value))).toEqual(['tmdb/1', 'tmdb/2', null])
  expect(stored.map((e) => e.image)).toEqual(['tmdb/1', 'tmdb/2'])
  // The provider's list, read again: the dead links count as no photo.
  expect(photos.without([ep(1), ep(9, 'http://fine/9.jpg')]).map((e) => e.image)).toEqual([null, 'http://fine/9.jpg'])
})

it('keeps the series picture without an answer, and still looks up the next one', async () => {
  const { photos, asked, stored } = make((e) => {
    if (e.titleKey === 's:t1') throw new Error('TMDB is down')
    return 'tmdb/' + e.number
  })
  photos.missing(ep(1))
  await delay(40)
  expect(photoOf(ep(1), photos.instead.value)).toBeNull()
  photos.missing(ep(2, undefined, 's:t2'))
  // No photo to begin with, or a blank one: nothing to look up here.
  photos.missing(ep(4, null))
  photos.missing(ep(5, ''))
  expect(photoOf(ep(5, ''), photos.instead.value)).toBeNull()
  await delay(60)
  expect(stored.length).toBe(1)
  expect(asked.length).toBe(2)
})
