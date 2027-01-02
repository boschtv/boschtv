/**
 * Which of TMDB's films goes by the name a provider lists, for a film without a TMDB number or with another
 * film's. Pure rules, the same in both apps (FilmByName.kt). Strict on purpose: another film's description
 * is worse than none.
 */
import { Titles } from '../core/Text'

/** One film in TMDB's answer to a search. [names]: in the viewer's language and the original. */
export interface Candidate {
  readonly id: number
  readonly names: readonly string[]
  readonly year: number | null
}

const single = <T>(list: readonly T[]): T | null => (list.length === 1 ? list[0]! : null)

export const FilmByName = {
  /** Whether [a] and [b] are one name: every word alike, or the same letters ("Spiderman", "Spider-Man"). */
  same(a: string, b: string): boolean {
    const x = Titles.words(a).join('')
    return x.length > 0 && x === Titles.words(b).join('')
  },

  /** The film of exactly that name: of that year, else of the year before or after. Without a year only when there is just one. */
  pick(name: string, year: number | null, found: readonly Candidate[]): Candidate | null {
    const named = found.filter((c) => c.names.some((n) => FilmByName.same(name, n)))
    if (year === null) return single(named)
    const exact = named.filter((c) => c.year === year)
    return exact.length > 0 ? exact[0]! : single(named.filter((c) => c.year !== null && Math.abs(c.year - year) <= 1))
  },

  /**
   * The films [name] may be another release of: "Avengers Endgame Encore" begins with "Avengers: Endgame".
   * So does a sequel, so this alone is not enough: TMDB's other titles for the film must have the whole name.
   * The year says nothing here, as it is that of the new release.
   */
  releasesOf(name: string, found: readonly Candidate[]): Candidate[] {
    const w = Titles.words(name)
    return found.filter((c) => c.names.some((n) => {
      const t = Titles.words(n)
      return t.length > 0 && t.length < w.length && t.every((x, i) => x === w[i])
    })).slice(0, 2)
  },
}
