/** data/Wanted.kt: what the search page is asked for. */
import { bitAnd } from './db/Bits'
import { Genre } from '../core/Taxonomy'
import { maskHas, maskOr } from '../core/Kt'
import { SearchText } from '../core/SearchText'
import { Titles } from '../core/Text'
import { sortedByDescending, sumOf } from '../kit/collections'
import { Sort, TitleQuery } from './Catalog'

/** One year, or a stretch of them, as the search page offers them. */
export interface Years {
  readonly from: number
  readonly to: number
}

/** Before this there were hardly any films; what a provider calls older is a mistake. */
const OLDEST = 1900

export const sameYears = (a: Years, b: Years): boolean => a.from === b.from && a.to === b.to

/** This year and the last one by themselves, then what is left of their decade, then whole decades. `Years.choices` */
export function yearChoices(thisYear: number): Years[] {
  const out: Years[] = [{ from: thisYear, to: thisYear }, { from: thisYear - 1, to: thisYear - 1 }]
  let to = thisYear - 2
  while (to >= OLDEST) {
    const from = Math.floor(to / 10) * 10
    out.push({ from, to })
    to = from - 1
  }
  return out
}

/** What can be chosen on the search page besides the text. */
export type Part = 'YEARS' | 'GENRES' | 'KIND'

export interface WantedInit {
  text?: string
  kind?: number | null
  genres?: number
  years?: readonly Years[]
  sort?: Sort | null
  services?: number
  kids?: boolean
}

/**
 * What the search page is asked for: what was typed and everything that was chosen, all of it together. Several
 * genres are all meant at once (a comedy that is a romance too), of several years any will do.
 */
export class Wanted {
  readonly text: string
  readonly kind: number | null
  readonly genres: number
  readonly years: readonly Years[]
  /** Null: what fits best with something typed, the newest without. */
  readonly sort: Sort | null
  readonly services: number
  /** A child's profile: only what is made for children, whatever was typed. */
  readonly kids: boolean
  /** What was typed as words; one letter finds everything, so it does not count yet. */
  readonly words: string[]
  private readonly glob: string | null

  constructor(init: WantedInit = {}) {
    this.text = init.text ?? ''
    this.kind = init.kind ?? null
    this.genres = init.genres ?? 0
    this.years = init.years ?? []
    this.sort = init.sort ?? null
    this.services = init.services ?? 0
    this.kids = init.kids ?? false
    const words = SearchText.words(this.text)
    this.words = sumOf(words, (it) => it.length) >= 2 ? words : []
    this.glob = SearchText.glob(this.words)
  }

  copy(changes: WantedInit): Wanted {
    return new Wanted({ text: this.text, kind: this.kind, genres: this.genres, years: this.years, sort: this.sort, services: this.services, kids: this.kids, ...changes })
  }

  /** The same question, for an effect to start again on (data classes compare by what is in them). */
  get id(): string {
    return JSON.stringify([this.text, this.kind, this.genres, this.years, this.sort?.name ?? null, this.services, this.kids])
  }

  /** Found by name in another alphabet: what the database finds still has to be looked through. */
  get named(): boolean {
    return this.glob !== null
  }
  get typed(): boolean {
    return this.named || (this.words.length > 0 && Titles.fold(this.text).length >= 2)
  }
  get parts(): Part[] {
    const out: Part[] = []
    if (this.years.length > 0) out.push('YEARS')
    if (this.genres !== 0) out.push('GENRES')
    if (this.kind !== null) out.push('KIND')
    return out
  }
  /** Something to look for; otherwise the page shows what there is to choose from. */
  get asked(): boolean {
    return this.typed || this.parts.length > 0 || (this.sort !== null && this.sort !== Sort.MATCH)
  }
  get order(): Sort {
    if (this.sort !== null && (this.typed || this.sort !== Sort.MATCH)) return this.sort
    return this.typed ? Sort.MATCH : Sort.NEW
  }

  without(part: Part): Wanted {
    switch (part) {
      case 'YEARS': return this.copy({ years: [] })
      case 'GENRES': return this.copy({ genres: 0 })
      case 'KIND': return this.copy({ kind: null })
    }
  }
  /** Only what was typed. */
  plain(): Wanted {
    return this.copy({ kind: null, genres: 0, years: [] })
  }

  has(y: Years): boolean {
    return this.years.some((it) => sameYears(it, y))
  }
  /** Kept in the order of [yearChoices], whatever was chosen first. */
  toggleYears(y: Years): Wanted {
    const years = this.has(y) ? this.years.filter((it) => !sameYears(it, y)) : this.years.concat([y])
    return this.copy({ years: sortedByDescending(years, (it) => it.to) })
  }
  toggleGenre(g: Genre): Wanted {
    return this.copy({ genres: maskHas(this.genres, g.bit) ? this.genres - bitAnd(this.genres, g.bit) : maskOr(this.genres, g.bit) })
  }

  query(limit: number = 30, offset: number = 0): TitleQuery {
    return new TitleQuery({
      kind: this.kind, genresAll: this.genres, genresAny: this.kids ? Genre.KIDS.bit : 0,
      // Sport and children's titles only show when asked for, by name or by genre.
      genresNone: this.typed ? 0 : maskOr(Genre.SPORT.bit, Genre.KIDS.bit),
      services: this.services, years: this.years, dutchFirst: this.order === Sort.NEW,
      text: this.typed && !this.named ? Titles.fold(this.text) : null, name: this.glob,
      sort: this.order, limit, offset,
    })
  }
}
