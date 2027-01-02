/**
 * Whether a series goes by another one's name in the provider's list: "Mayfair Witches" listed as "Anne+", with the
 * TMDB number of the first. The titles of its episodes tell ("Mayfair Witches - S01E01"). Pure rules, the same in
 * both apps (SeriesName.kt). Only ever for a name that differs from TMDB's: that alone may just be a translation.
 */
import { maskOfBits } from '../core/Kt'
import { Genre } from '../core/Taxonomy'
import { Titles } from '../core/Text'
import type { TrendEntity } from './db/Entities'
import { FilmByName } from './FilmByName'

/** What is for children: films of these kinds are dubbed in countries that keep the sound of every other film. */
export const FOR_CHILDREN = maskOfBits(Genre.KIDS.bit, Genre.FAMILY.bit, Genre.ANIMATION.bit)

/** What the series is really called, and the year it began. */
export interface RealName {
  readonly name: string
  readonly year: number | null
}

export const SeriesName = {
  /** The series most of [episodes] (their titles as the provider wrote them) name; null when they name none. */
  inEpisodes(episodes: readonly string[]): string | null {
    const said = new Map<string, { name: string; n: number }>()
    episodes.forEach((e) => {
      const name = Titles.seriesOfEpisode(e)
      const id = name === null ? '' : Titles.words(name).join('')
      if (name === null || id === '') return
      const had = said.get(id)
      if (had) had.n++
      else said.set(id, { name, n: 1 })
    })
    let most: { name: string; n: number } | null = null
    for (const it of Array.from(said.values())) if (most === null || it.n > most.n) most = it
    return most !== null && most.n * 2 > episodes.length ? most.name : null
  },

  /**
   * Whether [said] is one of [names]: the same name, or one with more around it ("Anne Rice's Mayfair Witches").
   * Not for a name of one word: "Dark Matter" is not "Dark".
   */
  fits(said: string, names: readonly string[]): boolean {
    const words = new Set(Titles.words(said))
    return names.some((n) => {
      const w = Titles.words(n)
      return FilmByName.same(said, n) || (w.length > 1 && w.every((x) => words.has(x)))
    })
  },
}

/** A series' real name, and the provider's entry (its number there) it was found for. */
export interface ListedReal {
  readonly sourceId: number
  readonly real: RealName
}

/** The lists Trends.realName keeps, by title key. */
export function realNames(rows: readonly TrendEntity[]): Map<string, ListedReal> {
  const out = new Map<string, ListedReal>()
  rows.forEach((r) => {
    const [id, year, name] = r.titleKey.split('\n')
    if (id === undefined || year === undefined || name === undefined) return
    out.set(r.listId.slice('real:'.length), { sourceId: Number(id), real: { name, year: year === '' ? null : Number(year) } })
  })
  return out
}
