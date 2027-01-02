/** A film series the app knows by itself: TMDB's number, its English name, and its films, oldest first. */
import { isBlank, lines, toLongOrNull } from '../kit/strings'
import { trim } from '../core/Kt'
import { distinct, mapNotNull, sortedByDescending } from '../kit/collections'
import { ContentIds, type ProgressEntity } from './db/UserDatabase'

export class KnownSeries {
  constructor(readonly id: number, readonly name: string, readonly keys: readonly string[]) {}
}

/** A film series in the row of all of them: how well it suits you, whether you are [busy] with it or saw it whole, and when each of its films came in (seconds). */
export interface SeriesPlace {
  id: number
  liked: number
  busy: boolean
  seen: boolean
  added: readonly number[]
}

/** How long a film series with a new film stands at the front, and how many of them at most. */
const FRESH_S = 21 * 86_400
const FRESH = 3
/** The best ones, which change places every day, and by how many: about a screen full. */
const BEST = 20
const TURN = 7

/** Whether the provider got a film in [s] lately. One whose films all came in lately says nothing: a whole catalog is sometimes put in anew. */
const isFresh = (s: SeriesPlace, now: number) => s.added.some((it) => it > now - FRESH_S) && s.added.some((it) => it >= 1 && it <= now - FRESH_S)

/** What TMDB puts behind the name of every film series; the page of one says it already. */
const SUFFIX = /[\s:–-]+(collection|collectie|filmreihe|colección|saga|koleksiyonu|\[seri\])$/i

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

  /**
   * TMDB's film series [id] with [keys] as the app shows it: with the films of our own list, which has together what
   * TMDB splits in two ("The Hunger Games" and "The Hunger Games Prequel"). Gives the number of the whole and its
   * films, oldest first; films only TMDB knows came out since, and go last.
   */
  whole(all: readonly KnownSeries[], id: number, keys: readonly string[]): [number, string[]] {
    const ours = all.find((s) => s.id === id) ?? all.find((s) => keys.some((k) => s.keys.indexOf(k) >= 0))
    return ours === undefined ? [id, keys.slice()] : [ours.id, distinct([...ours.keys, ...keys])]
  },

  /** TMDB's name of a film series without "Collection" behind it, in every language of the app. */
  shortName(name: string): string {
    return name.replace(SUFFIX, '') || name
  },

  /**
   * The order of the row with all film series on [day]: those you are in the middle of, those with a new film,
   * then the best by taste, which move on a screen full every day, the others, and last those you saw whole.
   */
  order(all: readonly SeriesPlace[], day: number, now: number): number[] {
    const by = sortedByDescending(all, (it) => it.liked)
    const open = by.filter((it) => !it.seen)
    const others = open.filter((it) => !it.busy)
    const fresh = sortedByDescending(others.filter((it) => isFresh(it, now)), (it) => Math.max(...it.added)).slice(0, FRESH)
    const rest = others.filter((it) => fresh.indexOf(it) < 0)
    const best = rest.slice(0, BEST)
    const turn = best.length === 0 ? 0 : (day * TURN) % best.length
    return [...open.filter((it) => it.busy), ...fresh, ...best.slice(turn), ...best.slice(0, turn), ...rest.slice(BEST), ...by.filter((it) => it.seen)].map((it) => it.id)
  },

  /**
   * The film of a series you are at, as its place in [keys]: the one being watched, else the first not seen yet,
   * else (all seen) the first again. [progress] is what the profile has of these films.
   */
  at(keys: readonly string[], progress: readonly ProgressEntity[]): number {
    const of = new Map(progress.map((it) => [it.contentId, it]))
    const mine = keys.map((k) => of.get(ContentIds.movie(k)))
    const half = mine.findIndex((it) => it !== undefined && !it.finished && it.positionMs > 0)
    return half >= 0 ? half : Math.max(mine.findIndex((it) => it?.finished !== true), 0)
  },
}
