/**
 * Posters and ratings for the films on TV, so the Live TV page can show them as the film pages do. Your
 * own library first (then "Watch now" is possible as well), else TMDB by title and year. Kept for as long
 * as the app runs; the guide's own picture stays the wide one. Fight nights (UFC, boxing) are looked up too,
 * by their own rules: see [FightNight] (LiveArt.kt).
 *
 * Differences from Kotlin: `LiveArt.Art` is [FilmArt] and `LiveArt.NONE` is [NO_ART], both written in
 * Trends.ts (which this file imports, so Trends cannot import it back). The six-at-a-time gate is Epg's Semaphore.
 */
import { Titles } from '../core/Text'
import { distinctBy, take } from '../kit/collections'
import { MutableStateFlow } from '../kit/flow'
import { orDefault, orNull } from '../kit/scope'
import type { Catalog } from './Catalog'
import { KIND_MOVIE, type Airing } from './db/Entities'
import { Semaphore } from './Epg'
import { FightNight } from './sport/FightNight'
import { NO_ART, type FilmArt, type Trends } from './Trends'

export class LiveArt {
  static readonly NONE: FilmArt = NO_ART

  private readonly known = new Map<string, FilmArt>()

  /** Goes up when a batch of look-ups found something: the page builds its rows again. */
  readonly version = new MutableStateFlow(0)

  constructor(private readonly catalog: Catalog, private readonly trends: Trends) {}

  /** A fight night with its day: "UFC Fight Night" is another one each week. */
  private keyOf(a: Airing): string {
    return Titles.fold(a.title) + '|' + (FightNight.isOne(a) ? 'd' + Math.floor(a.start / 86_400_000) : a.year ?? '')
  }

  /** What is known for this film now, without asking anyone. */
  of(a: Airing): FilmArt | null {
    const art = this.known.get(this.keyOf(a))
    return art === undefined || art === NO_ART ? null : art
  }

  /** The official picture of a fight night; null for any other programme. */
  fight(a: Airing | null | undefined): string | null {
    return a != null && FightNight.isOne(a) ? this.of(a)?.backdrop ?? null : null
  }

  /** Looks up the films not asked about yet, a few at a time. */
  async fetch(films: readonly Airing[]): Promise<void> {
    const todo = take(distinctBy(films.filter((it) => !this.known.has(this.keyOf(it))), (it) => this.keyOf(it)), 120)
    if (todo.length === 0) return
    const gate = new Semaphore(6)
    const found = await Promise.all(todo.map((a) => gate.withPermit(async () => {
      const art = await this.look(a)
      if (art !== null) this.known.set(this.keyOf(a), art)
      return art
    })))
    if (found.some((it) => it !== null && it !== NO_ART)) this.version.value++
  }

  private async look(a: Airing): Promise<FilmArt | null> {
    if (FightNight.isOne(a)) return orNull(() => this.trends.fightOnTv(a.title, a.start))
    const year = a.year
    const mine = (await orDefault([], () => this.catalog.search(a.title, 8))).find((c) =>
      c.kind === KIND_MOVIE && Titles.sameTitle(a.title, [c.title]) && (year === null || c.year === null || Math.abs(year - c.year) <= 1))
    if (mine !== undefined) return { poster: mine.poster, backdrop: mine.backdrop, rating: mine.rating, plot: mine.plot, libraryKey: mine.key }
    return orNull(() => this.trends.filmOnTv(a.title, a.year))
  }
}
