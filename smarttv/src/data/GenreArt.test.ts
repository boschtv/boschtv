import { expect, it } from 'vitest'
import { Genre, Mix } from '../core/Taxonomy'
import { KIND_SERIES } from './db/Entities'
import { Card } from './Catalog'
import { genreArt } from './Recommender'

const card = (key: string, genres: number, backdrop: string | null = key): Card => new Card(key, KIND_SERIES, key, 2026, null, backdrop, 7, genres, 0, 0, 0, 0, null)

it('a mix chooses before its genres, and no picture is there twice', () => {
  const cards = [card('both', Mix.ROMCOM.bits), card('comedy', Genre.COMEDY.bit), card('none', Genre.ROMANCE.bit, null)]
  const art = genreArt([Genre.COMEDY.bit, Genre.ROMANCE.bit, Mix.ROMCOM.bits], cards)
  expect(art).toEqual(new Map([[Mix.ROMCOM.bits, 'both'], [Genre.COMEDY.bit, 'comedy']]))
})
