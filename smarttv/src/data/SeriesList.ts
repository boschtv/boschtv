/** A film series the app knows by itself: TMDB's number, its English name, and its films, oldest first. */
import { isBlank, lines, toLongOrNull } from '../kit/strings'
import { trim } from '../core/Kt'
import { mapNotNull } from '../kit/collections'

export class KnownSeries {
  constructor(readonly id: number, readonly name: string, readonly keys: readonly string[]) {}
}

/**
 * The film series with a tile of their own (assets/filmseries.txt), best known first. Which films belong together
 * has to be known before anything can be asked of TMDB: asking film by film for a whole catalog would take tens of
 * thousands of requests.
 */
export const SeriesList = {
  /** What the key of a film series' tile starts with; a title's starts with its kind. */
  KEY: 'c:',

  /** The film series a tile's key stands for; null for a title. */
  idOf(key: string): number | null {
    return key.startsWith('c:') ? toLongOrNull(key.substring(2)) : null
  },

  parse(text: string): KnownSeries[] {
    return mapNotNull(lines(text).filter((l) => !isBlank(l) && !l.startsWith('#')), (l) => {
      const p = trim(l).split('|')
      if (p.length < 3) return null
      const id = toLongOrNull(p[0])
      return id === null ? null : new KnownSeries(id, p[1], p[2].split(',').map((it) => `m:t${it}`))
    })
  },

  /** Those with at least [min] films in the catalog: [has] says which films it has. */
  inCatalog(all: readonly KnownSeries[], has: { has(key: string): boolean }, min: number = 2): KnownSeries[] {
    return all.filter((s) => s.keys.filter((k) => has.has(k)).length >= min)
  },
}
