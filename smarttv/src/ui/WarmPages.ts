import type { AppContainer } from '../App'
import type { Service } from '../core/Taxonomy'
import { KIND_MOVIE, KIND_SERIES } from '../data/db/Entities'
import { Watching } from '../data/Watching'
import { remoteBusy } from '../kit/keys'
import { Cancelled, type Scope } from '../kit/scope'
import { warmLiveTv, warmSport } from './LiveHome'

/** The name a page's rows are kept under: per subscription, profile, films or series, streaming service. */
export function pageName(c: AppContainer, profile: number | null | undefined, kind: number | null, service: Service | null, kids: boolean): string {
  return 's' + c.subscription + '-p' + profile + '-' + (kind ?? 'all') + '-' + (service?.name ?? 'any') + '-' + (kids ? 'kids' : 'main')
}

/** After the page in front is there: its pictures come first. */
const AFTER_MS = 3_000
const GAP_MS = 500
/** Older than this, a page is made again: what is new or popular has changed. */
const KEEP_MS = 20 * 3600_000

let job: Scope | null = null

/**
 * Makes the pages that were not opened yet ready in the background, once the page in front has its rows: Live TV,
 * Films, Series and every streaming service. Opened for the first time they showed nothing until all their rows
 * were worked out, which takes a TV seconds with a large catalogue. One page at a time, never while something
 * plays, and out of the way as soon as a page in front needs its rows.
 *
 * Differences from Kotlin: a web app has one thread, so between rows it also waits until the remote is left alone.
 */
export const WarmPages = {
  start(c: AppContainer, kids: boolean): void {
    job?.cancel()
    job = c.scope.launch(async (s) => {
      const turn = async (): Promise<void> => {
        await s.delay(GAP_MS)
        while (remoteBusy()) await s.delay(GAP_MS)
        await s.guard(Watching.awaitIdle())
      }
      await s.delay(AFTER_MS)
      const profile = await s.guard(c.profiles.id())
      await turn()
      // Not waited for: it is mostly waiting for the scoreboards.
      void quietly(() => s.guard(warmSport(c))).catch(() => {})
      await quietly(() => s.guard(warmLiveTv(c)))
      const pages: Array<[number | null, Service | null]> = [[KIND_MOVIE, null], [KIND_SERIES, null]]
      for (const service of await s.guard(c.catalog.services())) pages.push([null, service])
      for (const [kind, service] of pages) {
        const name = pageName(c, profile, kind, service, kids)
        if (await s.guard(c.homeCache.kept(name, KEEP_MS))) continue
        await turn()
        await quietly(async () => {
          const rows = await s.guard(c.recommender.home(kind, service?.bit ?? 0, kids, new Date(), turn))
          if (rows.length > 0) await s.guard(c.homeCache.save(name, rows))
        })
      }
    })
  },

  pause(): void {
    job?.cancel()
  },
}

/** One page that cannot be made does not keep the others from being made. */
async function quietly(make: () => Promise<void>): Promise<void> {
  try {
    await make()
  } catch (e) {
    if (e instanceof Cancelled) throw e
  }
}
