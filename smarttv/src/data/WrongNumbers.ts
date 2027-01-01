import { Titles } from '../core/Text'

/** A film as the provider lists it, under the key its TMDB number gives. */
export interface Listed {
  readonly key: string
  readonly name: string
  readonly year: number | null
}

interface Suspect<T> {
  film: T
  others: readonly T[]
  anyYear: boolean
  sure: boolean
}

const EDITIONS = ['encore', 'extended', 'remastered', 'imax', 'uncut', 'unrated']
/** What can stand beside those: "Extended Cut", "Encore Re-Release 2026". */
const BESIDE = ['edition', 'version', 'cut', 're', 'release']
const editionWord = new RegExp(EDITIONS.join('|'), 'i')

/**
 * Finds films listed under another film's TMDB number: "Avengers: Endgame Encore" with that of "Avengers:
 * Doomsday". As one film with two files, one device would play the one and another device the other.
 *
 * A different name alone is no reason: "Binnenstebuiten 2" and "Inside Out 2" are one film. An edition of a film
 * none of the number's other names is ("Avengers: Endgame Encore") is in the wrong place. Otherwise the list itself
 * has to have the film under another number: the one this is an edition of, or one of the very same name and year
 * while this number's other names are from other years.
 *
 * Every film is offered to [suspect] first and then to [see]; [found] gives the ones that are in the wrong place.
 */
export class WrongNumbers<T extends Listed> {
  private readonly wanted = new Map<string, Suspect<T>[]>()

  get any(): boolean {
    return this.wanted.size > 0
  }

  /** [others]: what else is listed under the number of [film], by other names. */
  suspect(film: T, others: readonly T[]): void {
    if (others.length === 0 && !editionWord.test(film.name)) return
    const words = Titles.words(film.name)
    const without = plain(words)
    const year = film.year
    if (without.length < words.length && !others.some((o) => equal(Titles.words(o.name), without))) {
      const named = others.filter((o) => {
        const w = Titles.words(o.name)
        return plain(w).length === w.length
      })
      this.want(without, { film, others, anyYear: true, sure: named.length > 0 && !named.some((o) => Titles.sameTitle(without.join(' '), [o.name])) })
    } else if (
      year !== null && others.some((o) => !same(o, film)) &&
      others.every((o) => same(o, film) || (o.year !== null && Math.abs(o.year - year) > 1))
    ) {
      this.want(words, { film, others, anyYear: false, sure: false })
    }
  }

  see(film: T): void {
    const suspects = this.wanted.get(Titles.words(film.name).join(' '))
    if (!suspects) return
    for (const s of suspects) if (film.key !== s.film.key && (s.anyYear || film.year === s.film.year)) s.sure = true
  }

  found(): T[] {
    const byKey = new Map<string, Suspect<T>[]>()
    this.wanted.forEach((suspects) => {
      for (const s of suspects) {
        if (!s.sure) continue
        const list = byKey.get(s.film.key)
        if (list) list.push(s)
        else byKey.set(s.film.key, [s])
      }
    })
    const out: T[] = []
    byKey.forEach((sure) => {
      const first = sure[0] as Suspect<T>
      const stray = sure.map((s) => s.film)
      const all = first.others.concat([first.film])
      // "Avengers: Endgame Encore" goes along with "Avengers: Endgame".
      for (const o of all) {
        if (stray.indexOf(o) < 0 && sure.some((s) => equal(Titles.words(s.film.name), plain(Titles.words(o.name))))) stray.push(o)
      }
      const rest = all.filter((o) => stray.indexOf(o) < 0)
      // Every name is another film's: then there is no telling whose number it is.
      if (rest.length === 0 && all.length > 1) return
      for (const s of stray) if (!rest.some((o) => same(o, s))) out.push(s)
    })
    return out
  }

  private want(words: readonly string[], s: Suspect<T>): void {
    const key = words.join(' ')
    const list = this.wanted.get(key)
    if (list) list.push(s)
    else this.wanted.set(key, [s])
  }
}

const same = (a: Listed, b: Listed): boolean => Titles.sameTitle(a.name, [b.name])
const equal = (a: readonly string[], b: readonly string[]): boolean => a.join(' ') === b.join(' ')

/** "avengers endgame encore" without what only says which edition it is; as it was when nothing else is left. */
function plain(words: string[]): string[] {
  let end = words.length
  let edition = false
  while (end > 0) {
    const w = words[end - 1] as string
    if (EDITIONS.indexOf(w) >= 0) edition = true
    else if (BESIDE.indexOf(w) < 0 && !/^(19|20)\d\d$/.test(w)) break
    end--
  }
  return end > 0 && edition ? words.slice(0, end) : words
}
