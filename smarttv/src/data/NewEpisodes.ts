import type { EpisodeEntity } from './db/Entities'
import { groupBy, minOfOrNull } from '../kit/collections'

/**
 * The episodes of a series that are new: added in the last [days] days, and clearly after the series' first
 * episodes. A series the provider put up whole last week is not "new episodes"; a third season added
 * to it last week is.
 */
export function newEpisodes(episodes: readonly EpisodeEntity[], nowSecs: number = Math.floor(Date.now() / 1000), days: number = 14): Set<string> {
  const dated = episodes.filter((it) => it.addedTs > 0)
  if (dated.length === 0) return new Set()
  const first = minOfOrNull(dated, (it) => it.addedTs) as number
  return new Set(dated.filter((it) => nowSecs - it.addedTs < days * 86_400 && it.addedTs - first > 2 * 86_400).map((it) => it.id))
}

/** The season that came in whole among [fresh] (a new season, not a few more episodes of one), or null. */
export function newSeason(episodes: readonly EpisodeEntity[], fresh: ReadonlySet<string>): number | null {
  let best: number | null = null
  groupBy(episodes, (it) => it.season).forEach((eps, season) => {
    if (eps.every((it) => fresh.has(it.id)) && (best === null || season > best)) best = season
  })
  return best
}

/**
 * Series with something new in, as far as their episode lists are known here (a series is looked at when
 * opened, and the ones you watch every hour): for the label on their tile at home.
 */
export const WhatsNew = {
  seasons: new Set<string>() as ReadonlySet<string>,
  episodes: new Set<string>() as ReadonlySet<string>,

  update(byTitle: ReadonlyMap<string, readonly EpisodeEntity[]>): void {
    const s = new Set<string>()
    const e = new Set<string>()
    byTitle.forEach((eps, key) => {
      const fresh = newEpisodes(eps)
      if (fresh.size === 0) return
      if (newSeason(eps, fresh) !== null) s.add(key)
      else e.add(key)
    })
    WhatsNew.seasons = s
    WhatsNew.episodes = e
  },
}
