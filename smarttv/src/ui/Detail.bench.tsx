/** Benches of a title's own page, with the demo provider's catalog. */
import { TitleQuery } from '../data/Catalog'
import type { AppContainer } from '../App'
import { useFocusRequester } from '../kit/focus/react'
import type { Benches } from '../workbench'
import { benchNav } from './Browse.bench'
import { DetailScreen } from './Detail'
import { madeUpFilmSeries } from './Home.bench'
import type { Nav } from './Home'

async function first(c: AppContainer, kind: number): Promise<string> {
  const found = await c.catalog.cards(new TitleQuery({ kind, limit: 1 }))
  if (found.length === 0) throw new Error('the catalog has no title of kind ' + kind)
  return found[0].key
}

/** The page as the app shows it, with the requesters the app's page stack gives it. */
function Detail(p: { key_: string; nav: Nav; atEpisode?: boolean }): JSX.Element {
  const focus = useFocusRequester()
  const back = useFocusRequester()
  return <DetailScreen key_={p.key_} nav={p.nav} focus={focus} back={back} atEpisode={p.atEpisode} />
}

export const benches: Benches = {
  /** #bench/detail, #bench/detail?key=…&atEpisode=1 : a film (the first of the catalog by default). */
  detail: async (params, c) => <Detail key_={params.get('key') ?? (await first(c, 0))} nav={benchNav()} atEpisode={params.get('atEpisode') === '1'} />,
  /** #bench/detail-collection : the second film of a made-up film series, with the row of its other parts. */
  'detail-collection': async (_params, c) => <Detail key_={(await madeUpFilmSeries(c, false))[1]} nav={benchNav()} />,
  /** #bench/detail-series : the demo provider's series. */
  'detail-series': async (params, c) => <Detail key_={params.get('key') ?? (await first(c, 1))} nav={benchNav()} atEpisode={params.get('atEpisode') === '1'} />,
}
