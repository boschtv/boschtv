/** data/WatchedSeasons.kt */
import { distinct, sortedBy } from '../kit/collections'
import type { EpisodeEntity } from './db/Entities'
import { ContentIds, type ProgressEntity } from './db/UserDatabase'
import type { Library } from './Library'

/**
 * The seasons of one series to tick off without playing them, or all of it at once. Switched on by mistake, switching it
 * off brings back how it was when this was opened ([before]), half-watched episodes included.
 */
export class WatchedSeasons {
  readonly seasons: readonly number[]

  constructor(
    private readonly library: Pick<Library, 'markWatched' | 'markNotWatched' | 'putBack'>,
    private readonly episodes: readonly EpisodeEntity[],
    private readonly before: readonly ProgressEntity[],
  ) {
    this.seasons = sortedBy(distinct(episodes.map((e) => e.season)), (s) => s)
  }

  /** The episodes of [season]; null: of all seasons. */
  of(season: number | null): readonly EpisodeEntity[] {
    return season === null ? this.episodes : this.episodes.filter((e) => e.season === season)
  }

  /** How many episodes of [season] are seen, by the [rows] there are now. */
  seen(season: number | null, rows: readonly ProgressEntity[] = this.before): number {
    const done = new Set(rows.filter((p) => p.finished).map((p) => p.contentId))
    return this.of(season).filter((e) => done.has(ContentIds.of(e))).length
  }

  async set(season: number | null, on: boolean): Promise<void> {
    const eps = this.of(season)
    const wasOn = this.seen(season) === eps.length
    if (on === wasOn) await this.library.putBack(eps, this.before)
    else if (on) await this.library.markWatched(eps)
    else await this.library.markNotWatched(eps)
  }
}
