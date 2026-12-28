/** Benches of the phone's own pages, in the phone's build: #bench/phone-film-series, #bench/phone-calendar. */
import type { AppContainer } from '../App'
import { Service } from '../core/Taxonomy'
import { HomeRow, RowStyle } from '../data/Recommender'
import { TitleQuery } from '../data/Catalog'
import { today, type DatedEpisode } from '../data/EpisodeDates'
import { SeriesList } from '../data/SeriesList'
import type { Benches } from '../workbench'
import { madeUpFilmSeries } from './Home.bench'
import { BrowseArgs } from './Home'
import { phoneFrame } from './phoneFrame'

export const benches: Benches = {
  /** A film series' page: the demo provider's films as a made-up series. */
  'phone-film-series': async (_params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const keys = await madeUpFilmSeries(c, false)
    await c.db.trends().saveCollections([{ titleKey: SeriesList.KEY + 4242, id: 4242, name: 'Open Movie Collection', parts: keys.join(','), at: Date.now() }])
    const { BrowsePage } = await import('../phone/Browse')
    return phoneFrame(c, <BrowsePage args={new BrowseArgs('', new TitleQuery(), false, null, 4242)} />)
  },
  /** Every streaming service's icon, as the services' row on Home. */
  'phone-services': async (_params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const { HomeRowView } = await import('../phone/Home')
    const rows = [0, 4, 8, 12, 16, 20].map((i) => new HomeRow('services', 'Services', [], RowStyle.SERVICES, Service.entries.slice(i, i + 4)))
    return phoneFrame(c, <div style={{ paddingTop: 60 }}>{rows.map((row, i) => <HomeRowView key={i} row={row} />)}</div>)
  },
  /** The episode calendar with made-up dates: some days back, today and to come. */
  'phone-calendar': async (_params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const cards = await c.catalog.cards(new TitleQuery({ kind: 1, limit: 3 }))
    const list = [-5, -3, -1, 0, 1, 4, 9].flatMap((ahead, i): DatedEpisode[] =>
      cards.slice(0, 1 + (i % 2)).map((series) => ({ series, airs: { season: 2, number: i + 1, day: today() + ahead, name: 'Part ' + (i + 1), still: '' }, here: ahead <= 0, seen: ahead < -2 })))
    const fake = Object.create(c) as AppContainer
    Object.defineProperty(fake, 'calendar', { value: { list: async () => list } })
    const { CalendarPage } = await import('../phone/EpisodeCalendar')
    return phoneFrame(fake, <CalendarPage />)
  },
}
