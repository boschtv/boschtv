/** Benches of the browse grid and the search page, with the demo provider's catalog. */
import { BrowseArgs, Nav } from './Home'
import { TitleQuery } from '../data/Catalog'
import { useFocusRequester } from '../kit/focus/react'
import type { Benches } from '../workbench'
import { BrowseScreen } from './Browse'
import { SearchScreen } from './Search'

declare global {
  interface Window {
    /** What the screens asked the navigation to do, for the browser test. */
    __nav?: Array<{ name: string; arg: unknown }>
  }
}

/** A navigation that only writes down what it was asked for. */
export function benchNav(): Nav {
  window.__nav = []
  const note = (name: string) => (arg: unknown) => {
    window.__nav!.push({ name, arg })
  }
  return new Nav(
    note('openTitle') as (key: string) => void,
    note('resumeTitle') as (key: string) => void,
    note('openBrowse') as (args: BrowseArgs) => void,
    note('openService') as never,
    note('openLive') as never,
    ((ch: { family: string }, a: { title: string }) => window.__nav!.push({ name: 'openProgramme', arg: [ch.family, a.title] })) as never,
  )
}

function Browse(p: { args: BrowseArgs; fixed?: import('../data/Catalog').Card[] }): JSX.Element {
  const focus = useFocusRequester()
  return <BrowseScreen args={p.args} nav={benchNav()} focus={focus} fixed={p.fixed} />
}

function Search(p: { initial: string | null }): JSX.Element {
  const focus = useFocusRequester()
  return <SearchScreen nav={benchNav()} focus={focus} initial={p.initial} />
}

export const benches: Benches = {
  /** #bench/browse?kind=0: films (kind=1: series), a plain "See all" grid. */
  browse: (params) => {
    const kind = params.get('kind')
    return <Browse args={new BrowseArgs(kind === '1' ? 'Series' : 'Films', new TitleQuery({ kind: kind === null ? 0 : Number(kind) }))} />
  },
  /** #bench/browse-filters: the Genres page, with its filter rail. */
  'browse-filters': () => <Browse args={new BrowseArgs('Genres', new TitleQuery(), true)} />,
  /** #bench/browse-list: a fixed list (My List): the first eight films. */
  'browse-list': async (_params, c) => <Browse args={new BrowseArgs('My List', new TitleQuery())} fixed={(await c.catalog.cards(new TitleQuery({ kind: 0, limit: 8 })))} />,
  /** #bench/search, #bench/search?initial=big */
  search: (params) => <Search initial={params.get('initial')} />,
}
