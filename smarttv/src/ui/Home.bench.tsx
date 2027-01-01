/** Benches of the Home page with real data: #bench/home?kind=1&service=NETFLIX, #bench/home-series, #bench/splash. */
import { useEffect } from 'react'
import { Service } from '../core/Taxonomy'
import type { AppContainer } from '../App'
import { TitleQuery } from '../data/Catalog'
import { SeriesList } from '../data/SeriesList'
import { today, type DatedEpisode } from '../data/EpisodeDates'
import { useFocusRequester } from '../kit/focus/react'
import type { Benches } from '../workbench'
import { FilmSeriesScreen } from './FilmSeries'
import { HomeScreen, Nav, Splash } from './Home'

const say = (what: string) => {
  const el = document.querySelector('[data-bench-log]')
  if (el) el.textContent = what
}

const benchNav = new Nav(
  (k) => say('open ' + k),
  (k) => say('resume ' + k),
  (a) => say('browse ' + a.title),
  (s) => say('service ' + s.name),
  (id) => say('live ' + String(id)),
)

function HomeBench(p: { kind: number | null; service: Service | null }): JSX.Element {
  const focus = useFocusRequester()
  useEffect(() => {
    const t = setTimeout(() => focus.requestFocus(), 100)
    return () => clearTimeout(t)
  }, [focus])
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', background: 'var(--ink-bg)' }}>
      <HomeScreen kind={p.kind} service={p.service} nav={benchNav} focus={focus} />
      <div data-bench-log="" style={{ position: 'absolute', right: 16, bottom: 8, color: '#C4C8E6', font: '20px monospace' }} />
    </div>
  )
}

function FilmSeriesBench(): JSX.Element {
  const focus = useFocusRequester()
  const back = useFocusRequester()
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', background: 'var(--ink-bg)' }}>
      <FilmSeriesScreen id={4242} nav={benchNav} focus={focus} back={back} active />
      <div data-bench-log="" style={{ position: 'absolute', right: 16, bottom: 8, color: '#C4C8E6', font: '20px monospace' }} />
    </div>
  )
}

/**
 * A made-up film series of the demo provider's first four films (none of them is in a series at TMDB), with
 * the first one half watched: what a film series row needs. Stored the way Trends.collection stores TMDB's
 * answer, so the recommender and a film's page find it as they would find a real one.
 */
export async function madeUpFilmSeries(c: AppContainer, watch: boolean = true): Promise<string[]> {
  const films = await c.catalog.cards(new TitleQuery({ kind: 0, limit: 40 }))
  const keys = films.filter((f) => f.key.startsWith('m:t')).slice(0, 4).map((f) => f.key)
  const now = Date.now()
  await c.db.trends().saveCollections(keys.map((k) => ({ titleKey: k, id: 4242, name: 'Open Movie Collection', parts: keys.join(','), at: now })))
  if (watch && keys.length > 0) {
    const t = await c.catalog.title(keys[0])
    if (t) await c.library.saveMovie(t, t.sourceId, t.container, 20 * 60_000, 90 * 60_000)
  }
  return keys
}

export const benches: Benches = {
  /** #bench/home-series: Home with a film series row (made-up data: [madeUpFilmSeries]). */
  'home-series': async (_params, c) => {
    await madeUpFilmSeries(c)
    return <HomeBench kind={null} service={null} />
  },
  /** #bench/film-series?at=2: the page of the made-up film series; the films before place [at] are watched. */
  'film-series': async (params, c) => {
    const keys = await madeUpFilmSeries(c, false)
    await c.db.trends().saveCollections([{ titleKey: SeriesList.KEY + 4242, id: 4242, name: 'Open Movie Collection', parts: keys.join(','), at: Date.now() }])
    for (const key of keys.slice(0, Number(params.get('at') ?? 0))) {
      const t = await c.catalog.title(key)
      if (t) await c.library.saveMovie(t, t.sourceId, t.container, 90 * 60_000, 90 * 60_000)
    }
    return <FilmSeriesBench />
  },
  /** #bench/home-calendar: Home with the row of new episodes (made-up dates; films stand in for series), which ends in the episode calendar. */
  'home-calendar': async (_params, c) => {
    const cards = await c.catalog.cards(new TitleQuery({ kind: 0, limit: 4 }))
    const list = cards.map((series, i): DatedEpisode => ({ series, airs: { season: 2, number: 3, day: today() + i, name: 'Part 3', still: '' }, here: i === 0, seen: false }))
    c.calendar.list = async () => list
    return <HomeBench kind={null} service={null} />
  },
  /** #bench/home?kind=0|1&service=NAME: one home page (all, films 0, series 1; one streaming service). */
  home: (params) => {
    const kind = params.get('kind')
    const name = params.get('service')
    const service = name ? Service.entries.find((s) => s.name === name) ?? null : null
    return <HomeBench kind={kind != null && kind !== '' ? Number(kind) : null} service={service} />
  },
  /** #bench/splash: the logo animation alone. */
  splash: () => (
    <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', background: 'var(--ink-bg)' }}>
      <Splash className="" />
      <style>{'[data-testid="splash"]{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}'}</style>
    </div>
  ),
}
