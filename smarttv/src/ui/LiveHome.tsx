/**
 * ui/LiveHome.kt: the Live TV page. Like Home: the channel playing (or the picture of the programme the
 * remote is on) in the big picture at the top, rows of channels, programmes and matches below; the menu
 * on a held OK, the choice of channels for a match, and the programme page over it.
 */
import { createContext, memo, Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AppContainer } from '../App'
import { WaitingRows } from './components/WaitingRows'
import { WarmPages } from './WarmPages'
import { ChannelReach } from '../core/ChannelReach'
import { GuideGenre } from '../core/GuideGenre'
import { maskOr } from '../core/Kt'
import type { Airing, ProgrammeEntity } from '../data/db/Entities'
import { COUNTRY, Category, FIRST_COUNTRY, type LiveChannel, type Snapshot } from '../data/LiveChannels'
import { on } from '../data/LiveLibrary'
import type { LiveSavedEntity, ReminderEntity } from '../data/db/LiveUser'
import { EventChannels } from '../data/sport/EventChannels'
import { FightNight } from '../data/sport/FightNight'
import { LiveSport } from '../data/sport/LiveSport'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { MatchFinder } from '../data/sport/MatchFinder'
import { Follows, type Follow } from '../data/sport/Follows'
import { RaceBoard } from '../data/sport/RaceBoard'
import { Scores } from '../data/sport/Scores'
import { SportTile } from '../data/sport/SportTile'
import { Stage } from '../data/sport/Tournament'
import { EventState, Sport, SportKind, type Goal, type SportEvent, type Team } from '../data/sport/Model'
import type { FilmArt } from '../data/Trends'
import { afterStep } from '../kit/afterStep'
import { Crossfade } from '../kit/anim'
import { useLifecycle, useLifecycleEventEffect } from '../kit/activity'
import { compareBy, distinctBy, firstOrNull, groupBy, mapNotNull, sortedBy, sortedWith, take, thenBy, thenByDescending } from '../kit/collections'
import { MutableStateFlow } from '../kit/flow'
import { TimeSlicer } from '../kit/scope'
import { useBackHandler } from '../kit/focus/back'
import { Cancel, FocusRequester, type FocusProps } from '../kit/focus/engine'
import { FocusGroup, focusRestorerAroundList, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useFlowAfterStep, useLatest, useLaunched, useProduce, useScope } from '../kit/hooks'
import { Cancelled, orNull, reportError } from '../kit/scope'
import { EmojiText } from '../kit/Emoji'
import { Image } from '../kit/Image'
import { Lines } from '../kit/Lines'
import { ARROW_KEYS, digitOf, Key, type KeyEvent } from '../kit/keys'
import { LazyColumn, LazyRow } from '../kit/lazy/LazyList'
import { px } from '../kit/stage'
import { substringAfter } from '../kit/strings'
import { LOCALES } from '../core/LocaleData'
import { LiveBadge, LiveRed, Tag } from '../player/LiveActivity'
import { Playback } from '../player/Playback'
import { VideoSurface } from '../player/engine/VideoSurface'
import { dayTime, hm } from '../player/TimelineClock'
import {
  CALM_TILE,
  CALM_TILE_HI,
  ChoiceRow,
  CORNER,
  EDGE,
  FAN,
  Fan,
  MetaLine,
  pictureFades,
  POSTER_H,
  POSTER_W,
  rememberAheadListState,
  ROW_PAD_BOTTOM,
  ROW_PAD_TOP,
  ROW_TITLE_H,
  Tile,
  TileEdge,
  useContainer,
  WIDE_H,
  WIDE_W,
  WithPivot,
} from './Components'
import { nextLine, useFinished } from './Finished'
import { GuideImage, GuideImages } from './GuideImage'
import { TileProgress, Warm } from './components/Cards'
import { LiveSearchPanel } from './LiveSearch'
import { ClubsHeader, startOrScore } from './AlertCard'
import { ClubsPanel, nameOf, SPORTS } from './ClubsPanel'
import { AfterLine, LogoPicture, PanelButtons, PictureHeader, SportPicture, type PanelButton } from './Popup'
import popup from './Popup.module.css'
import { goalText, MatchPanel } from './MatchStats'
import { AlertPanel } from './AlertPanel'
import { panelHeading, PanelOver, panelNote, SidePanel } from './Notifications'
import { ProgrammePage } from './ProgrammePage'
import { SportStatsPage } from './SportStatsPage'
import { SymIcon, type Sym } from './Sym'
import { format, t, Texts } from './Texts'
import { Ink, alpha } from './Theme'
import { DriverPhoto } from './Cameras'
import { KindArt, SportArt, SportCard, sportsLook, sportLabel, SportScore, sportOf, SportWide } from './SportArt'
import { stageName, TournamentPanel } from './TournamentPanel'
import { WeekendPanel } from './WeekendPanel'
import css from './LiveHome.module.css'

/** One tile on the Live TV page: a channel, a programme, or a match with the channels that show it. */
export type LiveItem = ChannelTile | ProgrammeTile | MatchTile | ShortcutTile

export class ChannelTile {
  constructor(readonly ch: LiveChannel, readonly now: Airing | null) {}
  get key(): string {
    return 'c/' + this.ch.family
  }
}

export class ProgrammeTile {
  constructor(readonly a: Airing, readonly ch: LiveChannel | null, readonly missed: boolean = false, readonly art: FilmArt | null = null) {}
  get key(): string {
    return 'p/' + this.a.family + '/' + this.a.start + '/' + this.a.title
  }
}

export class MatchTile {
  constructor(readonly m: LiveSport.Match) {}
  get key(): string {
    return 'm/' + this.m.event.id
  }
}

/** The way into the TV guide ([guide]), all channels, ([search]) a search of live TV, or ([sports]) every sport there is. */
export class ShortcutTile {
  constructor(readonly guide: boolean, readonly search: boolean = false, readonly clubs: boolean = false, readonly sports: boolean = false, readonly stats: boolean = false,
    /** On the tile of all sports: the first few sports of today, and how many matches there are. */
    readonly kinds: readonly SportKind[] = [], readonly count: number = 0) {}
  get key(): string {
    return this.sports ? 's/sports' : this.stats ? 's/stats' : this.clubs ? 's/clubs' : this.search ? 's/search' : this.guide ? 's/guide' : 's/channels'
  }
}

/** [posters]: a row of films, shown as posters as on the film pages. */
export class LiveRowData {
  constructor(readonly id: string, readonly title: string, readonly items: LiveItem[], readonly posters: boolean = false) {}

  /** Every tile once: a guide can have the same programme twice, and two tiles with one key confuse the row. */
  once(): LiveRowData {
    const items = distinctBy(this.items, (it) => it.key)
    return items.length === this.items.length ? this : new LiveRowData(this.id, this.title, items, this.posters)
  }
}

export function programme(a: Airing): ProgrammeEntity {
  return {
    channelId: a.channelId, start: a.start, stop: a.stop, title: a.title, description: a.description, subtitle: a.subtitle,
    categories: a.categories, genres: a.genres, episode: a.episode, image: a.image, year: a.year, source: 0,
  }
}

const DAY = 86_400_000

/** `day.atTime(h, m)` in the TV's own time zone, [plusDays] after today. */
function at(plusDays: number, h: number, m: number = 0): number {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, h, m).getTime()
}

const lower = (s: string) => s.toLowerCase()

/**
 * The channels of "Continue watching": only the history, the channel watched last first. The channel the big
 * picture plays is not in it (a preview does not count as watching): on a fresh profile there is no row at all.
 */
export function continueWatching(snap: Snapshot, history: ReadonlyArray<{ family: string }>): LiveChannel[] {
  return distinctBy(mapNotNull(history, (it) => snap.byFamily.get(it.family)), (it) => it.family)
}

/**
 * The rows of the Live TV page, made fresh from the guide, what this profile watched and saved, and the sport.
 * [first] gets the rows of channels as soon as they are there: they only need to know what is on now, while the
 * films and the evening are read from the whole guide, which takes a TV a few seconds with a large one.
 */
export async function buildRows(c: AppContainer, favorites: ReadonlySet<string>, first: ((rows: LiveRowData[]) => Promise<void>) | null = null): Promise<LiveRowData[]> {
  const snap = await c.live.snapshot()
  if (snap.all.length === 0) return []
  const now = Date.now()
  const dao = c.db.channels()
  const chOf = (a: Airing): LiveChannel | null => snap.byFamily.get(a.family) ?? snap.of(a.channelId)
  const onNow = new Map<string, Airing>()
  for (const a of await dao.onNow(now)) {
    const ch = chOf(a)
    if (ch) onNow.set(ch.family, a)
  }
  const tile = (ch: LiveChannel) => new ChannelTile(ch, onNow.get(ch.family) ?? null)
  const prog = (a: Airing, missed: boolean = false) => new ProgrammeTile(a, chOf(a), missed)
  const clean = GuideGenre.ADULT
  const rows: LiveRowData[] = []

  // The channels watched in full screen, the last one first: in the history after a minute (see LiveSession.remember).
  // Not the channel the big picture plays: that is a preview, and on the first visit just the first channel.
  const recent = continueWatching(snap, await c.liveLibrary.recentChannels(15))
  if (recent.length > 0) rows.push(new LiveRowData('continue', t('continue_watching'), recent.map(tile)))

  // What is on now on the ordinary channels, as programmes (not channels), in channel order.
  const mainChannels = snap.main
  const onTv = mapNotNull(mainChannels, (ch) => {
    const a = onNow.get(ch.family)
    return a && !GuideGenre.any(a.genres, clean) ? new ProgrammeTile(a, ch) : null
  })
  if (onTv.length >= 3) rows.push(new LiveRowData('now/tv', t('now_on_tv'), take(onTv, 40)))

  // Sport on now (the matches are in their own row above), and what else is on, by kind, in channel order.
  const nowList = sortedBy(Array.from(onNow.values()).filter((it) => !GuideGenre.any(it.genres, clean)), (it) => chOf(it)?.number ?? 9999)
  const nowRow = (id: string, title: Parameters<typeof t>[0], mask: number) => {
    const list = take(nowList.filter((it) => GuideGenre.any(it.genres, mask) && !GuideGenre.any(it.genres, GuideGenre.FILM)), id === 'now/sport' ? 90 : 30)
    if (list.length >= 3) rows.push(new LiveRowData(id, t(title), list.map((it) => prog(it))))
  }
  const sportMask = maskOr(maskOr(GuideGenre.SPORT, GuideGenre.FOOTBALL), GuideGenre.MOTORSPORT)
  nowRow('now/sport', 'now_sport', sportMask)

  const favs = snap.all.filter((it) => favorites.has(it.family))
  if (favs.length > 0) rows.push(new LiveRowData('favorites', t('favorites'), favs.map(tile)))
  // Popular: what many people watch now. No service tells an app what is watched this minute, so: the
  // channels showing today's biggest matches while they are on, then the country's most watched channels
  // (yearly viewing shares) that have something on; for a country not on that list, its first channels.
  const content = await c.prefs.contentNow()
  const country = content.country
  const home = content.prefix(country) + '/'
  const events = mapNotNull(take(mySport(LiveRowsCache.sport, c.follows.mine.value).filter((it) => it.onAir(now) && !it.unsure), 3), (m) => firstOrNull(m.versions, (it) => it.start <= now && it.until > now)?.channel)
  const reach = sortedBy(
    mapNotNull(
      snap.listed.filter((it) => it.family.startsWith(home) && onNow.has(it.family)),
      (ch) => {
        const r = ChannelReach.rank(country, substringAfter(ch.family, '/'))
        return r != null ? ([ch, r] as [LiveChannel, number]) : null
      },
    ),
    (it) => it[1],
  ).map((it) => it[0])
  const fill = reach.length >= 8 ? [] : take(snap.listed.filter((it) => it.family.startsWith(home) && onNow.has(it.family)), 12)
  const popular = take(distinctBy(events.concat(reach, fill), (it) => it.family), 16)
  if (popular.length > 0) rows.push(new LiveRowData('popular', t('live_popular'), popular.map(tile)))

  // Then the viewer's countries and the topics, as in the channel list. Event channels only while an
  // event is on: the rest of the time they are empty placeholders.
  for (const g of snap.groups) {
    let tiles = g.channels.map(tile)
    if (g.id === Category.EVENTS.id) tiles = tiles.filter((it) => it.now != null)
    if (tiles.length > 0) rows.push(new LiveRowData('g/' + g.id, g.name, take(tiles, 60)))
  }
  if (first) await first(sortedBy(rows, (it) => rowRank(it.id)).map((it) => it.once()))
  // The guide is read in this same thread: the picture and the remote get their turn in between.
  const slice = new TimeSlicer()
  const breath = async () => {
    if (slice.due()) await slice.rest()
  }

  const saved = await c.liveLibrary.savedNow()
  const later = mapNotNull(
    sortedBy(saved.filter((it) => it.start > 0), (it) => it.start),
    (s) => {
      const ch = snap.byFamily.get(s.family)
      if (!ch) return null
      const a: Airing = {
        channelId: ch.main.id, channelName: s.channelName ?? ch.name, logo: ch.logo, family: s.family, start: s.start, stop: s.stop, title: s.title,
        description: s.description, subtitle: s.subtitle, categories: null, genres: 0, episode: null, image: s.image, year: null,
      }
      return new ProgrammeTile(a, ch, s.stop <= now)
    },
  )
  if (later.length > 0) rows.push(new LiveRowData('later', t('later_add'), later))

  // Shows followed, and shows watched for a while lately: the next time they are on, and what was missed.
  const followed = saved.filter((it) => it.start === 0).map((it) => it.title)
  const titles = take(distinctBy(followed.concat(await c.liveLibrary.watchedTitles()), lower), 60)
  if (titles.length > 0) {
    const daily = maskOr(GuideGenre.NEWS, GuideGenre.TALK)
    const wanted = (a: Airing) => followed.indexOf(a.title) >= 0 || !GuideGenre.any(a.genres, daily)
    const next = distinctBy((await dao.airingsOfAll(titles, now, now + 4 * DAY, 300)).filter(wanted), (it) => lower(it.title))
    if (next.length > 0) rows.push(new LiveRowData('shows', t('live_your_shows'), next.map((it) => prog(it))))
    const missed = distinctBy((await dao.missed(titles, now, 60)).filter(wanted), (it) => lower(it.title) + it.start)
    if (missed.length > 0) rows.push(new LiveRowData('missed', t('live_missed'), take(missed, 30).map((it) => prog(it, true))))
  }

  const nightOver = at(1, 3)
  const tomorrowOver = at(2, 0)
  const soon = now - 10 * 60_000

  await breath()
  // Films from now to the end of tomorrow, with posters and ratings from your library or TMDB.
  // Only on channels you have (the guide also holds every other country's), each airing once.
  const films = distinctBy(
    (await dao.airings(soon, tomorrowOver, GuideGenre.FILM, maskOr(clean, GuideGenre.NEWS), 5000)).filter(
      (it) => chOf(it) != null && (it.start >= soon || it.stop > now + 30 * 60_000),
    ),
    (it) => lower(it.title) + it.start,
  )
  const film = (a: Airing) => new ProgrammeTile(a, chOf(a), false, c.liveArt.of(a))
  // A film on SBS9 or RTL 7 is an event; the film channels show one after another all day. Those come after.
  const filmChannels = new Set((firstOrNull(snap.groups, (it) => it.id === Category.FILMS.id)?.channels ?? []).map((it) => it.family))
  const onFilmChannel = (a: Airing) => filmChannels.has(chOf(a)?.family ?? '\u0000')
  const grown = films.filter((it) => !GuideGenre.any(it.genres, GuideGenre.KIDS))
  // Playing now: from the start of the night's films on the ordinary channels, best rated first.
  const filmsNow = sortedWith(
    distinctBy(grown.filter((it) => it.start <= now && it.stop > now), (it) => lower(it.title)),
    thenByDescending(compareBy<Airing>(onFilmChannel), (it) => c.liveArt.of(it)?.rating ?? 0),
  )
  if (filmsNow.length > 0) rows.push(new LiveRowData('films/now', t('films_now'), take(filmsNow, 30).map(film), true))
  // Still to start tonight, in time order, the ordinary channels first.
  const tonight = sortedWith(
    distinctBy(grown.filter((it) => it.start > now && it.start < nightOver), (it) => lower(it.title)),
    thenBy(compareBy<Airing>(onFilmChannel), (it) => it.start),
  )
  if (tonight.length >= 2) rows.push(new LiveRowData('films/tonight', t('tonight_films'), take(tonight, 30).map(film), true))
  // By genre, in time order: now, tonight, tomorrow.
  const genres: Array<[number, Parameters<typeof t>[0]]> = [
    [GuideGenre.COMEDY, 'films_comedy'], [GuideGenre.ACTION, 'films_action'], [GuideGenre.DRAMA, 'films_drama'],
    [GuideGenre.CRIME, 'films_thriller'], [GuideGenre.ROMANCE, 'films_romance'], [GuideGenre.HORROR, 'films_horror'],
    [GuideGenre.FANTASY, 'films_fantasy'], [maskOr(GuideGenre.KIDS, GuideGenre.ANIMATION), 'films_family'],
  ]
  for (const [mask, title] of genres) {
    const list = sortedWith(
      distinctBy(films.filter((it) => GuideGenre.any(it.genres, mask)), (it) => lower(it.title)),
      compareBy<Airing>((it) => it.stop <= now || it.start > nightOver, onFilmChannel, (it) => it.start),
    )
    if (list.length >= 3) rows.push(new LiveRowData('films/' + mask, t(title), take(list, 30).map(film), true))
  }

  await breath()
  // Tonight at half past eight on the ordinary channels: what the evening brings.
  const mainFamilies = new Set(mainChannels.map((it) => it.family))
  const zone8 = at(0, 20, 30)
  if (now < zone8 + 30 * 60_000) {
    const evening = distinctBy(
      sortedBy(
        (await dao.airings(zone8, zone8 + 60_000, 0, clean, 3000)).filter((it) => mainFamilies.has(chOf(it)?.family ?? '\u0000') && it.start > now),
        (it) => chOf(it)?.number ?? 9999,
      ),
      (it) => chOf(it)?.family,
    )
    if (evening.length >= 3) rows.push(new LiveRowData('tonight/tv', t('tonight_on_tv'), take(evening, 40).map((it) => prog(it))))
  }
  await breath()
  // The evening's programmes on the ordinary channels (not films, news or children's), in time order, each once.
  {
    const without = [GuideGenre.FILM, GuideGenre.NEWS, GuideGenre.KIDS, GuideGenre.SPORT, GuideGenre.FOOTBALL, GuideGenre.MOTORSPORT].reduce(maskOr, clean)
    const shows = distinctBy(
      sortedWith(
        (await dao.airings(now, nightOver, 0, without, 3000)).filter((it) => it.start > now && mainFamilies.has(chOf(it)?.family ?? '\u0000')),
        compareBy<Airing>((it) => it.start, (it) => chOf(it)?.number ?? 9999),
      ),
      (it) => lower(it.title),
    )
    if (shows.length >= 3) rows.push(new LiveRowData('tonight/shows', t('shows_tonight'), take(shows, 40).map((it) => prog(it))))
  }

  nowRow('now/news', 'now_news', GuideGenre.NEWS)
  // From now to the end of tomorrow, in time order, each title once.
  const ahead = async (id: string, title: Parameters<typeof t>[0], mask: number, without: number, to: number = tomorrowOver) => {
    await breath()
    const list = take(distinctBy((await dao.airings(soon, to, mask, maskOr(clean, without), 300)).filter((it) => it.stop > now && chOf(it) != null), (it) => lower(it.title)), 30)
    if (list.length >= 3) rows.push(new LiveRowData(id, t(title), list.map((it) => prog(it))))
  }
  const or = (...bits: number[]) => bits.reduce(maskOr, 0)
  await ahead('tv/series', 'series_on_tv', or(GuideGenre.SERIES, GuideGenre.SOAP), or(GuideGenre.FILM, GuideGenre.KIDS, GuideGenre.NEWS))
  await ahead(
    'tv/entertainment', 'entertainment_on_tv', or(GuideGenre.ENTERTAINMENT, GuideGenre.TALK, GuideGenre.LIFESTYLE),
    or(GuideGenre.FILM, GuideGenre.KIDS, GuideGenre.NEWS, GuideGenre.REALITY, GuideGenre.SPORT, GuideGenre.FOOTBALL, GuideGenre.MOTORSPORT),
  )
  await ahead('tv/docs', 'docs_on_tv', or(GuideGenre.DOCUMENTARY, GuideGenre.NATURE, GuideGenre.HISTORY), or(GuideGenre.FILM, GuideGenre.KIDS))
  // Kids' programmes only: Family Guy and The Simpsons are cartoons too.
  await ahead('tv/kids', 'kids_on_tv', GuideGenre.KIDS, GuideGenre.FILM, nightOver)
  await ahead('tv/reality', 'reality_on_tv', GuideGenre.REALITY, or(GuideGenre.FILM, GuideGenre.KIDS))
  await ahead('tv/music', 'music_on_tv', GuideGenre.MUSIC, or(GuideGenre.FILM, GuideGenre.KIDS))
  await breath()
  {
    const from = at(1, 6)
    const list = take(distinctBy((await dao.airings(from, tomorrowOver, sportMask, maskOr(clean, GuideGenre.NEWS), 300)).filter((it) => it.start >= from), (it) => lower(it.title)), 90)
    if (list.length >= 3) rows.push(new LiveRowData('tomorrow/sport', t('tomorrow_sport'), list.map((it) => prog(it))))
  }
  return sortedBy(rows, (it) => rowRank(it.id)).map((it) => it.once())
}

/**
 * The order of the rows: what is on (sport first, right under the matches of today), then the channels themselves (your favourites, your countries'
 * channels), what you follow, the evening's programmes, films in between, then the film genres and
 * the rest. Rows not named here keep their place after these, in the order they were made.
 */
export const ROW_ORDER: readonly string[] = [
  'continue', 'now/sport', 'now/tv', 'favorites', 'g/country', 'later', 'shows', 'missed', 'popular', 'tonight/tv', 'films/now', 'tonight/shows', 'tv/series', 'films/tonight',
  'tv/entertainment', 'tv/reality', 'tv/docs', 'now/news', 'films/genre', 'tv/kids', 'tv/music', 'tomorrow/sport',
]

/**
 * A row of sport programmes without the matches: those have their own tile in Today's sport, once each, with all
 * their channels. With sports chosen only those: the others are under All sports.
 */
export function sportRow(items: readonly LiveItem[], matches: readonly LiveSport.Match[], chosen: Set<SportKind>): LiveItem[] {
  const list = items.filter((it): it is ProgrammeTile => it instanceof ProgrammeTile).filter((it) => matchOn(matches, it.ch?.family, it.a.start, it.a.stop) === null)
  return take(oneStage(list, matches).filter((it) => {
    const kind = sportOf(it.a)
    return chosen.size === 0 || (kind !== null && chosen.has(kind))
  }), 30)
}

/**
 * [items] with every evening of darts once: there is one stage, so the same programme on several channels is the same
 * darts. Gone are the numbered event channels when a match in [matches] is that evening, and of the rest an ordinary
 * channel is kept before one of those. Other sports play several matches at a time under one title: those all stay.
 */
function oneStage(items: readonly ProgrammeTile[], matches: readonly LiveSport.Match[]): ProgrammeTile[] {
  const numbered = (it: ProgrammeTile): boolean => EventChannels.isNumbered(it.ch?.name ?? it.a.channelName ?? '')
  const evenings = matches.map((it) => it.event).filter((it) => SportTile.kindOfEvent(it) === SportKind.DARTS)
  const kept: ProgrammeTile[] = []
  items.forEach((it) => {
    if (sportOf(it.a) !== SportKind.DARTS) {
      kept.push(it)
      return
    }
    if (numbered(it) && evenings.some((e) => e.start < it.a.stop && e.end > it.a.start)) return
    const title = it.a.title.toLowerCase()
    const same = kept.findIndex((k) => k.a.title.toLowerCase() === title && k.a.start < it.a.stop && k.a.stop > it.a.start && sportOf(k.a) === SportKind.DARTS)
    if (same < 0) kept.push(it)
    else if (numbered(kept[same]!) && !numbered(it)) kept[same] = it
  })
  return kept
}

/** The matches for you: with sports chosen only those, and whatever your clubs and drivers play in. The others are under All sports. */
export function mySport(sport: LiveSport.Match[], follows: Follow[]): LiveSport.Match[] {
  const chosen = Follows.sports(follows)
  return chosen.size === 0 ? sport : sport.filter((it) => chosen.has(SportTile.kindOfEvent(it.event)) || Follows.concerns(it.event, follows))
}

/** The rows of sport from the guide. */
const SPORT_ROWS: ReadonlySet<string> = new Set(['now/sport', 'tomorrow/sport'])

/** A match there is still something to watch of: not over, or to be seen again. */
const watchable = (m: LiveSport.Match): boolean => !m.over || m.again != null

/** Today's sport on the page, and at its end the way to all the others: there too when nothing of your own is on. [more]: the guide has sport as well. */
export function todayRow(sport: LiveSport.Match[], follows: Follow[], more: boolean = false, now: number = Date.now()): LiveRowData | null {
  if (!more && !sport.some(watchable)) return null
  const today = sport.filter((it) => it.event.start < nightEnd(now))
  const mine: LiveItem[] = take(mySport(today, follows).filter(watchable), 20).map((m) => new MatchTile(m))
  return new LiveRowData('sport', t('live_sport'), mine.concat(sportsTile(today)))
}

/** When tonight is over: three o'clock in the morning. What starts later is tomorrow's. */
function nightEnd(now: number): number {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 3).getTime()
}

/** [rows] with the matches of tomorrow first in the row of tomorrow's sport, which is made when the guide has none. */
export function withTomorrow(rows: LiveRowData[], sport: LiveSport.Match[], follows: Follow[], now: number = Date.now()): LiveRowData[] {
  const matches: LiveItem[] = take(mySport(sport, follows).filter((it) => it.event.start >= nightEnd(now)), 20).map((m) => new MatchTile(m))
  if (matches.length === 0) return rows
  const at = rows.findIndex((it) => it.id === 'tomorrow/sport')
  if (at >= 0) return rows.map((it, i) => (i === at ? new LiveRowData(it.id, it.title, matches.concat(it.items)) : it))
  const after = rows.findIndex((it) => rowRank(it.id) > rowRank('tomorrow/sport'))
  const out = rows.slice()
  out.splice(after < 0 ? rows.length : after, 0, new LiveRowData('tomorrow/sport', t('tomorrow_sport'), matches))
  return out
}

/** The sports on the tile of all sports while the scores have no match at all. */
const USUAL_SPORTS = [SportKind.FOOTBALL, SportKind.DARTS, SportKind.TENNIS]

function sportsTile(sport: LiveSport.Match[]): ShortcutTile {
  const on = sport.filter(watchable)
  const kinds = distinctBy(on.map((m) => SportTile.kindOfEvent(m.event)), (k) => k.name).slice(0, FAN)
  return new ShortcutTile(false, false, false, true, false, kinds.length > 0 ? kinds : USUAL_SPORTS, on.length)
}

/** Every sport there is, a row for each: its matches, then what else of it is on now and tomorrow. */
export function allSports(rows: readonly LiveRowData[], sport: LiveSport.Match[]): LiveRowData[] {
  const matches = groupBy(sport.filter(watchable), (it) => SportTile.kindOfEvent(it.event))
  const programmes: ProgrammeTile[] = []
  for (const r of rows) {
    if (!SPORT_ROWS.has(r.id)) continue
    for (const it of r.items) if (it instanceof ProgrammeTile && matchOn(sport, it.ch?.family, it.a.start, it.a.stop) === null) programmes.push(it)
  }
  const others = groupBy(oneStage(programmes, sport), (it) => sportOf(it.a) ?? SportKind.OTHER)
  return mapNotNull(SPORTS.concat(SportKind.OTHER), (k) => {
    const items = (matches.get(k) ?? []).map((m): LiveItem => new MatchTile(m)).concat(others.get(k) ?? [])
    return items.length > 0 ? new LiveRowData('all/' + k.name, t(nameOf(k)), items).once() : null
  })
}

export function rowRank(id: string): number {
  const i = ROW_ORDER.indexOf(
    id.startsWith('films/') && id !== 'films/now' && id !== 'films/tonight'
      ? 'films/genre'
      : id === 'g/' + FIRST_COUNTRY || id.startsWith('g/' + COUNTRY)
        ? 'g/country'
        : id,
  )
  return i < 0 ? ROW_ORDER.length : i
}

/** Rows kept from the last time, so the page comes up at once when you come back to it. */
const LiveRowsCache: { rows: LiveRowData[] | null; profile: number | null; sport: LiveSport.Match[]; asked: boolean; repeats: LiveSport.Repeat[] } = { rows: null, profile: null, sport: [], asked: false, repeats: [] }

/** Makes the rows before the page is opened the first time (see [WarmPages]). */
export async function warmLiveTv(c: AppContainer): Promise<void> {
  const profile = await c.profiles.id()
  if (LiveRowsCache.rows != null && LiveRowsCache.profile === profile) return
  const mine = c.library.favoriteChannelIds().value
  const favorites = new Set((await c.live.snapshot()).all.filter((ch) => ch.copies.some((it) => mine.has(it.id))).map((it) => it.family))
  const built = await buildRows(c, favorites)
  if (built.length > 0 && (await c.profiles.id()) === profile) {
    LiveRowsCache.rows = built
    LiveRowsCache.profile = profile
  }
}

/** Today's sport before the page is opened: the scoreboards and the search through the guide take a TV seconds. */
export async function warmSport(c: AppContainer): Promise<void> {
  LiveRowsCache.sport = await c.sport.today()
  LiveRowsCache.asked = true
}

/** What the Live TV page shows: the same on the TV and the phone (useLiveRows). */
export interface LiveRows {
  /** The rows made from the guide; null until they were made once. */
  readonly rows: LiveRowData[] | null
  /** The rows as drawn: [rows] with Browse and today's sport near the top. */
  readonly list: LiveRowData[]
  readonly sport: LiveSport.Match[]
  readonly repeats: LiveSport.Repeat[]
  /** The favourite channels (families). */
  readonly favorites: ReadonlySet<string>
}

/**
 * The rows of the Live TV page, as the TV and the phone show them: the ones of the last visit at once, then
 * made fresh (buildRows) whenever the catalog, what was saved, the favourites or the films' posters change,
 * and once a show on them has ended; today's matches and their repeats every minute. [onFirst]: run once,
 * when the rows come for the first time. [warm]: then make the TV's other pages ready too (WarmPages).
 */
export function useLiveRows(onFirst?: () => void, warm = false): LiveRows {
  const c = useContainer()
  const catalogVersion = useFlow(c.sync.version)
  const savedVersion = useFlow(c.liveLibrary.version)
  const artVersion = useFlow(c.liveArt.version)
  // A new set with the same channels is no change (kit/equals.ts), as with Compose's mutableStateOf: the rows are
  // not built again for it.
  const favorites = useFlow(c.liveSession.state.favorites)
  const profile = useFlow(c.profiles.active)?.id ?? null
  const [rows, setRows] = useState<LiveRowData[] | null>(LiveRowsCache.profile === profile ? LiveRowsCache.rows : null)
  const [sport, setSport] = useState<LiveSport.Match[]>(LiveRowsCache.sport)
  const [repeats, setRepeats] = useState<LiveSport.Repeat[]>(LiveRowsCache.repeats)
  // Today's matches were asked for: only then an empty list means there are none.
  const [asked, setAsked] = useState(LiveRowsCache.asked)
  // Made again only when the rows or today's sport change: new row objects would redraw every row.
  const follows = useFlow(c.follows.mine)
  const chosen = useMemo(() => Follows.sports(follows), [follows])
  const list = useMemo(() => {
    let out: LiveRowData[] = []
    for (const r of rows ?? []) {
      if (!SPORT_ROWS.has(r.id)) out.push(r)
      else {
        const items = sportRow(r.items, sport, chosen)
        if (items.length > 0) out.push(new LiveRowData(r.id, r.title, items))
      }
    }
    if (rows !== null) out = withTomorrow(out, sport, follows)
    // Today's sport goes right under Continue watching, when there is any.
    const today = todayRow(sport, follows, asked && (rows ?? []).some((it) => SPORT_ROWS.has(it.id)))
    if (today !== null) out.splice(out[0]?.id === 'continue' ? 1 : 0, 0, today)
    // The whole guide and every channel, near the top: the rows only show a selection.
    out.splice(out[0]?.id === 'continue' ? 1 : 0, 0, new LiveRowData('browse', t('live_browse'), [new ShortcutTile(true), new ShortcutTile(false, false, false, false, true), new ShortcutTile(false), new ShortcutTile(false, true), new ShortcutTile(false, false, true)]))
    return out
  }, [rows, sport, follows, asked]) // eslint-disable-line react-hooks/exhaustive-deps
  // The rows follow the clock: once a show on them has ended they are made again, the next one in its place.
  // Not more than every five minutes, so moving through the rows stays smooth.
  // And at once when the TV comes back from standby, where the waiting stood still: what ended meanwhile is gone.
  const [tick, setTick] = useState(0)
  const [woke, setWoke] = useState(0)
  const builtAt = useRef(0)
  useLifecycleEventEffect('ON_RESUME', () => setWoke((x) => x + 1))
  useLaunched(
    async (sc) => {
      if (builtAt.current === 0) return // being made
      let next: number | null = null
      for (const r of rows ?? []) {
        for (const it of r.items) {
          const stop = it instanceof ProgrammeTile ? it.a.stop : it instanceof ChannelTile ? it.now?.stop ?? null : null
          if (stop != null && stop > builtAt.current && (next == null || stop < next)) next = stop
        }
      }
      if (next == null) return
      await sc.delay(Math.max(Math.max(next + 5_000, builtAt.current + 5 * 60_000) - Date.now(), 0))
      setTick((x) => x + 1)
    },
    [rows, woke],
  )
  const firstRef = useLatest(onFirst)
  const warmRef = useLatest(warm)
  useLaunched(
    async (sc) => {
      let waiting = rows == null
      const began = Date.now()
      WarmPages.pause() // this page first: the others wait for it
      const show = async (list: LiveRowData[]) => {
        setRows(list)
        if (!waiting) return
        waiting = false
        if (firstRef.current) {
          await sc.delay(60)
          firstRef.current()
        }
      }
      // Nothing on screen yet: the channels first, the rest joins below and between them.
      const early = async (list: LiveRowData[]) => {
        if (list.length > 0) await sc.guard(show(list))
      }
      let built: LiveRowData[]
      try {
        built = await sc.guard(buildRows(c, favorites, waiting ? early : null))
      } catch (e) {
        if (e instanceof Cancelled) throw e
        // The guide being written, a full disk: the rows there are stay, and it is tried again.
        reportError(e)
        await sc.delay(10_000)
        setTick((t) => t + 1)
        return
      }
      builtAt.current = began
      LiveRowsCache.rows = built
      LiveRowsCache.profile = profile
      if (warmRef.current) WarmPages.start(c, c.profiles.active.value?.kids === true)
      await sc.guard(show(built))
      // Posters and ratings for the films in the rows: looked up once, then the rows are built again with them.
      const films: Airing[] = []
      // And the official picture of a fight night the guide has none for.
      for (const r of built)
        for (const it of r.items) {
          const a = airingOf(it)
          if (a != null && ((r.posters && it instanceof ProgrammeTile) || (a.image == null && FightNight.isOne(a)))) films.push(a)
        }
      await sc.guard(c.liveArt.fetch(films))
    },
    [catalogVersion, savedVersion, favorites, artVersion, tick],
  )
  // Again at once when the TV comes back from standby.
  useLaunched(async (sc) => {
    const known = () => {
      setAsked(true)
      LiveRowsCache.asked = true
    }
    for (;;) {
      // A slow answer is waited for: it is still today's sport.
      const soon = await sc.guard(withTimeoutOrNull(10_000, c.sport.today()))
      if (soon == null) known()
      const m = soon ?? (await sc.guard(c.sport.today()))
      setSport(m)
      LiveRowsCache.sport = m
      known()
      await sc.delay(c.sport.settled ? 60_000 : 10_000)
    }
  }, [woke])
  useLaunched(async (sc) => {
    for (;;) {
      const r = await sc.guard(withTimeoutOrNull(20_000, c.sport.repeats()))
      if (r != null) {
        setRepeats(r)
        LiveRowsCache.repeats = r
      }
      await sc.delay(60_000)
    }
  }, [woke])
  return { rows, list, sport, repeats, favorites }
}

/** A tile the remote was on: its row, its key, its place in the row; [byRemote]: moved there with the remote. */
class Spot {
  constructor(readonly row: string, readonly key: string, readonly index: number, readonly time: number, readonly byRemote: boolean, readonly item: LiveItem | null) {}
}

/**
 * Where the remote goes back to in [list], as row and tile: the tile it was on ([row], [key]). A programme that went
 * because today's sport has it as a match now: that match, not the neighbour. Else the same place in the row.
 */
export function placeOf(list: readonly LiveRowData[], row: string, key: string, index: number, item: LiveItem | null, sport: readonly LiveSport.Match[]): [string, string] | null {
  const items = firstOrNull(list, (it) => it.id === row)?.items ?? []
  if (items.some((it) => it.key === key)) return [row, key]
  const m = item instanceof ProgrammeTile ? matchOn(sport, item.ch?.family, item.a.start, item.a.stop) : null
  if (m != null) {
    const match = new MatchTile(m).key
    const at = firstOrNull(list, (r) => r.id !== row && r.items.some((it) => it.key === match))
    if (at != null) return [at.id, match]
  }
  return items.length === 0 ? null : [row, items[Math.min(Math.max(index, 0), items.length - 1)].key]
}

/** Lifecycle states in order, for `currentState.isAtLeast(…)`. */
const STATES = ['DESTROYED', 'INITIALIZED', 'CREATED', 'STARTED', 'RESUMED']
const atLeast = (state: string, wanted: string) => STATES.indexOf(state) >= STATES.indexOf(wanted)

/**
 * The Live TV page: like Home, with the channel playing in the big picture at the top and rows of
 * channels, programmes and matches below. Resting on a channel tunes the picture to it; OK goes full
 * screen, where Back comes back here with the same channel still playing.
 */
export const LiveTvScreen = memo(function LiveTvScreen(p: { focus: FocusRequester; active: boolean; onDeep: (deep: boolean) => void }): JSX.Element {
  const { active } = p
  const c = useContainer()
  const scope = useScope()
  const session = c.liveSession
  const s = session.state
  const previews = useFlow(c.prefs.previews)
  const current = useFlow(s.current)
  const first = useFocusRequester()
  const activeRef = useLatest(active)
  // The rows, as the phone's Live TV has them. The first time they come, the remote goes to the first tile.
  const { rows, list: page, sport, repeats, favorites } = useLiveRows(() => {
    if (activeRef.current) first.requestFocus()
  }, true)
  // The page with every sport, in the place of the rows (see [allSports]); Back closes it.
  const [sportsOpen, setSportsOpen] = useState(false)
  const everySport = useMemo(() => (sportsOpen ? allSports(rows ?? [], sport) : []), [rows, sport, sportsOpen])
  const inSports = everySport.length > 0
  const list = inSports ? everySport : page
  const listRef = useLatest(list)
  // Read only by the big picture: a move of the remote redraws it and the two tiles, not the page.
  const focused = useConst(() => new MutableStateFlow<LiveItem | null>(null))
  const [actions, setActions] = useState<[LiveChannel, Airing] | null>(null)
  // Search of live TV only, over this page: a channel plays, a programme opens its page (Back: the search again).
  const [searching, setSearching] = useState(false)
  const [clubsOpen, setClubsOpen] = useState(false)
  const [tablesOpen, setTablesOpen] = useState(false)
  // The line-ups and numbers of this match, over the page.
  const [statsOf, setStatsOf] = useState<LiveSport.Match | null>(null)
  const [versionsOf, setVersionsOf] = useState<LiveSport.Match | null>(null)
  // Holding OK on a tile: what can be done with it (watch, alerts, remind me, favourite ...).
  const [menuOf, setMenuOf] = useState<LiveItem | null>(null)
  const listState = rememberAheadListState(260, 260)
  // The tile a programme's page (or a match's versions) was opened from: Back returns to it, not to a neighbour.
  const focusedRow = useRef<string | null>(null)
  const focusedIndex = useRef(0)
  // The pictures of the tiles further along the row you are on, and of the tiles of the rows below and above
  // it, are fetched before they come on screen, not as they do. Above too: those were shown before, but memory
  // lets go of them while you are further down. Read as a flow: the page is not built again per move.
  // (Kotlin's snapshotFlow of focusedRow and focusedIndex: run from onTileFocus, and again for a new list;
  // like a flow it does nothing while the pair stays the same.)
  const rowAt = useConst(() => new Map<string, number>()) // where each row stands: the tile you were on in it
  const warmed = useRef<{ list: LiveRowData[] | null; id: string | null; at: number }>({ list: null, id: null, at: 0 })
  const warmAhead = useLatest(() => {
    const l = list
    const id = focusedRow.current
    const at = focusedIndex.current
    const w = warmed.current
    if (w.list === l && w.id === id && w.at === at) return
    warmed.current = { list: l, id, at }
    const i = l.findIndex((it) => it.id === id)
    const r = i >= 0 ? l[i] : undefined
    if (r !== undefined) {
      rowAt.set(r.id, at)
      // Right of the tile you are on, and left of it: going back left needs them just the same.
      const reach = r.posters ? 10 : 6
      r.items.slice(at + 1, at + 1 + reach).forEach((it) => warmTile(r, it))
      r.items.slice(Math.max(at - reach, 0), Math.min(Math.max(at, 0), r.items.length)).forEach((it) => warmTile(r, it))
    }
    for (let j = Math.max(i - 2, 0); j <= Math.min(i + 3, l.length - 1); j++) {
      if (j === i) continue
      const o = l[j]
      // Around where the row stands: the tile you were on can be anywhere across the screen.
      const across = o.posters ? 8 : 5
      const from = Math.max((rowAt.get(o.id) ?? 0) - across + 1, 0)
      o.items.slice(from, from + across * 2 - 1).forEach((it) => warmTile(o, it))
    }
  })
  useEffect(() => warmAhead.current(), [list]) // eslint-disable-line react-hooks/exhaustive-deps
  const restore = useFocusRequester()
  const [restoreTo, setRestoreTo] = useState<[string, string] | null>(null)
  const restoreToRef = useLatest(restoreTo)
  const alertPanel = useFlow(AlertPanel.shown)
  const overlay = actions != null || versionsOf != null || menuOf != null || statsOf != null || clubsOpen || alertPanel != null
  // Whatever lies over the rows, the live search too: closed, the remote goes back to the tile it was on.
  const covering = overlay || searching || tablesOpen
  useLaunched(
    async (sc) => {
      if (covering) {
        const r = focusedRow.current
        const f = focused.value
        setRestoreTo(r != null && f != null ? [r, f.key] : null)
        return
      }
      let want = restoreToRef.current
      if (want == null) return
      // The tile may be gone meanwhile (taken out of the favourites from its menu): the same place in its row.
      const row = firstOrNull(listRef.current, (it) => it.id === want![0])
      if (row && !row.items.some((it) => it.key === want![1]) && row.items.length > 0) {
        want = [want[0], row.items[Math.min(Math.max(focusedIndex.current, 0), row.items.length - 1)].key]
        setRestoreTo(want)
      }
      await sc.delay(60)
      restore.requestFocus()
      await sc.delay(200)
      setRestoreTo(null)
    },
    [covering],
  )

  // The big picture plays the channel while this page is on screen (Settings › previews can switch that off).
  const playing = previews[0]
  const lifecycle = useLifecycle()
  useEffect(() => {
    const host = {}
    const observer = (e: string) => {
      if (e === 'ON_START' && playing) session.attach(host, false)
      else if (e === 'ON_STOP') session.detach(host)
    }
    // Added while the screen shows, the observer hears ON_START at once (as the Kotlin code attaches itself).
    lifecycle.addObserver(observer)
    return () => {
      lifecycle.removeObserver(observer)
      session.detach(host)
    }
  }, [playing, lifecycle, session])
  // Sound belongs to the full screen: here the picture is a silent preview of what you were watching.
  const [bind, setBind] = useState(0)
  useLifecycleEventEffect('ON_RESUME', () => {
    session.player.volume = 0
    setBind((x) => x + 1)
  })
  useEffect(() => {
    if (playing) {
      session.player.volume = 0
      void session.start(null)
    }
  }, [playing, session])

  // Resting on a channel (or a match, or a programme that is on now) tunes the big picture to it.
  // Watched here, not read by the page: a move of the remote then redraws the big picture and the two
  // tiles whose focus changed, not the whole page.
  useEffect(() => {
    if (!playing) return
    let key: string | null | undefined
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = focused.subscribe((item) => {
      if ((item?.key ?? null) === key) return
      key = item?.key ?? null
      if (timer) clearTimeout(timer)
      timer = null
      const now = Date.now()
      const ch =
        item instanceof ChannelTile ? item.ch
        : item instanceof MatchTile ? (item.m.onAir() ? item.m.best.channel : null)
        : item instanceof ProgrammeTile ? (item.a.start <= now && item.a.stop > now ? item.ch : null)
        : null
      if (!ch) return
      timer = setTimeout(() => {
        if (ch.family !== s.current.value?.family || s.replay.value != null || s.behind.value) session.tune(ch, true)
      }, 2500)
    })
    return () => {
      off()
      if (timer) clearTimeout(timer)
    }
  }, [playing, focused, s, session])

  const watch = (ch: LiveChannel) => Playback.live(ch.main.id)
  const open = (it: LiveItem) => {
    const tap = liveTap(it)
    if (tap == null) return
    if (tap.kind === 'watch') watch(tap.ch)
    else if (tap.kind === 'replay') Playback.liveReplay(tap.ch.main.id, tap.start)
    else if (tap.kind === 'page') setActions([tap.ch, tap.a])
    else if (tap.kind === 'versions') setVersionsOf(tap.m)
    else if (tap.kind === 'sports') sportsPage(true)
    else if (tap.kind === 'search') setSearching(true)
    else if (tap.kind === 'clubs') setClubsOpen(true)
    else if (tap.kind === 'stats') setTablesOpen(true)
    else Playback.live(s.current.value?.main.id ?? null, tap.kind)
  }
  /** To the page with every sport, and back to the tile it was opened from. */
  const sportsPage = (opening: boolean) => {
    setSportsOpen(opening)
    scope.launch(async (sc) => {
      if (opening) {
        await listState.scrollToItem(0)
        await sc.delay(60)
        first.requestFocus()
        return
      }
      setRestoreTo(['sport', 's/sports'])
      await listState.scrollToItem(Math.max(page.findIndex((it) => it.id === 'sport'), 0))
      await sc.delay(100)
      restore.requestFocus()
      await sc.delay(200)
      setRestoreTo(null)
    })
  }
  const openRef = useLatest(open)
  // A channel picked for a match: what is over comes back from catch-up, what is not on yet opens its page.
  const pick = (v: LiveSport.Version) => {
    const m = versionsOf
    if (m == null) return
    setVersionsOf(null)
    if (m.over && v.channel.archive) Playback.liveReplay(v.channel.main.id, v.start)
    else if (m.later(v)) setActions([v.channel, sportAiring(v, m)])
    else watch(v.channel)
  }

  // Where the remote is on the page, and where it was before. Back from full screen, or the rows made again
  // while you look (a show ended, a channel watched), the tile it was on may be gone; the focus system then
  // puts it on a neighbour, or nowhere. It goes back to that tile, or to the same place in its row: not to
  // another row. Only moves made with the remote count; a move the page made by itself does not.
  const spot = useConst<Array<Spot | null>>(() => [null, null]) // [now, before]
  const keyAt = useRef(0)
  const keyMoves = useRef(false)
  const leftRows = useRef(false)
  // Kept over the screen being drawn again while the player is in front.
  const leftAt = useRef<string | null>(null)
  const [backAt, setBackAt] = useState(0)
  const overlayRef = useLatest(overlay)
  const coveringRef = useLatest(covering)
  const focusedTile = (row: LiveRowData, item: LiveItem) => {
    const now = Date.now()
    spot[1] = spot[0]
    spot[0] = new Spot(row.id, item.key, row.items.indexOf(item), now, now - keyAt.current < 700, item)
    leftRows.current = false
  }
  useLifecycleEventEffect('ON_STOP', () => {
    const sp = spot[0]
    leftAt.current = sp != null && activeRef.current && !coveringRef.current && !leftRows.current ? sp.row + '\n' + sp.key + '\n' + sp.index : null
  })
  useLifecycleEventEffect('ON_RESUME', () => setBackAt(Date.now()))
  useLaunched(
    async (sc) => {
      await sc.delay(250) // after the main screen has put the focus back on this page, and the rows are in place
      if (!atLeast(lifecycle.currentState, 'RESUMED') || !activeRef.current || coveringRef.current || leftRows.current) return
      const now = Date.now()
      const parts = leftAt.current?.split('\n') ?? null
      const back = parts != null && parts.length === 3 && now - backAt < 10_000 ? new Spot(parts[0], parts[1], parseInt(parts[2], 10) || 0, 0, true, firstOrNull(spot, (it) => it?.key === parts[1])?.item ?? null) : null
      // The last move not made with the remote, while the tile before it is gone: the page moved the remote
      // to a neighbour when that tile went. The tile before counts.
      const prev = spot[1]
      const prevRow = prev != null ? firstOrNull(list, (it) => it.id === prev.row) : null
      const prevGone = prev != null && (prevRow == null || !prevRow.items.some((it) => it.key === prev.key))
      const cur0 = spot[0]
      const want = back ?? (cur0 != null ? (!cur0.byRemote && prevGone ? prev : cur0) : null)
      if (want == null) return
      const place = placeOf(list, want.row, want.key, want.index, want.item, sport)
      if (place == null) return
      const key = place[1]
      const i = list.findIndex((it) => it.id === place[0])
      const row = list[i]
      const cur = spot[0]
      if (back == null && cur != null && cur.row === row.id && cur.key === key) return // there already
      if (back != null && cur != null && cur.row === row.id && cur.key === key && cur.time > backAt - 100) {
        leftAt.current = null
        return
      }
      if (back == null && want === cur && row.items.some((it) => it.key === cur.key)) return // nothing went
      setRestoreTo([row.id, key])
      // (Kotlin scrolls only when the row is out of sight; this list has no visible-items list: a row whose
      // tiles are not built has no tile to take the focus, so it is scrolled to.)
      if (restore.nodes.length === 0 || !restore.nodes.some((n) => n.attached)) await listState.scrollToItem(i)
      await sc.delay(80)
      keyAt.current = Date.now() // this move counts as where the remote is
      restore.requestFocus()
      await sc.delay(200)
      setRestoreTo(null)
      if (back != null) leftAt.current = null
    },
    [list, backAt],
  )

  // Channel numbers typed on the remote go straight to that channel.
  const [digits, setDigits] = useState('')
  useLaunched(
    async (sc) => {
      if (digits === '') return
      await sc.delay(1400)
      const n = parseInt(digits, 10)
      setDigits('')
      const snap = await sc.guard(c.live.snapshot())
      const ch = firstOrNull(snap.all, (it) => it.number === n)
      if (ch) watch(ch)
    },
    [digits],
  )

  const firstVisible = useFlowAfterStep(listState.firstVisible)
  useBackHandler(active && firstVisible > 0, () => {
    scope.launch(async (sc) => {
      await listState.scrollToItem(0)
      await sc.delay(60)
      first.requestFocus()
    })
  })
  // At the top of every sport: back to the page itself.
  useBackHandler(active && inSports && firstVisible === 0, () => sportsPage(false))
  const deep = firstVisible > 0
  const onDeep = useLatest(p.onDeep)
  // Under a panel as well: a tall one reaches up to where the menu bar stands.
  useEffect(() => onDeep.current(deep || covering || inSports), [deep, covering, inSports, onDeep])
  useEffect(() => () => onDeep.current(false), [onDeep])

  const keys = useMemo<FocusProps>(
    () => ({
      onPreviewKey: (e: KeyEvent) => {
        if (e.action === 'down') {
          leftAt.current = null
          keyAt.current = Date.now()
          keyMoves.current = ARROW_KEYS.has(e.key)
        }
        if (e.action !== 'down' || overlayRef.current) return false
        const d = digitOf(e.key)
        if (d != null) {
          setDigits((old) => (old + d).slice(-4))
          return true
        }
        if (e.key === Key.GUIDE) {
          const ch = s.current.value
          if (ch) Playback.live(ch.main.id)
          return true
        }
        return false
      },
    }),
    [overlayRef, s],
  )

  // Kotlin: focusRestorer(if (restoreTo != null) restore else first).focusGroup() on the LazyColumn. Coming into the
  // rows from outside lands on the first tile of the first row; while a tile is to be gone back to (a panel or page
  // over the rows closes) it lands there instead. Going to the first tile, the rows would scroll up and the tile's
  // row, out of sight, forget it.
  const columnFocus = useMemo<FocusProps>(
    () => ({
      requester: p.focus,
      enter: () => (restoreToRef.current != null ? restore : first),
      // Up to the menu bar with the remote: the rows are left, nothing is put back here.
      // Left with an arrow key (to the menu bar): not OK, which opens the player and so also takes the focus away.
      onFocusChanged: (st) => {
        if (!st.hasFocus && keyMoves.current && Date.now() - keyAt.current < 700) leftRows.current = true
      },
    }),
    [p.focus, first, restore, restoreToRef],
  )

  const onTileFocus = useLatest((row: LiveRowData, item: LiveItem) => {
    focused.value = item
    focusedRow.current = row.id
    focusedIndex.current = row.items.indexOf(item)
    afterStep(warmed, () => warmAhead.current())
    focusedTile(row, item)
  })
  const handlers = useConst(() => ({
    onFocus: (row: LiveRowData, item: LiveItem) => onTileFocus.current(row, item),
    onClick: (item: LiveItem) => openRef.current(item),
    onLongClick: (item: LiveItem) => {
      if (!(item instanceof ShortcutTile)) setMenuOf(item)
    },
  }))

  const playingFamily = current?.family ?? null
  const render = (i: number) => {
    const row = list[i]
    return (
      <LiveRow
        row={row}
        playing={playingFamily}
        favorites={favorites}
        firstFocus={i === 0 ? first : null}
        restoreKey={restoreTo != null && restoreTo[0] === row.id ? restoreTo[1] : null}
        restore={restore}
        handlers={handlers}
      />
    )
  }

  // No background of its own: the app's one is underneath (each full-screen layer is a cost on a TV).
  return (
    <FocusGroup className={css.screen} focus={keys} through data={{ 'data-testid': 'live-home' }}>
      <LocalMatches.Provider value={sport}>
        <LocalRepeats.Provider value={repeats}>
          <LiveHero focused={focused} fallback={rows?.[0]?.items[0] ?? null} playing={playing} compact={deep} bind={bind} />
          {/* Where the menu bar is on the page itself. */}
          {inSports && !deep ? <div className={'text-headlineMedium ' + css.sportsTitle} data-testid="all-sports">{t('all_sports')}</div> : null}
          <div className={css.rails + (deep ? ' ' + css.deep : '')} data-testid="live-rails">
            {rows == null ? <WaitingRows wide /> : list.length === 0 ? (
              <div className={'text-titleLarge ' + css.nothing}>{t('no_channels')}</div>
            ) : (
              <WithPivot pivot={ROW_TITLE_H + ROW_PAD_TOP}>
                <LazyColumn
                  className={css.fill}
                  state={listState}
                  count={list.length}
                  itemKey={(i) => list[i].id}
                  itemSize={(i) => rowHeight(list[i])}
                  focus={columnFocus}
                  contentPadding={{ bottom: RAILS_H - 60 }}
                  data-testid="live-rows"
                >
                  {render}
                </LazyColumn>
              </WithPivot>
            )}
          </div>
          {digits !== '' ? <div className={'text-displayLarge ' + css.digits} data-testid="live-digits">{digits}</div> : null}
          {searching ? <LiveSearch covered={actions != null} onClose={() => setSearching(false)} onChannel={(ch) => { setSearching(false); watch(ch) }} onAiring={(ch, a) => setActions([ch, a])} /> : null}
          {tablesOpen ? <SportStatsPage onBack={() => setTablesOpen(false)} /> : null}
          {actions != null ? (
            <ProgrammePage
              ch={actions[0]}
              airing={actions[1]}
              onDone={() => setActions(null)}
              onWatch={(och) => {
                setActions(null)
                setSearching(false)
                watch(och)
              }}
              onReplay={(och, oa) => {
                setActions(null)
                Playback.liveReplay(och.main.id, oa.start)
              }}
            />
          ) : null}
          {versionsOf != null ? <MatchChoice m={versionsOf} onDone={() => setVersionsOf(null)} onPick={pick} onCamera={(ch) => { setVersionsOf(null); watch(ch) }} onReplay={(v) => { setVersionsOf(null); Playback.liveReplay(v.channel.main.id, v.start) }} /> : null}
          {menuOf != null ? (
            <LiveTileMenu
              item={menuOf}
              favorites={favorites}
              onDone={() => setMenuOf(null)}
              onWatch={watch}
              onReplay={(ch, start) => Playback.liveReplay(ch.main.id, start)}
              // From the menu to the page: the page closes back to the tile, not to the menu.
              onPage={(ch, a) => {
                setMenuOf(null)
                setActions([ch, a])
              }}
              onVersions={(m) => {
                setMenuOf(null)
                setVersionsOf(m)
              }}
              onStats={(m) => {
                setMenuOf(null)
                setStatsOf(m)
              }}
            />
          ) : null}
          {clubsOpen ? <ClubsPanel onDone={() => setClubsOpen(false)} /> : null}
          {statsOf != null ? <StatsOver m={statsOf} onDone={() => setStatsOf(null)} /> : null}
        </LocalRepeats.Provider>
      </LocalMatches.Provider>
    </FocusGroup>
  )
})

/** The channels of a match, or for a tournament or a Grand Prix everything in it. */
function MatchChoice(p: {
  m: LiveSport.Match
  onDone: () => void
  onPick: (v: LiveSport.Version) => void
  onCamera: (ch: LiveChannel) => void
  onReplay: (v: LiveSport.Version) => void
}): JSX.Element {
  const { m } = p
  if (m.event.tournament != null) {
    return (
      <PanelOver onDone={p.onDone}>
        <TournamentPanel m={m} channels solid onPick={p.onPick} />
      </PanelOver>
    )
  }
  if (m.whole) return <WeekendPanel m={m} onDone={p.onDone} onWatch={p.onPick} onCamera={p.onCamera} onReplay={p.onReplay} />
  return <MatchVersions m={m} onDone={p.onDone} onPick={p.onPick} />
}

/** The line-ups and numbers of a match over the page. */
function StatsOver(p: { m: LiveSport.Match; onDone: () => void }): JSX.Element {
  return (
    <PanelOver onDone={p.onDone}>
      <MatchPanel match={p.m} solid />
    </PanelOver>
  )
}

/** The search over the page, with its own Back (Kotlin: `BackHandler(actions == null) { searching = false }`). */
function LiveSearch(p: { covered: boolean; onClose: () => void; onChannel: (ch: LiveChannel) => void; onAiring: (ch: LiveChannel, a: Airing) => void }): JSX.Element {
  useBackHandler(!p.covered, p.onClose)
  return <LiveSearchPanel onChannel={p.onChannel} onAiring={p.onAiring} covered={p.covered} />
}

/** What a tile does when it is chosen (OK on the TV, a tap on the phone). */
export type LiveTap =
  | { readonly kind: 'watch'; readonly ch: LiveChannel }
  | { readonly kind: 'replay'; readonly ch: LiveChannel; readonly start: number }
  /** The programme's own page. */
  | { readonly kind: 'page'; readonly ch: LiveChannel; readonly a: Airing }
  /** A match on more than one channel: which one. */
  | { readonly kind: 'versions'; readonly m: LiveSport.Match }
  /** 'sports': every sport there is; 'clubs': the sports and clubs you follow; 'stats': the tables and results. */
  | { readonly kind: 'guide' | 'channels' | 'search' | 'sports' | 'clubs' | 'stats' }

export function liveTap(it: LiveItem, now: number = Date.now()): LiveTap | null {
  if (it instanceof ChannelTile) return { kind: 'watch', ch: it.ch }
  if (it instanceof MatchTile) {
    // A finished match plays from its start, from catch-up: its channel live shows something else by now.
    const again = it.m.over && !it.m.whole ? it.m.again : null
    // Not on yet: its page, to be reminded (its channel now shows something else).
    const ahead = !it.m.over && !it.m.onAir(now) ? it.m.best : null
    if (again != null) return { kind: 'replay', ch: again.channel, start: again.start }
    // A tournament or a Grand Prix opens with everything in it: its channels, what was and what comes, the results if you want them.
    if (it.m.whole) return { kind: 'versions', m: it.m }
    // Marked as sport: its page then knows it is a match and offers alerts (goals, kick-off, the end).
    if (ahead != null) return { kind: 'page', ch: ahead.channel, a: sportAiring(ahead, it.m) }
    if (it.m.versions.length > 1 || it.m.unsure) return { kind: 'versions', m: it.m }
    return { kind: 'watch', ch: it.m.best.channel }
  }
  if (it instanceof ShortcutTile) return { kind: it.sports ? 'sports' : it.stats ? 'stats' : it.clubs ? 'clubs' : it.search ? 'search' : it.guide ? 'guide' : 'channels' }
  const ch = it.ch
  if (!ch) return null
  // A film opens its page (watch it now, from your library, remind me, every airing).
  if (GuideGenre.any(it.a.genres, GuideGenre.FILM)) return { kind: 'page', ch, a: it.a }
  if (it.a.start <= now && it.a.stop > now) return { kind: 'watch', ch }
  if (it.a.stop <= now && ch.archive) return { kind: 'replay', ch, start: it.a.start }
  return { kind: 'page', ch, a: it.a }
}

/** An airing that stands for a match still to come: marked as sport, so its page offers alerts. */
export function sportAiring(v: LiveSport.Version, m: LiveSport.Match): Airing {
  return {
    channelId: v.channel.main.id, channelName: v.name, logo: v.channel.logo, family: v.channel.family, start: v.start, stop: v.stop,
    title: m.event.title, description: null, subtitle: m.event.leagueName, categories: null, genres: GuideGenre.SPORT, episode: null, image: null, year: null,
  }
}

/** `withTimeoutOrNull(ms) { … }`: the answer, or null when it takes longer (or fails). */
function withTimeoutOrNull<T>(ms: number, work: Promise<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    work.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      () => {
        clearTimeout(timer)
        resolve(null)
      },
    )
  })
}

/** `maxHeight * 0.485f`: the rows' share of the screen while the bar shows (540 dp high). */
const RAILS_H = 540 * 0.485

/** Slim buttons, four across the screen: (960 - 2 x EDGE - 3 x 16) / 4. */
const SLIM_W = 204
const SLIM_H = 56

/** A first guess of a row's height, dp (the list measures the real one). */
function rowHeight(row: LiveRowData): number {
  // The tile, then its title (10 dp under it) and a line under that; the slim buttons have those inside.
  const tile = row.id === 'browse' ? SLIM_H : row.posters ? POSTER_H + 8 + 20 + 16 : WIDE_H + 10 + 21 + 18
  return ROW_TITLE_H + ROW_PAD_TOP + tile + ROW_PAD_BOTTOM
}

/** Today's matches, for the tiles and the big picture of the channels that show them. */
export const LocalMatches = createContext<LiveSport.Match[]>([])
export const LocalRepeats = createContext<LiveSport.Repeat[]>([])

/** A match shown again behind a tile: what is on now on a channel, or a programme at its own times. */
export function repeatOfIn(repeats: readonly LiveSport.Repeat[], item: LiveItem | null, playingFamily: string | null): LiveSport.Repeat | null {
  if (repeats.length === 0) return null
  const now = Date.now()
  let family: string
  let start: number
  let stop: number
  if (item instanceof ChannelTile) {
    if (item.now == null) return null
    family = item.ch.family
    start = item.now.start
    stop = item.now.stop
  } else if (item instanceof ProgrammeTile) {
    family = item.ch?.family ?? item.a.family
    start = item.a.start
    stop = item.a.stop
  } else if (item instanceof ShortcutTile || item == null) {
    // The page's own picture: what is on now on the channel playing.
    if (playingFamily == null) return null
    family = playingFamily
    start = now
    stop = now + 1
  } else return null
  return firstOrNull(repeats, (it) => it.channel.family === family && it.start < stop && it.stop > start)
}

/**
 * The match a channel shows from [start] to [stop]: the guide calls it "UEFA Matchday" or "Live voetbal",
 * ESPN knows the teams and the score. Only a programme the match is in: what ends before it is another one
 * (darts until 17:25, football from 17:25).
 */
export function matchOn(matches: readonly LiveSport.Match[], family: string | null | undefined, start: number, stop: number): LiveSport.Match | null {
  if (family == null) return null
  return firstOrNull(matches, (m) => m.versions.some((v) => v.channel.family === family && v.start < stop && v.stop > start))
}

/** The match on [family] at [now]: also one that runs late, when the guide already has the next programme there. */
export function matchNow(matches: readonly LiveSport.Match[], family: string, now: number): LiveSport.Match | null {
  return firstOrNull(matches, (m) => m.versions.some((v) => v.channel.family === family && v.stop <= now && v.until > now))
}

/** The match behind a tile, if any: a channel's for what is on now, a programme's for its own times. */
function useMatchOf(item: LiveItem | null): LiveSport.Match | null {
  const matches = useContext(LocalMatches)
  return matchOfIn(matches, item)
}

export function matchOfIn(matches: readonly LiveSport.Match[], item: LiveItem | null): LiveSport.Match | null {
  if (matches.length === 0) return null
  const now = Date.now()
  if (item instanceof ChannelTile) return matchNow(matches, item.ch.family, now) ?? matchOn(matches, item.ch.family, item.now?.start ?? now, item.now?.stop ?? now + 1)
  if (item instanceof ProgrammeTile) return GuideGenre.any(item.a.genres, GuideGenre.FILM) ? null : matchOn(matches, item.ch?.family, item.a.start, item.a.stop)
  return null
}

/** Crests and score (or kick-off) over a tile's picture, and the minute while it is played. */
function MatchBand(p: { m: LiveSport.Match }): JSX.Element {
  const e = p.m.event
  const shown = useScoreShown(e)
  return (
    <div className={css.matchBand}>
      {e.teams ? (
        <>
          <Crest url={e.home?.logo} size={30} />
          <span className={'text-titleLarge ' + css.text + ' ' + css.oneLine}>{scoreLine(p.m, shown)}</span>
          <Crest url={e.away?.logo} size={30} />
        </>
      ) : (
        <span className={'text-titleMedium ' + css.text + ' ' + css.oneLine}>{e.f1?.name ?? e.leagueName}</span>
      )}
      {e.state === EventState.LIVE && e.clock.trim() !== '' ? <span className={'text-labelLarge ' + css.oneLine} style={{ color: LiveRed }}>{e.clock}</span> : null}
      {e.state === EventState.DONE ? <span className={'text-labelMedium ' + css.muted + ' ' + css.oneLine}>{t('match_done')}</span> : null}
    </div>
  )
}

/** The big area at the top: the channel playing, or the picture of the programme the remote is on, with what it is. */
function LiveHero(p: { focused: MutableStateFlow<LiveItem | null>; fallback: LiveItem | null; playing: boolean; compact: boolean; bind: number }): JSX.Element {
  const { playing, compact } = p
  const c = useContainer()
  const s = c.liveSession.state
  const current = useFlow(s.current)
  const replay = useFlow(s.replay)
  const buffering = useFlow(s.buffering)
  const started = useFlow(s.started)
  const programmes = useFlow(s.programmes)
  const item = useFlowAfterStep(p.focused) ?? p.fallback
  const now = Date.now()
  // The picture plays when the item is what is playing (or nothing else is chosen yet); otherwise its image.
  const itemFamily =
    item instanceof ChannelTile ? item.ch.family
    : item instanceof MatchTile ? (item.m.onAir() ? item.m.best.channel.family : null)
    : item instanceof ProgrammeTile ? (item.a.start <= now && item.a.stop > now ? item.ch?.family ?? null : null)
    : current?.family ?? null
  const showVideo = playing && itemFamily != null && itemFamily === current?.family && replay == null
  const image = item instanceof ChannelTile ? item.now?.image ?? c.liveArt.fight(item.now) : item instanceof ProgrammeTile ? item.art?.backdrop ?? item.a.image ?? c.liveArt.fight(item.a) : null
  // Not before the channel has played: until then the surface holds the last frame of the one before.
  const video = playing && showVideo && !buffering && started

  const heroMatch = useMatchOf(item)
  // A match has no picture of its own: its clubs' colours and crests. A tournament may have the guide's.
  const shown = item instanceof MatchTile ? item.m : image == null ? heroMatch : null
  const backdrop = { key: shown != null ? 'sport/' + shown.event.id : image ?? '', match: shown, image }
  const heroRepeat = repeatOfIn(useContext(LocalRepeats), item, current?.family ?? null)
  // On now by the guide, but already over.
  const heroOn = item instanceof ChannelTile ? item.now : item instanceof ProgrammeTile ? item.a : programmes[0] ?? null
  const finished = useFinished(itemFamily, heroOn?.start, heroOn?.stop)
  const over = item instanceof MatchTile || heroOn == null || heroOn.start > now || heroOn.stop <= now ? null : finished
  let text: ReactNode
  if (item instanceof MatchTile) text = <MatchHero m={item.m} />
  else if (heroRepeat != null) text = <RepeatHero r={heroRepeat} a={item instanceof ChannelTile ? item.now : item instanceof ProgrammeTile ? item.a : null} />
  else if (heroMatch != null) text = <MatchHero m={heroMatch} over={over} />
  else {
    let ch: LiveChannel | null
    let a: Airing | null
    if (item instanceof ChannelTile) {
      ch = item.ch
      a = item.now
    } else if (item instanceof ProgrammeTile) {
      ch = item.ch
      a = item.a
    } else {
      ch = current
      a = programmes.length > 0 && current != null ? on(programmes[0], current) : null
    }
    const live = a != null && a.start <= now && a.stop > now
    const eyebrow = [ch?.name ?? a?.channelName ?? null, a != null ? dayTime(a.start) + ' – ' + hm(a.stop) : null].filter((x): x is string => x != null).join(' · ')
    const art = item instanceof ProgrammeTile ? item.art : null
    const f = a != null ? Math.min(1, Math.max(0, (now - a.start) / Math.max(a.stop - a.start, 1))) : 0
    const plot = a?.description ?? art?.plot ?? null
    text = (
      <>
        <div className={css.eyebrowRow}>
          {live ? over != null ? <Tag text={t('race_done')} className={css.gapRight8} /> : <LiveBadge className={css.gapRight8} /> : null}
          <span className={'text-labelSmall ' + css.eyebrow}>{eyebrow.toUpperCase()}</span>
        </div>
        <Lines max={2} className={'text-displayMedium wrap ' + css.heroTitle}>{a?.title ?? ch?.name ?? ''}</Lines>
        <MetaLine
          parts={[
            a?.episode, a?.subtitle, a?.categories != null ? take(a.categories.split('|'), 2).join(', ') : null, a?.year != null ? String(a.year) : null,
            art != null && art.rating > 0 ? format(Texts.language, '★ %.1f', [art.rating]) : null,
          ]}
        />
        {live && over != null ? (
          <MetaLine parts={[nextLine(over)]} />
        ) : live && a != null ? (
          <div className={css.heroProgress}>
            <div className={css.heroProgressFill} style={{ width: f * 100 + '%' }} />
          </div>
        ) : null}
        {/* Fewer lines when the title takes two: what does not fit ends in …, never under the rows. */}
        {plot != null ? <RoomLines max={compact ? 2 : 3} style="bodyLarge" className={css.soft}>{plot}</RoomLines> : null}
      </>
    )
  }

  const fades = (fadeEnd: number) =>
    pictureFades(
      PICTURE_W,
      PICTURE_H,
      [[1 - PICTURE_W, Ink.Bg], [0.62, alpha(Ink.Bg, 0.35)], [1, alpha(Ink.Bg, 0)]],
      [[0, alpha(Ink.Bg, 0.55)], [fadeEnd * 0.26, alpha(Ink.Bg, 0)], [fadeEnd * 0.65, alpha(Ink.Bg, 0)], [fadeEnd, Ink.Bg]],
    )
  // [room]: the height above the rows; the text stays inside it (a long title and description ran into the first row).
  const room = 540 * (1 - (compact ? 0.585 : 0.485))
  const top = compact ? 26 : 84
  return (
    <div className={css.hero} data-testid="live-hero">
      <div className={css.picture}>
        {/* The live picture on its own surface, under the page; the still picture lies over it and fades away
            once the channel plays. Nothing else covers the screen in full: every full-screen layer is drawn
            again for every frame of video, and a TV's graphics chip has little to spare. */}
        {playing ? <LiveSurface key={p.bind} className={css.fill} /> : null}
        <div className={css.fill + ' ' + css.still + (video ? ' ' + css.stillOff : '') + (playing ? ' ' + css.bg : '')} data-testid="live-still">
          <Crossfade targetState={backdrop} stateKey={(b) => b.key} ms={350} className={css.fill}>
            {(b) =>
              b.match != null ? <SportWide event={b.match.event} picture={b.match.picture} />
              : b.image != null ? <GuideImage url={b.image} wide width={1280} className={css.fill} />
              : <div className={css.fill + ' ' + css.surface} />
            }
          </Crossfade>
        </div>
      </div>
      {/* The picture fades into the page: to the left, and to the top and bottom. Only over the picture;
          elsewhere the page is plain background already. (In Kotlin inside the picture's box; here next to
          it, so that the fades can reach two pixels past its edge: see pictureFades.) */}
      <div className={css.normalFade + (compact ? ' ' + css.off : '')} style={fades(0.665)} />
      <div className={css.compactFade + (compact ? ' ' + css.on : '')} style={fades(0.52)} />
      <div className={css.heroText} style={{ top: px(top), maxHeight: px(Math.max(room - top - 14, 0)) }} data-testid="live-hero-text">
        {text}
      </div>
    </div>
  )
}

/**
 * The heights of a text style's lines, in px, as Android draws them (textBox() in scripts/gen/theme.mjs):
 * the first line, then the step to each next one.
 */
const LINE_BOX = { bodyLarge: [39, 44], bodyMedium: [36, 36] } as const

/**
 * A text of the hero that takes the room left above the rows (Kotlin `maxLines = n, overflow = Ellipsis,
 * Modifier.weight(1f, fill = false)` in the hero's Column with heightIn(max)). Compose then shows only the
 * lines that fit that height, the last one ending in …; here the room is what the hero box has left under
 * the texts before this one.
 */
function RoomLines(p: { max: number; style: keyof typeof LINE_BOX; className: string; children: string }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(p.max)
  useLayoutEffect(() => {
    const el = ref.current
    const box = el?.parentElement
    if (el == null || box == null) return
    const limit = parseFloat(box.style.maxHeight)
    if (!(limit > 0)) return
    const [first, step] = LINE_BOX[p.style]
    const room = limit - el.offsetTop
    const n = Math.min(p.max, Math.max(1, Math.floor((room - first) / step) + 1))
    if (n !== fit) setFit(n)
  })
  return (
    <div ref={ref} className={css.plot}>
      <Lines max={fit} className={'text-' + p.style + ' wrap ' + p.className}>{p.children}</Lines>
    </div>
  )
}

/** A match shown again: the clubs and when it was played, without the score, so it is not given away. */
function RepeatHero(p: { r: LiveSport.Repeat; a: Airing | null }): JSX.Element {
  const { r, a } = p
  const e = r.event
  const now = Date.now()
  const f = Math.min(1, Math.max(0, (now - r.start) / Math.max(r.stop - r.start, 1)))
  return (
    <>
      <div className={css.eyebrowRow}>
        <Tag text={t('repeat').toUpperCase()} className={css.gapRight8} />
        <span className={'text-labelSmall ' + css.eyebrow}>{[e.leagueName, r.channel.name, dayTime(r.start) + ' – ' + hm(r.stop)].join(' · ').toUpperCase()}</span>
      </div>
      {e.home != null && e.away != null ? (
        <>
          <div className={css.crestRow}>
            <Crest url={e.home.logo} size={56} />
            <span className={'text-displayMedium ' + css.soft + ' ' + css.crestGap}>–</span>
            <Crest url={e.away.logo} size={56} />
          </div>
          <div className={'text-headlineMedium ' + css.text + ' ' + css.oneLine}>{e.home.name + ' – ' + e.away.name}</div>
        </>
      ) : null}
      <MetaLine parts={[t('played_on', dayTime(e.start))]} />
      {r.start <= now && r.stop > now ? (
        <div className={css.heroProgress}>
          <div className={css.heroProgressFill} style={{ width: f * 100 + '%' }} />
        </div>
      ) : null}
      {a?.description != null ? <Lines max={2} className={'text-bodyLarge ' + css.soft}>{a.description}</Lines> : null}
    </>
  )
}

function MatchHero(p: { m: LiveSport.Match; over?: LiveSport.Finished | null }): JSX.Element {
  const { m } = p
  const e = m.event
  const c = useContainer()
  const home = e.home
  const away = e.away
  const shown = useScoreShown(e)
  // Who scored, once there are goals: looked up again when the score changes.
  const wantsGoals = shown && e.sport === Sport.SOCCER && home != null && away != null && e.state !== EventState.PRE && (home.score ?? 0) + (away.score ?? 0) > 0
  const goals = useProduce<Goal[]>([], async () => (wantsGoals ? (await c.sport.stats(m))?.goals ?? [] : []), [e.id, home?.score, away?.score, shown])
  const meta = [
    e.state === EventState.LIVE ? null : e.state === EventState.PRE ? dayTime(e.start) : t('match_done'),
    m.versions.length > 1 && !m.unsure ? t('live_versions', m.versions.length) : null,
    p.over != null ? nextLine(p.over) : null,
  ].filter((x): x is string => x != null)
  // Who meets now or next, and how far the tournament is; never a result.
  const featured = e.tournament?.featured(Date.now()) ?? null
  const bout = featured != null && featured.sides.length === 2 ? featured : null
  const about = bout != null ? [bout.group, bout.stage !== Stage.CARD ? stageName(bout) : null, e.tournament?.place ?? null].filter((x): x is string => x != null) : []
  const top = e.f1 != null && shown ? e.f1.top : []
  return (
    <>
      {/* The minute goes with LIVE at the top ("LIVE 44' · EREDIVISIE · ESPN"): one line fewer, so a match with
          scorers still fits the space above the rows. */}
      <div className={css.eyebrowRow}>
        {e.state === EventState.LIVE ? <LiveBadge className={css.gapRight8} /> : null}
        <span className={'text-labelSmall ' + css.eyebrow}>
          {[e.state === EventState.LIVE && e.clock.trim() !== '' ? e.clock : null, sportLabel(e), m.unsure ? t('channel_unsure') : m.best.name]
            .filter((x): x is string => x != null)
            .join(' · ')
            .toUpperCase()}
        </span>
      </div>
      {home != null && away != null ? (
        <>
          <ClubLine team={home} score={e.state === EventState.PRE ? null : shown ? String(home.score ?? 0) : '–'} goals={goals.filter((g) => g.home)} />
          <ClubLine team={away} score={e.state === EventState.PRE ? null : shown ? String(away.score ?? 0) : '–'} goals={goals.filter((g) => !g.home)} />
        </>
      ) : (
        <>
          <Lines max={2} className={'text-displayMedium wrap ' + css.text}>{e.title}</Lines>
          {bout != null ? (
            <>
              <div className={css.meets}>
                {bout.sides.map((side, i) => (
                  <Fragment key={i}>
                    {i === 1 ? <span className={'text-headlineMedium ' + css.muted + ' ' + css.meet}>–</span> : null}
                    {side.flag != null ? (
                      <span className={css.flag + ' ' + css.meet}>
                        <Image src={side.flag} alt={side.country ?? ''} scale="crop" className={css.fill} />
                      </span>
                    ) : null}
                    <span className={'text-headlineMedium ' + css.text + ' ' + css.oneLine + ' ' + css.meet}>{side.name}</span>
                  </Fragment>
                ))}
              </div>
              {about.length > 0 ? <MetaLine parts={about} /> : null}
            </>
          ) : null}
          {top.length > 0 ? (
            <div className={css.podium}>
              {top.map((d) => (
                <div key={d.position} className={css.podiumDriver}>
                  <span className={css.podiumPhoto}>
                    <DriverPhoto url={RaceBoard.photo(d.name)} className={css.podiumPicture} />
                  </span>
                  {/* "M. Verstappen" without the M: three of them fit beside each other. */}
                  <span className={'text-titleMedium ' + css.soft + ' ' + css.oneLine}>{d.position + '. ' + substringAfter(d.shortName, '. ')}</span>
                </div>
              ))}
            </div>
          ) : null}
        </>
      )}
      {meta.length > 0 ? <MetaLine parts={meta} /> : null}
      {m.unsure ? <RoomLines max={2} style="bodyMedium" className={css.muted}>{t('channel_unsure_long')}</RoomLines> : null}
      {/* The last line takes what room is left: what does not fit ends in …, never cut through under the rows. */}
      <RoomLines max={2} style="bodyLarge" className={css.soft}>
        {take(m.versions, 4)
          .map((v) => [v.name, languageName(v.language)].filter((x): x is string => x != null).join(' '))
          .join('  ·  ')}
      </RoomLines>
    </>
  )
}

/** A club on the scoreboard at the top: crest, name and goals, with who made them below. */
function ClubLine(p: { team: Team; score: string | null; goals: Goal[] }): JSX.Element {
  return (
    <div className={css.clubLine}>
      <Crest url={p.team.logo} size={40} />
      <div className={css.clubNames}>
        <div className={'text-headlineMedium ' + css.text + ' ' + css.oneLine}>{p.team.name}</div>
        {p.goals.length > 0 ? <div className={'text-bodyMedium ' + css.soft + ' ' + css.oneLine}>{p.goals.map(goalText).join(', ')}</div> : null}
      </div>
      {p.score != null ? <span className={'text-displayMedium ' + css.text + ' ' + css.clubScore}>{p.score}</span> : null}
    </div>
  )
}

export function scoreLine(m: LiveSport.Match, shown: boolean): string {
  const e = m.event
  return e.state === EventState.PRE ? hm(e.start) : !shown ? '–' : (e.home?.score ?? 0) + ' – ' + (e.away?.score ?? 0)
}

/** Whether the score of [e] may be seen: always, unless scores are hidden and it was not asked for. */
export function useScoreShown(e: SportEvent | null): boolean {
  const hide = useFlow(Scores.hide)
  const shown = useFlow(Scores.shown)
  return e !== null && Scores.visible(e, hide, shown)
}

/** [languageName] without its brackets: "Dutch". */
export function languageOnly(code: string): string {
  return languageName(code)?.replace(/^[()]+|[()]+$/g, '') ?? code
}

/** What is spoken on a version of a channel: "Dutch", "Dutch, English". */
export function languageNames(v: { languages: readonly string[] }): string {
  return v.languages.map(languageOnly).join(', ')
}

/** "(Nederlands)", "(English)": the language a version is commentated in, in the viewer's own words. */
export function languageName(code: string | null): string | null {
  if (code == null) return null
  const parts = code.split(/[-_]/)
  const base = parts[0].toLowerCase()
  const country = parts.length > 1 && /^[A-Za-z]{2}$/.test(parts[1]) ? parts[1].toUpperCase() : ''
  let name: string | null = null
  const Display = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => { of(c: string): string | undefined } }).DisplayNames
  if (Display) {
    try {
      const n = new Display([Texts.language], { type: 'language' }).of(base)
      if (n && n !== base) name = n
    } catch (_e) {
      // An unknown code: the own name below.
    }
  }
  // Old TVs have no Intl.DisplayNames: the language's own name.
  if (name == null) for (const [cd, english, own] of LOCALES) if (cd === base) { name = Texts.language === 'en' ? english : own; break }
  if (name == null) name = base
  return '(' + name.charAt(0).toUpperCase() + name.slice(1) + (country !== '' ? ' ' + country : '') + ')'
}

function Crest(p: { url: string | null | undefined; size: number }): JSX.Element {
  const style = { width: px(p.size), height: px(p.size), flexShrink: 0 }
  if (p.url != null) return <Image src={p.url} scale="fit" style={style} />
  return <div style={style} />
}

/** The picture [item]'s tile shows, into memory: asked for exactly as [FilmPoster] and [LiveTile] ask for it. */
function warmTile(row: LiveRowData, item: LiveItem): void {
  if (row.posters && item instanceof ProgrammeTile) {
    const poster = item.art?.poster
    if (poster != null) Warm.picture(poster)
    else GuideImages.warm(item.a.image, false, 480)
  } else if (item instanceof ChannelTile) GuideImages.warm(item.now?.image, true, 640)
  else if (item instanceof ProgrammeTile) GuideImages.warm(item.a.image, true, 640)
  else if (item instanceof MatchTile) GuideImages.warm(item.m.picture, true, 640)
}

interface RowHandlers {
  onFocus: (row: LiveRowData, item: LiveItem) => void
  onClick: (item: LiveItem) => void
  onLongClick: (item: LiveItem) => void
}

const LiveRow = memo(function LiveRow(p: {
  row: LiveRowData
  playing: string | null
  favorites: ReadonlySet<string>
  firstFocus: FocusRequester | null
  restoreKey: string | null
  restore: FocusRequester
  handlers: RowHandlers
}): JSX.Element {
  const { row, restoreKey } = p
  const inner = useFocusRequester()
  const rowState = rememberAheadListState(0, 0)
  // A tile to go back to that is out of sight: scrolled to first, so it is there to take the focus.
  useEffect(() => {
    if (restoreKey == null) return
    const i = row.items.findIndex((it) => it.key === restoreKey)
    if (i >= 0 && !p.restore.nodes.some((n) => n.attached)) void rowState.scrollToItem(i)
  }, [restoreKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // Kotlin: focusRestorer(inner).focusGroup() on the LazyRow. Coming into the row always lands on its first
  // tile, as on Android (kit: focusRestorerAroundList).
  // Back from a panel: straight to the tile it was opened from, not by way of the first.
  const entry = restoreKey != null ? p.restore : inner
  const focus = useMemo<FocusProps>(() => focusRestorerAroundList(entry), [entry])
  const n = row.items.length
  // Nothing under the slim buttons: the row's own space is inside the list, which cuts off what sticks out (the ring).
  const slim = row.id === 'browse'
  const render = (i: number) => {
    const it = row.items[i]
    const reqs: FocusRequester[] = []
    if (i === 0) reqs.push(inner)
    if (i === 0 && p.firstFocus) reqs.push(p.firstFocus)
    if (it.key === restoreKey) reqs.push(p.restore)
    const f: FocusProps = { requester: reqs, left: i === 0 ? Cancel : undefined, right: i === n - 1 ? Cancel : undefined }
    const h = p.handlers
    if (row.posters && it instanceof ProgrammeTile) {
      return <FilmPoster item={it} focus={f} onFocus={() => h.onFocus(row, it)} onClick={() => h.onClick(it)} onLongClick={() => h.onLongClick(it)} />
    }
    if (it instanceof ShortcutTile) return <Shortcut item={it} focus={f} onFocus={() => h.onFocus(row, it)} onClick={() => h.onClick(it)} />
    return (
      <LiveTile
        item={it}
        playing={it instanceof ChannelTile && it.ch.family === p.playing}
        favorite={it instanceof ChannelTile && p.favorites.has(it.ch.family)}
        focus={f}
        onFocus={() => h.onFocus(row, it)}
        onClick={() => h.onClick(it)}
        onLongClick={() => h.onLongClick(it)}
      />
    )
  }
  return (
    <div className={css.row} style={slim ? { paddingBottom: 0 } : undefined} data-testid={'live-row-' + row.id} data-row={row.id}>
      <div className={css.rowTitle}>
        <span className={'text-titleLarge ' + css.rowTitleText}>{row.title}</span>
      </div>
      <LazyRow
        state={rowState}
        count={n}
        itemKey={(i) => row.items[i].key}
        itemSize={slim ? SLIM_W : row.posters ? POSTER_W : WIDE_W}
        spacing={16}
        contentPadding={{ start: EDGE, end: EDGE, top: ROW_PAD_TOP, bottom: slim ? ROW_PAD_BOTTOM : 0 }}
        focus={focus}
      >
        {render}
      </LazyRow>
    </div>
  )
})

/**
 * A film on TV as a poster, as on the film pages: when it is on written on it (NOW, 20:30, TOMORROW 21:00),
 * the channel and rating under it. Without a poster the guide's picture with the title on it stands in.
 */
function FilmPoster(p: { item: ProgrammeTile; focus: FocusProps; onFocus: () => void; onClick: () => void; onLongClick: () => void }): JSX.Element {
  const { item } = p
  const a = item.a
  const now = Date.now()
  const onAir = a.start <= now && a.stop > now
  const poster = item.art?.poster ?? null
  const whenText = onAir ? t('live_badge') : dayTime(a.start)
  return (
    <div className={css.posterColumn}>
      {/* The tile's own surface is its background (a second one under the picture was a whole tile drawn for nothing). */}
      <Tile onClick={p.onClick} onLongClick={p.onLongClick} onFocus={p.onFocus} scale={1} ring={false} focusedColor={Ink.Surface} focusRing={CORNER} focus={p.focus} className={css.posterTile} data={{ 'data-key': item.key }}>
        {poster != null ? (
          <Image src={poster} alt={a.title} scale="crop" className={css.fill} />
        ) : (
          <>
            <GuideImage url={a.image} wide={false} width={480} className={css.fill} contentDescription={a.title} />
            <div className={css.fill + ' ' + css.posterShade} />
            <Lines max={3} className={'text-titleSmall ' + css.posterTitle}>{a.title}</Lines>
          </>
        )}
        <TileEdge />
        <span className={'text-labelSmall ' + css.chip + (onAir ? ' ' + css.chipLive : '')}>{whenText.toUpperCase()}</span>
        {onAir ? <Progress a={a} /> : null}
      </Tile>
      <div className={'text-labelLarge ' + css.text + ' ' + css.oneLine + ' ' + css.pad8}>{item.ch?.name ?? a.channelName}</div>
      {item.art != null && item.art.rating > 0 ? <div className={'text-labelSmall ' + css.muted + ' ' + css.oneLine}>{format(Texts.language, '★ %.1f', [item.art.rating])}</div> : null}
    </div>
  )
}

/** The programme a tile is about: on now on its channel, or its own. */
function airingOf(item: LiveItem): Airing | null {
  return item instanceof ChannelTile ? item.now ?? null : item instanceof ProgrammeTile ? item.a : null
}

/** What a tile shows on now by the guide, when it is over already. */
export function useTileFinished(item: LiveItem): LiveSport.Finished | null {
  const a = airingOf(item)
  const now = Date.now()
  const family = item instanceof ChannelTile ? item.ch.family : item instanceof ProgrammeTile ? item.ch?.family : null
  const over = useFinished(family, a?.start, a?.stop)
  return a != null && a.start <= now && a.stop > now ? over : null
}

/** Whose tile it is, small in the corner of its picture: the channel's logo, or its name. */
function ChannelMark(p: { ch: LiveChannel }): JSX.Element {
  const { logo, name } = p.ch
  return (
    <div className={css.logoPill}>
      <LogoOr logo={logo} description={name} className={css.logoSmall} name={<span className={'text-labelLarge ' + css.text + ' ' + css.oneLine}>{name}</span>} />
    </div>
  )
}

/** A channel's logo, or [name] in its place: without one, and when its address is dead (many of a provider's are). */
function LogoOr(p: { logo: string | null | undefined; description: string; className: string; name: JSX.Element }): JSX.Element {
  const { logo } = p
  const [dead, setDead] = useState<string | null>(null)
  if (logo == null || logo.trim() === '' || dead === logo) return p.name
  return <Image src={logo} alt={p.description} scale="fit" className={p.className} onError={() => setDead(logo)} />
}

/** The channel's name in the middle of a tile, for want of its logo. */
function NameInTile(p: { name: string }): JSX.Element {
  return (
    <div className={css.logoNameBox}>
      <div className={'text-titleLarge lines ' + css.text + ' ' + css.logoName}>{p.name}</div>
    </div>
  )
}

/** What a shortcut is drawn with: its icon, its name and (not at the end of a row) a short line. */
export function shortcutOf(item: ShortcutTile): { sym: Sym; name: string; line: string | null } {
  if (item.sports) return { sym: 'Trophy', name: t('all_sports'), line: null }
  if (item.search) return { sym: 'Search', name: t('search_live_title'), line: t('search_shortcut_line') }
  if (item.stats) return { sym: 'Leaderboard', name: t('sport_stats'), line: t('sport_stats_shortcut_line') }
  if (item.clubs) return { sym: 'StarOutline', name: t('clubs'), line: t('clubs_shortcut_line') }
  if (item.guide) return { sym: 'Calendar', name: t('tv_guide'), line: t('guide_shortcut_line') }
  return { sym: 'List', name: t('all_channels'), line: t('channels_shortcut_line') }
}

/** What is on the tile of all sports, on the TV and on the phone. */
export function SportsFan({ item }: { item: ShortcutTile }): JSX.Element {
  return <Fan open name={t('all_sports')} line={item.count > 0 ? t('count_today', item.count) : null} look={sportsLook(item.kinds)} cards={item.kinds.map((k) => <SportCard key={k.name} kind={k} />)} />
}

/** A way into the guide, all channels, a search or your sports: a slim button with an icon, its name and a short line. All sports: the tile at the end of its row, with the sports of today. */
function Shortcut(p: { item: ShortcutTile; focus: FocusProps; onFocus: () => void; onClick: () => void }): JSX.Element {
  const { sym, name, line } = shortcutOf(p.item)
  const data = { 'data-key': p.item.key }
  if (line == null) {
    return (
      <Tile onClick={p.onClick} onFocus={p.onFocus} scale={1} ring={false} focusRing={CORNER} focus={p.focus} className={css.wideTile} data={data}>
        <SportsFan item={p.item} />
        <TileEdge />
      </Tile>
    )
  }
  return (
    <Tile onClick={p.onClick} onFocus={p.onFocus} scale={1} ring={false} color={CALM_TILE} focusedColor={CALM_TILE_HI} focusRing={CORNER} focus={p.focus} className={css.slim} data={data}>
      <div className={css.slimIn}>
        <SymIcon sym={sym} size={22} />
        <div className={css.slimText}>
          <div className={'text-titleMedium ' + css.text + ' ' + css.oneLine}>{name}</div>
          <div className={'text-bodyMedium ' + css.muted + ' ' + css.oneLine + ' ' + css.slimLine}>{line}</div>
        </div>
      </div>
    </Tile>
  )
}

function LiveTile(p: { item: Exclude<LiveItem, ShortcutTile>; playing: boolean; favorite: boolean; focus: FocusProps; onFocus: () => void; onClick: () => void; onLongClick: () => void }): JSX.Element {
  const { item } = p
  const c = useContainer()
  const now = Date.now()
  const matches = useContext(LocalMatches)
  const tileMatch = matchOfIn(matches, item)
  const repeats = useContext(LocalRepeats)
  const tileRepeat = item instanceof ChannelTile || item instanceof ProgrammeTile ? repeatOfIn(repeats, item, null) : null
  const alertsOn = useFlow(c.alerts.on)
  // Sport without a picture in the guide: the clubs or the drivers, or else the sport's own design.
  const on = airingOf(item)
  const over = useTileFinished(item)
  const bare = on != null && on.image == null ? on : null
  const event = bare != null || (item instanceof ChannelTile && item.now == null) ? tileMatch?.event ?? tileRepeat?.event ?? null : null
  const kind = useMemo(() => (event == null && bare != null ? sportOf(bare) : null), [bare, event])
  // A fight night has an official picture of its own.
  const artVersion = useFlow(c.liveArt.version)
  const fight = useMemo(() => (event == null ? c.liveArt.fight(bare) : null), [bare, event, artVersion]) // eslint-disable-line react-hooks/exhaustive-deps
  const art =
    event != null ? <SportArt event={event} picture={tileMatch?.picture} />
    : kind != null ? (
      <>
        <KindArt kind={kind} />
        {/* Over the sport's own design, which stays when the picture does not come. */}
        {fight != null ? (
          <>
            <GuideImage url={fight} wide width={640} className={css.fill} contentDescription={bare?.title} />
            <div className={css.fill + ' ' + css.channelShade} />
          </>
        ) : null}
      </>
    ) : null
  let content: ReactNode = null
  if (item instanceof ChannelTile) {
    // What is on now, as the guide pictures it: the tile shows the programme, the channel is a
    // small mark in the corner. A live picture per tile cannot be had: a provider line plays
    // one stream at a time. Without a guide picture the logo stands in, large.
    const still = item.now?.image ?? null
    content = (
      <>
        {still != null ? (
          <>
            <GuideImage url={still} wide width={640} className={css.fill} contentDescription={item.now?.title} />
            <div className={css.fill + ' ' + css.channelShade} />
            <ChannelMark ch={item.ch} />
          </>
        ) : art != null ? (
          <>
            {art}
            <ChannelMark ch={item.ch} />
          </>
        ) : (
          <>
            <div className={css.fill + ' ' + css.plainShade} />
            <LogoOr logo={item.ch.logo} description={item.ch.name} className={css.logoLarge} name={<NameInTile name={item.ch.name} />} />
          </>
        )}
        {p.playing ? (
          <LiveBadge className={css.topEnd} />
        ) : p.favorite ? (
          <span className={css.star}>
            <SymIcon sym="Star" filled size={18} />
          </span>
        ) : null}
        <TileEdge />
        {item.now != null && over == null ? <Progress a={item.now} /> : null}
        {tileMatch != null && event != null ? <SportScore m={tileMatch} clock raised /> : tileMatch != null ? (
          <div className={css.bandAt}>
            <MatchBand m={tileMatch} />
          </div>
        ) : null}
      </>
    )
  } else if (item instanceof ProgrammeTile) {
    const a = item.a
    const img = a.image
    const logo = a.logo != null && a.logo.trim() !== '' ? a.logo : null
    const live = a.start <= now && a.stop > now
    content = (
      <>
        {img != null ? (
          <GuideImage url={img} wide width={640} className={css.fill} contentDescription={a.title} />
        ) : art != null ? (
          art
        ) : (
          <LogoOr logo={a.logo} description={a.channelName} className={css.logoMid} name={<NameInTile name={a.channelName} />} />
        )}
        <div className={css.topStart}>{over != null ? <OverTag text={t('race_done')} /> : live ? <LiveBadge /> : item.missed ? <OverTag text={t('watch_back')} /> : <OverTag text={dayTime(a.start)} />}</div>
        {(img != null || art != null) && logo != null ? <Image src={logo} scale="fit" className={css.logoCorner} /> : null}
        <TileEdge />
        {live && over == null ? <Progress a={a} /> : null}
        {tileMatch != null && event != null ? <SportScore m={tileMatch} clock raised /> : tileMatch != null ? (
          <div className={css.bandAt}>
            <MatchBand m={tileMatch} />
          </div>
        ) : null}
      </>
    )
  } else {
    const e = item.m.event
    // Alerts on for this match: a bell in the corner.
    const bell = MatchAlerts.keysOf(item.m).some((k) => alertsOn.has(k))
    content = (
      <>
        <SportArt event={e} picture={item.m.picture} />
        <TileEdge />
        <SportScore m={item.m} clock={false} raised={false} />
        <div className={css.topStart + ' ' + css.tagRow}>
          {e.state === EventState.LIVE ? (
            <>
              <LiveBadge />
              {e.clock.trim() !== '' ? <Tag text={e.clock} className={css.gapLeft6} /> : null}
            </>
          ) : item.m.picture == null ? (
            <Tag text={sportLabel(e)} />
          ) : null /* Its picture says it already. */}
        </div>
        {bell ? (
          <span className={css.bell}>
            <SymIcon sym="Notifications" filled size={20} />
          </span>
        ) : null}
      </>
    )
  }

  const { title, line } = tileText(item, tileMatch, tileRepeat, over)

  return (
    <div className={css.wideColumn}>
      <Tile onClick={p.onClick} onLongClick={p.onLongClick} onFocus={p.onFocus} scale={1} ring={false} focusedColor={Ink.Surface} focusRing={CORNER} focus={p.focus} className={css.wideTile} data={{ 'data-key': item.key }}>
        {content}
      </Tile>
      <div className={'text-titleMedium wrap ' + css.text + ' ' + css.oneLine + ' ' + css.pad10}>{title}</div>
      {line != null && line.trim() !== '' ? <div className={'text-bodyMedium wrap ' + css.muted + ' ' + css.oneLine}>{line}</div> : null}
    </div>
  )
}

/** The title under a tile and the line under that; [match] and [repeat]: the match behind the tile (matchOfIn, repeatOfIn). */
export function tileText(item: Exclude<LiveItem, ShortcutTile>, match: LiveSport.Match | null, repeat: LiveSport.Repeat | null, over: LiveSport.Finished | null = null): { title: string; line: string | null } {
  if (over != null) {
    // Over before the guide says so: what comes next takes the place of the league or the programme.
    const { title } = tileText(item, match, repeat)
    const name = item instanceof ChannelTile ? item.ch.name : item instanceof ProgrammeTile ? item.ch?.name ?? null : null
    return { title, line: [name !== title ? name : null, item instanceof ChannelTile ? t('race_done') : null, nextLine(over)].filter((x): x is string => x != null).join(' · ') }
  }
  if (repeat != null && match == null) return { title: repeat.event.title, line: [repeat.channel.name, t('repeat')].join(' · ') }
  if (match != null && match.event.home != null) {
    const name = item instanceof ChannelTile ? item.ch.name : item instanceof ProgrammeTile ? item.ch?.name ?? item.a.channelName : null
    return { title: match.event.title, line: [name, match.event.leagueName].filter((x): x is string => x != null).join(' · ') }
  }
  if (item instanceof ChannelTile) return { title: item.ch.name, line: item.now?.title ?? null }
  if (item instanceof ProgrammeTile) {
    return { title: item.a.title, line: [item.ch?.name ?? item.a.channelName, item.a.episode ?? item.a.subtitle].filter((x): x is string => x != null).join(' · ') }
  }
  const again = item.m.over ? item.m.again : null
  // Who meets, when the tile shows the tournament's picture instead of their names.
  const pair = item.m.picture != null ? item.m.event.tournament?.pair(Date.now()) ?? null : null
  const line = (
    again != null
      ? [again.name, t('row_watch_again')]
      : item.m.unsure
        ? [take(item.m.versions, 3).map((it) => it.name).join(' / ') + '?']
        : [item.m.best.name, item.m.versions.length > 1 ? t('live_versions', item.m.versions.length) : null].filter((x): x is string => x != null)
  ).join(' · ')
  return { title: item.m.event.title, line: pair != null ? pair + ' · ' + line : line }
}

function Progress(p: { a: Airing }): JSX.Element {
  return <TileProgress f={(Date.now() - p.a.start) / Math.max(p.a.stop - p.a.start, 1)} />
}

/** One match on several channels: which one to watch, the viewer's own language first. */
export function MatchVersions(p: { m: LiveSport.Match; onDone: () => void; onPick: (v: LiveSport.Version) => void }): JSX.Element {
  const { m } = p
  const first = useFocusRequester()
  const lines: JSX.Element[] = []
  // The guide names only the league: say so, and that it may be on none of these.
  if (m.unsure) lines.push(panelNote(t('channel_unsure_long')))
  m.versions.forEach((v, i) => {
    lines.push(
      <ChoiceRow
        key={'v/' + v.channel.family}
        text={v.name}
        selected={false}
        onClick={() => p.onPick(v)}
        focus={i === 0 ? { requester: first } : undefined}
        icon="PlayArrow"
        opens
        detail={[v.switching ? t('switching_show') : null, languageName(v.language)?.replace(/^\(|\)$/g, '') ?? null, hm(v.start) + ' – ' + hm(v.stop)]
          .filter((x): x is string => x != null)
          .join(' · ')}
      />,
    )
  })
  const visible = useScoreShown(m.event)
  const { home, away } = m.event
  const header = home !== null && away !== null ? <ClubsHeader one={home} two={away} large={startOrScore(m.event, visible)} line={sportLabel(m.event)} /> : null
  // A side panel as the others: the remote stays in it, and a long list scrolls.
  return (
    <SidePanel title={m.event.title} onDone={p.onDone} subtitle={sportLabel(m.event)} first={first} header={header}>
      {lines}
    </SidePanel>
  )
}

/** What holding OK on a tile of the Live TV page offers (holding a tile on the phone). */
export class Act {
  /** [opens]: it goes on to a panel of its own; on, it says so. */
  constructor(readonly label: string, readonly icon: Sym, readonly on: boolean, readonly run: () => void, readonly opens: boolean = false) {}
  /** It switches something (shows a tick while on), rather than going somewhere. */
  get switches(): boolean {
    return !this.opens && this.icon !== 'PlayArrow' && this.icon !== 'Replay' && this.icon !== 'Info' && this.icon !== 'Leaderboard'
  }
}

/** Where the lines of a tile's menu go; [done] closes the menu. */
export interface TileMenuTo {
  done: () => void
  watch: (ch: LiveChannel) => void
  replay: (ch: LiveChannel, start: number) => void
  page: (ch: LiveChannel, a: Airing) => void
  versions: (m: LiveSport.Match) => void
  /** The line-ups and numbers of a match; without it the menu does not offer them. */
  stats?: (m: LiveSport.Match) => void
}

/** The menu of a tile: its title, a line under it, and what can be done; null for a tile without a channel. */
export interface TileMenu {
  readonly ch: LiveChannel
  readonly title: string
  readonly subtitle: string | null
  readonly acts: Act[]
  /** What it is about, for the picture at the top: what is on, and the match. */
  readonly airing: Airing | null
  readonly match: LiveSport.Match | null
}

/**
 * Everything that can be done with a tile without opening its page first: watch it, alerts for a match, a
 * reminder, Watch later, follow the show, the channel as a favourite. Needs LocalMatches around it.
 */
export function useTileMenu(item: LiveItem, favorites: ReadonlySet<string>, to: TileMenuTo): TileMenu | null {
  const c = useContainer()
  const scope = useScope()
  const now = useConst(() => Date.now())
  const version = useFlow(c.liveLibrary.version)
  const alertsOn = useFlow(c.alerts.on)
  const follows = useFlow(c.follows.mine)
  const hideScores = useFlow(Scores.hide)
  const scoresShown = useFlow(Scores.shown)
  const saved = useProduce<LiveSavedEntity[]>([], () => c.liveLibrary.savedNow(), [version])
  const reminders = useProduce<ReminderEntity[]>([], () => c.liveLibrary.reminded(), [version])
  const match = useMatchOf(item) ?? (item instanceof MatchTile ? item.m : null)
  const repeats = useContext(LocalRepeats)
  // A programme: the airing, its channel. A match tile stands for its best airing.
  let ch: LiveChannel | null = null
  let a: Airing | null = null
  if (item instanceof ChannelTile) {
    ch = item.ch
    a = item.now
  } else if (item instanceof ProgrammeTile) {
    ch = item.ch
    a = item.a
  } else if (item instanceof MatchTile) {
    ch = item.m.best.channel
    a = sportAiring(item.m.best, item.m)
  }
  const mayBeLive =
    a != null && a.stop > now && match == null && GuideGenre.any(a.genres, GuideGenre.SPORT) && repeatOfIn(repeats, item, null) == null &&
    MatchFinder.mayBeLive(a.title, a.subtitle, a.categories, a.start, a.stop)
  const airing = a
  const firstTime = useProduce(false, async () => mayBeLive && airing != null && !((await orNull(() => c.sport.shownBefore(airing))) ?? false), [mayBeLive, item])
  if (ch == null) return null
  const chan = ch
  const go = (f: () => void) => () => {
    to.done()
    f()
  }
  const bg = (f: () => Promise<unknown>) => () => {
    scope.launch(async () => {
      await f()
    })
  }
  const onAir = a != null && a.start <= now && a.stop > now
  const aired = a != null && a.stop <= now
  const title = item instanceof ChannelTile ? chan.name : item instanceof MatchTile ? item.m.event.title : a?.title ?? chan.name
  const subtitle =
    item instanceof ChannelTile ? (a != null ? a.title + ' · ' + hm(a.start) + ' – ' + hm(a.stop) : null)
    : item instanceof MatchTile ? [item.m.event.leagueName, chan.name, hm(item.m.event.start)].filter((it) => it.trim() !== '').join(' · ')
    : a != null ? chan.name + ' · ' + hm(a.start) + ' – ' + hm(a.stop) : null
  // Alerts: a match on the scoreboard that is not over; else a sport programme still to come that can be the match
  // itself (or a race), not one shown again, found on the scoreboard on its day.
  let alert: [string, number, SportEvent | null] | null = null
  if (match != null && match.event.state !== EventState.DONE) alert = [MatchAlerts.key(match.event), MatchAlerts.until(match.event), match.event]
  else if (firstTime && a != null) alert = [MatchAlerts.key(chan.family, a.start), a.stop + 3 * 3_600_000, null]
  const again = item instanceof MatchTile && item.m.over ? item.m.again : null

  const acts: Act[] = []
  if (again != null) acts.push(new Act(t('watch_from_start'), 'Replay', false, go(() => to.replay(again.channel, again.start))))
  else if (item instanceof MatchTile && item.m.onAir(now) && (item.m.versions.length > 1 || item.m.unsure)) acts.push(new Act(t('watch'), 'PlayArrow', false, go(() => to.versions(item.m))))
  else if (item instanceof ChannelTile || onAir) acts.push(new Act(t('watch'), 'PlayArrow', false, go(() => to.watch(chan))))
  if (a != null && !(item instanceof MatchTile) && chan.archive && (aired || onAir)) {
    const start = a.start
    acts.push(new Act(t('watch_from_start'), 'Replay', false, go(() => to.replay(chan, start))))
  }
  if (alert != null && (match == null || !c.alerts.followed(match.event, follows))) {
    const [key, until, event] = alert
    const name = [event?.title ?? a?.title ?? null, chan.name, (event?.start ?? a?.start) != null ? hm((event?.start ?? a?.start)!) : null].filter((x): x is string => x != null).join(' · ')
    acts.push(new Act(t('alerts_for_match'), 'Notifications', alertsOn.has(key), bg(async () => {
      // On at once, and the panel with what to tell and how in place of this one.
      await AlertPanel.start(c, { key, until, event, name, kind: SportTile.kindOf(a?.categories != null ? a.categories.split('|') : [], a?.title ?? null) })
      to.done()
    }), true))
  }
  if (match != null) {
    // Its clubs: their matches first from now on. Alerts for all of them are a switch of their own, in the panel.
    for (const [key, team] of Follows.clubs(match.event)) {
      const short = team.shortName.trim() !== '' ? team.shortName : team.name
      acts.push(new Act(t('follow_club', short), 'Star', follows.some((it) => it.key === key), bg(() => c.follows.toggle(key, team.name, team.logo))))
    }
    // The scores of all matches; with them hidden, the score of this one.
    const e = match.event
    acts.push(new Act(t('scores_hide'), 'VisibilityOff', hideScores, bg(async () => c.prefs.setHideScores(!hideScores))))
    if (hideScores && e.state !== EventState.PRE && !match.whole) acts.push(new Act(t('scores_show'), 'Trophy', scoresShown.has(e.id), () => Scores.toggle(e)))
  }
  if (a != null && !aired && !onAir) {
    const aa = a
    const isOn = reminders.some((it) => it.family === aa.family && it.start === aa.start)
    acts.push(new Act(t('remind_me'), 'Bedtime', isOn, bg(() => c.liveLibrary.toggleReminder(aa))))
  }
  if (a != null && !(item instanceof ChannelTile) && !GuideGenre.any(a.genres, GuideGenre.NEWS)) {
    const aa = a
    acts.push(new Act(t('later_add'), 'BookmarkAdd', c.liveLibrary.isLater(saved, aa), bg(() => c.liveLibrary.toggleLater(aa))))
    if (match == null) acts.push(new Act(t('follow'), 'Star', c.liveLibrary.isFollowed(saved, aa.title), bg(() => c.liveLibrary.toggleFollow(aa))))
  }
  const stats = to.stats
  if (stats && match != null && LiveSport.hasStats(match.event)) {
    const found = match
    acts.push(new Act(t('match_stats'), 'Leaderboard', false, go(() => stats(found))))
  }
  if (a != null) {
    const aa = a
    acts.push(new Act(t('about_programme'), 'Info', false, go(() => to.page(chan, aa))))
  }
  acts.push(new Act(t('favorite_channel'), 'LiveTv', favorites.has(chan.family), bg(() => c.library.toggleFavorite(chan.copies))))
  return { ch: chan, title, subtitle, acts, airing: a, match }
}

/**
 * The three of [acts] asked for most, as buttons: watch it (or an alert or reminder for what is still to come), what it
 * is, the channel as a favorite. The rest as lines.
 */
export function tileButtons(acts: readonly Act[]): { buttons: PanelButton[]; rest: Act[] } {
  const main = acts.find((it) => it.icon === 'PlayArrow' || it.icon === 'Replay') ?? acts.find((it) => it.icon === 'Notifications' || it.icon === 'Bedtime')
  const about = acts.find((it) => it.icon === 'Info')
  const star = acts[acts.length - 1]!
  const buttons: PanelButton[] = []
  if (main) buttons.push({ label: main.icon === 'Notifications' ? t('alerts_short') : main.label, icon: main.icon, on: main.on, onClick: main.run })
  if (about) buttons.push({ label: t('info_short'), icon: about.icon, onClick: about.run })
  buttons.push({ label: t('favorite'), icon: 'Star', on: star.on, onClick: star.run })
  return { buttons, rest: acts.filter((it) => it !== main && it !== about && it !== star) }
}

/** What the guide has right after [a] on its channel. */
export function useAfter(a: Airing | null): ProgrammeEntity | null {
  const c = useContainer()
  return useProduce<ProgrammeEntity | null>(
    null,
    async () => {
      if (a === null) return null
      const n = (await orNull(() => c.db.channels().programmes(a.channelId, a.stop, 1)))?.[0]
      return n !== undefined && n.start >= a.stop - 60_000 && n.start < a.stop + 3_600_000 ? n : null
    },
    [a?.channelId, a?.stop],
  )
}

/**
 * Holding OK on a tile: everything that can be done with it, without opening its page first. Watch it,
 * alerts for a match, a reminder, Watch later, follow the show, the channel as a favourite. A line that
 * switches something stays in the panel, ticked or not, so a second OK undoes it.
 */
function LiveTileMenu(p: {
  item: LiveItem
  favorites: ReadonlySet<string>
  onDone: () => void
  onWatch: (ch: LiveChannel) => void
  onReplay: (ch: LiveChannel, start: number) => void
  onPage: (ch: LiveChannel, a: Airing) => void
  onVersions: (m: LiveSport.Match) => void
  onStats: (m: LiveSport.Match) => void
}): JSX.Element | null {
  const first = useFocusRequester()
  const onDone = useLatest(p.onDone)
  const menu = useTileMenu(p.item, p.favorites, { done: p.onDone, watch: p.onWatch, replay: p.onReplay, page: p.onPage, versions: p.onVersions, stats: p.onStats })
  useEffect(() => {
    if (menu == null) onDone.current()
  }, [menu == null]) // eslint-disable-line react-hooks/exhaustive-deps
  const a = menu?.airing ?? null
  const next = useAfter(a)
  const event = menu?.match?.event ?? null
  const visible = useScoreShown(event)
  if (menu == null) return null

  const { acts, ch } = menu
  const { buttons, rest } = tileButtons(acts)
  const item = p.item
  const image = item instanceof ChannelTile ? item.now?.image : item instanceof ProgrammeTile ? item.art?.backdrop ?? item.a.image : null
  const header =
    event !== null && event.home !== null && event.away !== null ? (
      <ClubsHeader one={event.home} two={event.away} large={startOrScore(event, visible)} line={ch.name} />
    ) : (
      <PictureHeader
        title={menu.title}
        subtitle={menu.subtitle}
        start={a?.start}
        stop={a?.stop}
        height={image ? 148 : 110}
        picture={
          image ? <GuideImage url={image} wide width={640} className={popup.fill} />
          : event !== null ? <SportPicture kind={SportTile.kindOfEvent(event)} />
          : ch.logo ? <LogoPicture url={ch.logo} />
          : null
        }
      />
    )
  const lines: JSX.Element[] = [<PanelButtons key="buttons" buttons={buttons} first={first} testId={() => 'menu-line'} />]
  rest.forEach((l, i) => {
    // A line that switches something shows a tick while it is on; one that goes somewhere, an arrow.
    const switches = l.switches
    lines.push(
      <ChoiceRow
        key={l.label + '/' + i}
        text={l.label}
        selected={false}
        onClick={l.run}
        icon={l.icon}
        iconOn={l.on}
        toggle={switches ? l.on : null}
        opens={!switches}
        value={l.opens && l.on ? t('on') : null}
        testId="menu-line"
      />,
    )
  })
  if (next !== null) lines.push(panelHeading(t('popup_after')), <AfterLine key="after" p={next} />)
  return (
    <SidePanel title={menu.title} onDone={p.onDone} subtitle={menu.subtitle} first={first} header={header}>
      {lines}
    </SidePanel>
  )
}

/** The share of the screen the big picture takes, from the top right: about 16:9, as the channels are. */
const PICTURE_W = 0.66
const PICTURE_H = 0.665

/**
 * The live picture: the TV's video layer under the page (VideoSurface). Fitted to its area; the area is all
 * but 16:9, so a channel fills it. Handed back to the player each time the page shows again (drawn anew with
 * another key), after the full screen had the picture.
 */
function LiveSurface(p: { className: string }): JSX.Element {
  const c = useContainer()
  return <VideoSurface engine={c.liveSession.player} mode="fit" className={p.className} testId="live-surface" />
}

/** A label on a picture (a time, "Watch back"): dark glass, so it reads on a light picture too. */
function OverTag(p: { text: string }): JSX.Element {
  return <span className={'text-labelLarge ' + css.overTag}>{p.text}</span>
}
