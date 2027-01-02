/** Benches of the phone's own pages, in the phone's build: #bench/phone-film-series, #bench/phone-calendar, #bench/phone-series. */
import type { AppContainer } from '../App'
import { Service } from '../core/Taxonomy'
import { CALENDAR_ROW, HomeRow, RowStyle } from '../data/Recommender'
import { TitleQuery } from '../data/Catalog'
import { EpisodeEntity } from '../data/db/Entities'
import { today, type DatedEpisode } from '../data/EpisodeDates'
import { SeriesList } from '../data/SeriesList'
import type { Benches } from '../workbench'
import { madeUpFilmSeries } from './Home.bench'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { EventState, Moment, MomentKind, Sport, SportEvent, SportKind, Team } from '../data/sport/Model'
import { BrowseArgs } from './Home'
import { LiveRowData, ShortcutTile, SportsFan } from './LiveHome'
import { AlertPanel } from './AlertPanel'
import { phoneFrame } from './phoneFrame'
import { t } from './Texts'

export const benches: Benches = {
  /** #bench/all-sports: the TV's tile of all sports with three sports, two and one. */
  'all-sports': async () => {
    const { FOOTBALL, DARTS, TENNIS } = SportKind
    return (
      <div style={{ position: 'absolute', left: 96, top: 96, display: 'flex', gap: 32 }}>
        {[[FOOTBALL, DARTS, TENNIS], [DARTS, FOOTBALL], [TENNIS]].map((kinds, i) => (
          <div key={i} style={{ width: 472, height: 266, borderRadius: 28, overflow: 'hidden' }}><SportsFan item={new ShortcutTile(false, false, false, true, false, kinds, kinds.length * 5)} /></div>
        ))}
      </div>
    )
  },
  /** A film series' page: the demo provider's films as a made-up series. */
  'phone-film-series': async (_params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const keys = await madeUpFilmSeries(c, false)
    await c.db.trends().saveCollections([{ titleKey: SeriesList.KEY + 4242, id: 4242, name: 'Open Movie Collection', parts: keys.join(','), at: Date.now() }])
    const { BrowsePage } = await import('../phone/Browse')
    return phoneFrame(c, <BrowsePage args={new BrowseArgs('', new TitleQuery(), null, 4242)} />)
  },
  /** Every streaming service's icon, as the services' row on Home. */
  'phone-services': async (_params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const { HomeRowView } = await import('../phone/Home')
    const rows = [0, 4, 8, 12, 16, 20].map((i) => new HomeRow('services', 'Services', [], RowStyle.SERVICES, Service.entries.slice(i, i + 4)))
    return phoneFrame(c, <div style={{ paddingTop: 60 }}>{rows.map((row, i) => <HomeRowView key={i} row={row} />)}</div>)
  },
  /** The row of new episodes on Home: its header leads to the episode calendar. */
  'phone-calendar-row': async (_params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const { HomeRowView } = await import('../phone/Home')
    const cards = await c.catalog.cards(new TitleQuery({ kind: 1, limit: 3 }))
    return phoneFrame(c, <div style={{ paddingTop: 60 }}><HomeRowView row={new HomeRow(CALENDAR_ROW, t('row_calendar'), cards, RowStyle.WIDE)} /></div>)
  },
  /** The tile of all sports at the end of its row: with three sports, two and one. */
  'phone-all-sports': async (_params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const { LiveRow } = await import('../phone/Live')
    const { FOOTBALL, DARTS, TENNIS } = SportKind
    const rows = [[FOOTBALL, DARTS, TENNIS], [DARTS, FOOTBALL], [TENNIS]].map((kinds) => new LiveRowData('sport', t('live_sport'), [new ShortcutTile(false, false, false, true, false, kinds, kinds.length * 5)]))
    return phoneFrame(c, <div style={{ paddingTop: 60 }}>{rows.map((row, i) => <LiveRow key={i} row={row} favorites={new Set()} repeats={[]} onTap={() => {}} onHold={() => {}} />)}</div>)
  },
  /** A club that is followed on the page of clubs, and a button that opens the alerts of a match. */
  'phone-alerts': async (_params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const { ClubsPage } = await import('../phone/Clubs')
    if (!c.follows.mine.value.some((it) => it.key === 'FOOTBALL:9002')) await c.follows.toggle('FOOTBALL:9002', 'FC Den Bosch', null)
    const open = () => void AlertPanel.start(c, { key: 'a:bench|1', until: Date.now() + 7_200_000, event: null, name: 'Ajax - PSV · Ziggo Sport · 21:00', kind: SportKind.FOOTBALL })
    return phoneFrame(c, <><button style={{ position: 'absolute', top: 8, right: 8, zIndex: 50 }} onClick={open}>Alerts of a match</button><ClubsPage /></>)
  },
  /** An alert as it comes in while browsing: ?of=goal (or start, end, race, reminder). The page under it: what is on and what came in. */
  'phone-banner': async (params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const { AlertBanner } = await import('../phone/AlertBanner')
    const { NotificationsPage } = await import('../phone/Notifications')
    const { SharedFlow } = await import('../kit/flow')
    const now = Date.now()
    const ch = (await c.live.snapshot()).all[0]!
    const team = (id: string, name: string, color: string, score: number) => new Team(id, name, name, name.slice(0, 3).toUpperCase(), [], 'https://a.espncdn.com/i/teamlogos/soccer/500/' + id + '.png', score, color)
    const moment = new Moment(MomentKind.GOAL, "52'", 'Guus Til', true, now)
    const e = new SportEvent('banner', Sport.SOCCER, 'ned.1', 'Eredivisie', now - 70 * 60_000, now + 40 * 60_000, EventState.LIVE, "52'", team('148', 'PSV', 'e2001a', 2), team('139', 'Ajax', '8a1f2b', 1), null, null, [moment])
    const { Change } = MatchAlerts
    const of = params.get('of')
    const alert = new MatchAlerts.Alert(e, of === 'start' ? Change.KickOff : of === 'end' ? Change.FullTime : new Change.Scored(moment), ch, true)
    const alerts = new SharedFlow<MatchAlerts.Alert>()
    const fake = Object.create(c) as AppContainer
    Object.defineProperty(fake, 'alerts', { value: Object.create(c.alerts, { alerts: { value: alerts } }) })
    await c.notices.clear()
    c.notices.add('⚽ Goal PSV · 52\' Guus Til', 'PSV 2 – 1 Ajax · ' + ch.name, ch.family, e.id, MatchAlerts.momentKey(moment))
    c.notices.add('Kick-off · PSV - Ajax', 'Eredivisie', ch.family)
    if (!c.alerts.on.value.has('a:bench|9')) await c.alerts.toggle('a:bench|9', now + 7_200_000, null, 'Feyenoord - FC Twente · Ziggo Sport · 21:00')
    setTimeout(() => void alerts.emit(alert), 600)
    return phoneFrame(fake, <><NotificationsPage /><AlertBanner /></>)
  },
  /** What holding a title opens, with its picture and colour. */
  'phone-title-menu': async (_params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const { TitleMenu } = await import('../phone/TitleMenu')
    const { titleMenu } = await import('../phone/heldTitle')
    const [card] = await c.catalog.cards(new TitleQuery({ kind: 1, limit: 1 }))
    titleMenu.open(card!, 'continue')
    return phoneFrame(c, <TitleMenu />)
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
  /** A series' page with twelve made-up seasons of six episodes, watched up to ?season=9&number=3 (none: 0). */
  'phone-series': async (params, c) => {
    if (__PLATFORM__ !== 'phone') return null
    const [card] = await c.catalog.cards(new TitleQuery({ kind: 1, limit: 1 }))
    const dao = c.db.catalog()
    const list = Array.from({ length: 72 }, (_, i) => {
      const [season, number] = [1 + Math.floor(i / 6), 1 + (i % 6)]
      return EpisodeEntity({ id: `bench${i}`, titleKey: card.key, season, number, name: 'Part ' + number, container: 'mp4', durationSecs: 1800, image: null, plot: null })
    })
    await dao.deleteEpisodes(card.key)
    await dao.insertEpisodes(list)
    await dao.touchDetail(card.key, Date.now())
    const [season, number] = [Number(params.get('season') ?? 0), Number(params.get('number') ?? 0)]
    for (const e of list) if (e.season < season || (e.season === season && e.number <= number)) await c.library.markWatched(e)
    const { DetailPage } = await import('../phone/Detail')
    return phoneFrame(c, <DetailPage titleKey={card.key} />)
  },
}
