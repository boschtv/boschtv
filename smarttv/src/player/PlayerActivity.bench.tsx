/**
 * The film and series player with the demo provider (tools/demo-provider), opened the way the app opens it:
 * `Playback.title(key, …)` over the bench's own empty screen.
 *
 *   #bench/vod                       Sintel from where it was left (another film: ?name=Tears, or ?key=…)
 *   #bench/vod?restart=1             from the start
 *   #bench/vod?versions=1            the film with a second version (see below)
 *   #bench/vod-series                the demo series' first episode (&episode=2 for another)
 *   #bench/vod-series?skips=1        the same with stand-in skip times: an intro from 0:05 to 0:40, credits at 1:20
 *
 * The demo provider has one file per film, so `versions=1` gives this bench's container a second version of
 * the film (Tears of Steel's file, labelled "4K") for the version choice in the panel. `skips=1` answers the skip
 * time lookup with fixed times, as the episodes of the demo series are in no skip time database. Both only
 * change what this bench's container answers; the player itself is the app's.
 */
import type { AppContainer } from '../App'
import { TitleQuery, Version } from '../data/Catalog'
import { Segments } from '../data/SkipTimes'
import type { TitleEntity } from '../data/db/Entities'
import type { Benches } from '../workbench'
import { Playback } from './Playback'

async function find(c: AppContainer, kind: number, name: string | null): Promise<{ key: string; title: string }> {
  const all = await c.catalog.cards(new TitleQuery({ kind, limit: 200 }))
  const hit = name === null ? all[0] : all.find((it) => it.title.toLowerCase().indexOf(name.toLowerCase()) >= 0)
  if (!hit) throw new Error('the demo catalog has no ' + (name ?? 'title of kind ' + kind))
  return hit
}

/** After the workbench has put its own (empty) activity down, or the player would lie under it. */
function later(fn: () => void): null {
  setTimeout(fn, 0)
  return null
}

export const benches: Benches = {
  vod: async (params, c) => {
    const key = params.get('key') ?? (await find(c, 0, params.get('name') ?? 'Sintel')).key
    if (params.get('versions') === '1') {
      const other = await find(c, 0, 'Tears of Steel')
      const otherTitle = await c.catalog.title(other.key)
      const allVersions = c.catalog.allVersions.bind(c.catalog)
      c.catalog.allVersions = (t: TitleEntity) =>
        t.key === key && otherTitle !== null ? [new Version(t.sourceId, t.container, ''), new Version(otherTitle.sourceId, otherTitle.container, '4K')] : allVersions(t)
    }
    return later(() => Playback.title(key, null, null, null, params.get('restart') === '1'))
  },
  'vod-series': async (params, c) => {
    const key = params.get('key') ?? (await find(c, 1, null)).key
    if (params.get('skips') === '1') c.skips.forEpisode = async () => new Segments({ first: 5_000, last: 40_000 }, null, 80_000)
    await c.catalog.detail(key, 0)
    const episodes = await c.catalog.episodes(key)
    const n = Number(params.get('episode') ?? 1)
    const ep = episodes[n - 1] ?? null
    return later(() => Playback.title(key, ep?.id ?? null, null, null, params.get('restart') === '1'))
  },
}
