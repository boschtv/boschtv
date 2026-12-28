/**
 * Episode photos of the provider that turn out not to load: only the tile that draws one finds out. It shows the
 * series' picture at once, and TMDB's photo of the episode as soon as that is found, which is kept in the library.
 * [complete] fills in an episode without a photo (Trends.completeEpisodes); a whole season is one request there,
 * so the tiles of a row are asked for together.
 */
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { delay, orNull } from '../kit/scope'
import { groupBy } from '../kit/collections'
import type { EpisodeEntity } from './db/Entities'

export type Instead = ReadonlyMap<string, string | null>

export class EpisodePhotos {
  private readonly _instead = new MutableStateFlow<Instead>(new Map())
  /** For every link that did not load this session: the photo to show instead, null while (or when) there is none. */
  readonly instead: StateFlow<Instead> = this._instead
  private waiting: EpisodeEntity[] = []
  private busy = false

  constructor(
    private readonly complete: (eps: EpisodeEntity[]) => Promise<EpisodeEntity[]>,
    private readonly store: (eps: EpisodeEntity[]) => Promise<void>,
    private readonly waitMs = 300,
  ) {}

  /** [e]'s photo did not load. */
  missing(e: EpisodeEntity): void {
    if (!e.image || this.instead.value.has(e.image)) return
    this.put([[e.image, null]])
    this.waiting.push(e)
    if (!this.busy) void this.findAll()
  }

  /** [eps] as the provider lists them, without the photos known not to load. */
  without(eps: EpisodeEntity[]): EpisodeEntity[] {
    const gone = this.instead.value
    return gone.size === 0 ? eps : eps.map((e) => (e.image && gone.has(e.image) ? { ...e, image: null } : e))
  }

  private put(pairs: ReadonlyArray<readonly [string, string | null]>): void {
    const next = new Map(this._instead.value)
    pairs.forEach(([url, photo]) => next.set(url, photo))
    this._instead.value = next
  }

  private async findAll(): Promise<void> {
    this.busy = true
    for (;;) {
      await delay(this.waitMs)
      const batch = this.waiting
      this.waiting = []
      if (batch.length === 0) break
      for (const eps of Array.from(groupBy(batch, (e) => e.titleKey).values())) {
        await orNull(async () => {
          const old = new Map(eps.map((e) => [e.id, e.image!] as const))
          const found = (await this.complete(eps.map((e) => ({ ...e, image: null })))).filter((e) => !!e.image)
          if (found.length === 0) return
          this.put(found.map((e) => [old.get(e.id)!, e.image] as const))
          await this.store(found)
        })
      }
    }
    this.busy = false
  }
}

/** The photo to show for [e], given what is known in [instead]; null = none. */
export function photoOf(e: EpisodeEntity, instead: Instead): string | null {
  if (!e.image) return null
  const found = instead.get(e.image)
  return found === undefined ? e.image : found
}
