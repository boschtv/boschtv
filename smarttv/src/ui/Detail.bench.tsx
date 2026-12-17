/** Benches of a title's own page, with the demo provider's catalog. */
import { TitleQuery } from '../data/Catalog'
import type { AppContainer } from '../App'
import type { Benches } from '../workbench'
import { benchNav } from './Browse.bench'
import { DetailScreen } from './Detail'

async function first(c: AppContainer, kind: number): Promise<string> {
  const found = await c.catalog.cards(new TitleQuery({ kind, limit: 1 }))
  if (found.length === 0) throw new Error('the catalog has no title of kind ' + kind)
  return found[0].key
}

export const benches: Benches = {
  /** #bench/detail, #bench/detail?key=…&atEpisode=1 : a film (the first of the catalog by default). */
  detail: async (params, c) => <DetailScreen key_={params.get('key') ?? (await first(c, 0))} nav={benchNav()} atEpisode={params.get('atEpisode') === '1'} />,
  /** #bench/detail-series : the demo provider's series. */
  'detail-series': async (params, c) => <DetailScreen key_={params.get('key') ?? (await first(c, 1))} nav={benchNav()} atEpisode={params.get('atEpisode') === '1'} />,
}
