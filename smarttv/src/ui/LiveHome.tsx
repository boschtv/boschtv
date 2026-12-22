/**
 * ui/LiveHome.kt: the Live TV page. Like Home: the channel playing (or the picture of the programme the
 * remote is on) in the big picture at the top, rows of channels, programmes and matches below; the menu
 * on a held OK, the choice of channels for a match, and the programme page over it.
 */
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AppContainer } from '../App'
import { ChannelReach } from '../core/ChannelReach'
import { GuideGenre } from '../core/GuideGenre'
import { maskOr } from '../core/Kt'
import { Lang } from '../core/Text'
import type { Airing, ProgrammeEntity } from '../data/db/Entities'
import { Category, type LiveChannel, type Snapshot } from '../data/LiveChannels'
import { on } from '../data/LiveLibrary'
import type { LiveSavedEntity, ReminderEntity } from '../data/db/LiveUser'
import { LiveSport } from '../data/sport/LiveSport'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { EventState, Sport, type Goal, type SportEvent } from '../data/sport/Model'
import type { FilmArt } from '../data/Trends'
import { Crossfade } from '../kit/anim'
import { useLifecycle, useLifecycleEventEffect } from '../kit/activity'
import { compareBy, distinctBy, firstOrNull, mapNotNull, sortedBy, sortedWith, take, thenBy, thenByDescending } from '../kit/collections'
import { MutableStateFlow } from '../kit/flow'
import { useBackHandler } from '../kit/focus/back'
import { Cancel, FocusRequester, type FocusProps } from '../kit/focus/engine'
import { FocusGroup, focusRestorerAroundList, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useLatest, useLaunched, useProduce, useScope } from '../kit/hooks'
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
  ChoiceRow,
  CORNER,
  EDGE,
  MetaLine,
  pictureFades,
  POSTER_H,
  POSTER_W,
  rememberAheadListState,
  ROW_PAD_BOTTOM,
  ROW_PAD_TOP,
  ROW_TITLE_H,
  Tile,
  useContainer,
  WIDE_H,
  WIDE_W,
  WithPivot,
} from './Components'
import { GuideImage, GuideImages } from './GuideImage'
import { Warm } from './components/Cards'
import { LiveSearchPanel } from './LiveSearch'
import { goalText } from './MatchStats'
import { panelNote, SidePanel } from './Notifications'
import { ProgrammePage } from './ProgrammePage'
import { SymIcon, type Sym } from './Sym'
import { format, t, Texts } from './Texts'
import { Ink, alpha } from './Theme'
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

/** The way into the TV guide ([guide]), all channels, or ([search]) a search of live TV. */
export class ShortcutTile {
  constructor(readonly guide: boolean, readonly search: boolean = false) {}
  get key(): string {
    return this.search ? 's/search' : this.guide ? 's/guide' : 's/channels'
  }
}

/** [posters]: a row of films, shown as posters as on the film pages. */
export class LiveRowData {
  constructor(readonly id: string, readonly title: string, readonly items: LiveItem[], readonly posters: boolean = false) {}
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

/** The rows of the Live TV page, made fresh from the guide, what this profile watched and saved, and the sport. */
export async function buildRows(c: AppContainer, favorites: ReadonlySet<string>): Promise<LiveRowData[]> {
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
  const mainCats = new Set([Category.GENERAL.id, Category.REGIONAL.id, Category.SERIES.id])
  const mainChannels = sortedBy(
    ([] as LiveChannel[]).concat(...snap.groups.filter((it) => mainCats.has(it.id)).map((it) => it.channels)),
    (it) => it.number,
  )
  const onTv = mapNotNull(mainChannels, (ch) => {
    const a = onNow.get(ch.family)
    return a && !GuideGenre.any(a.genres, clean) ? new ProgrammeTile(a, ch) : null
  })
  if (onTv.length >= 3) rows.push(new LiveRowData('now/tv', t('now_on_tv'), take(onTv, 40)))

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

  // Sport on now (the matches are in their own row above), and what else is on, by kind.
  const nowList = Array.from(onNow.values()).filter((it) => !GuideGenre.any(it.genres, clean))
  const nowRow = (id: string, title: Parameters<typeof t>[0], mask: number) => {
    const list = take(nowList.filter((it) => GuideGenre.any(it.genres, mask) && !GuideGenre.any(it.genres, GuideGenre.FILM)), 30)
    if (list.length >= 3) rows.push(new LiveRowData(id, t(title), list.map((it) => prog(it))))
  }
  const sportMask = maskOr(maskOr(GuideGenre.SPORT, GuideGenre.FOOTBALL), GuideGenre.MOTORSPORT)
  nowRow('now/sport', 'now_sport', sportMask)
  nowRow('now/news', 'now_news', GuideGenre.NEWS)
  // From now to the end of tomorrow, in time order, each title once.
  const ahead = async (id: string, title: Parameters<typeof t>[0], mask: number, without: number, to: number = tomorrowOver) => {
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
  {
    const from = at(1, 6)
    const list = take(distinctBy((await dao.airings(from, tomorrowOver, sportMask, maskOr(clean, GuideGenre.NEWS), 300)).filter((it) => it.start >= from), (it) => lower(it.title)), 30)
    if (list.length >= 3) rows.push(new LiveRowData('tomorrow/sport', t('tomorrow_sport'), list.map((it) => prog(it))))
  }

  const favs = snap.all.filter((it) => favorites.has(it.family))
  if (favs.length > 0) rows.push(new LiveRowData('favorites', t('favorites'), favs.map(tile)))
  // Popular: what many people watch now. No service tells an app what is watched this minute, so: the
  // channels showing today's biggest matches while they are on, then the country's most watched channels
  // (yearly viewing shares) that have something on; for a country not on that list, its first channels.
  const homeLang = (await c.prefs.contentNow()).home
  const home = Lang.HOME.ordinal + '/'
  const events = mapNotNull(take(LiveRowsCache.sport.filter((it) => it.onAir(now) && !it.unsure), 3), (m) => firstOrNull(m.versions, (it) => it.start <= now && it.stop > now)?.channel)
  const reach = sortedBy(
    mapNotNull(
      snap.all.filter((it) => it.family.startsWith(home) && onNow.has(it.family)),
      (ch) => {
        const r = ChannelReach.rank(homeLang, substringAfter(ch.family, '/'))
        return r != null ? ([ch, r] as [LiveChannel, number]) : null
      },
    ),
    (it) => it[1],
  ).map((it) => it[0])
  const fill = reach.length >= 8 ? [] : take(snap.all.filter((it) => it.family.startsWith(home) && onNow.has(it.family)), 12)
  const popular = take(distinctBy(events.concat(reach, fill), (it) => it.family), 16)
  if (popular.length > 0) rows.push(new LiveRowData('popular', t('live_popular'), popular.map(tile)))

  // Then the channel categories (the app's own, as in the channel list). Event channels only while an
  // event is on: the rest of the time they are empty placeholders.
  for (const g of snap.groups) {
    let tiles = g.channels.map(tile)
    if (g.id === Category.EVENTS.id) tiles = tiles.filter((it) => it.now != null)
    if (tiles.length > 0) rows.push(new LiveRowData('g/' + g.id, t('channels_in', g.name), take(tiles, 60)))
  }
  return sortedBy(rows, (it) => rowRank(it.id))
}

/**
 * The order of the rows: what is on, then the channels themselves (your favourites, the ordinary channels
 * in number order), what you follow, the evening's programmes, films in between, then the film genres and
 * the rest. Rows not named here keep their place after these, in the order they were made.
 */
export const ROW_ORDER: readonly string[] = [
  'continue', 'now/tv', 'favorites', 'g/' + Category.GENERAL.id, 'later', 'shows', 'missed', 'popular', 'tonight/tv', 'films/now', 'tonight/shows', 'tv/series', 'films/tonight',
  'now/sport', 'tv/entertainment', 'tv/reality', 'tv/docs', 'now/news', 'films/genre', 'tv/kids', 'tv/music', 'tomorrow/sport',
]

export function rowRank(id: string): number {
  const i = ROW_ORDER.indexOf(id.startsWith('films/') && id !== 'films/now' && id !== 'films/tonight' ? 'films/genre' : id)
  return i < 0 ? ROW_ORDER.length : i
}

/** Rows kept from the last time, so the page comes up at once when you come back to it. */
const LiveRowsCache: { rows: LiveRowData[] | null; sport: LiveSport.Match[]; repeats: LiveSport.Repeat[] } = { rows: null, sport: [], repeats: [] }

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
 * when the rows come for the first time.
 */
export function useLiveRows(onFirst?: () => void): LiveRows {
  const c = useContainer()
  const catalogVersion = useFlow(c.sync.version)
  const savedVersion = useFlow(c.liveLibrary.version)
  const artVersion = useFlow(c.liveArt.version)
  // A new set with the same channels is no change (kit/equals.ts), as with Compose's mutableStateOf: the rows are
  // not built again for it.
  const favorites = useFlow(c.liveSession.state.favorites)
  const [rows, setRows] = useState<LiveRowData[] | null>(LiveRowsCache.rows)
  const [sport, setSport] = useState<LiveSport.Match[]>(LiveRowsCache.sport)
  const [repeats, setRepeats] = useState<LiveSport.Repeat[]>(LiveRowsCache.repeats)
  // Made again only when the rows or today's sport change: new row objects would redraw every row.
  const list = useMemo(() => {
    const out = (rows ?? []).slice()
    // Today's sport goes right under Continue watching, when there is any.
    const shown = sport.filter((it) => !it.over || it.again != null)
    if (shown.length > 0) out.splice(out[0]?.id === 'continue' ? 1 : 0, 0, new LiveRowData('sport', t('live_sport'), take(shown, 20).map((m) => new MatchTile(m))))
    // The whole guide and every channel, near the top: the rows only show a selection.
    out.splice(out[0]?.id === 'continue' ? 1 : 0, 0, new LiveRowData('browse', t('live_browse'), [new ShortcutTile(true), new ShortcutTile(false), new ShortcutTile(false, true)]))
    return out
  }, [rows, sport])
  // The rows follow the clock: once a show on them has ended they are made again, the next one in its place.
  // Not more than every five minutes, so moving through the rows stays smooth.
  const [tick, setTick] = useState(0)
  useLaunched(
    async (sc) => {
      const now = Date.now()
      let next: number | null = null
      for (const r of rows ?? []) {
        for (const it of r.items) {
          const stop = it instanceof ProgrammeTile ? it.a.stop : it instanceof ChannelTile ? it.now?.stop ?? null : null
          if (stop != null && stop > now && (next == null || stop < next)) next = stop
        }
      }
      if (next == null) return
      await sc.delay(Math.max(next - now + 5_000, 5 * 60_000))
      setTick((x) => x + 1)
    },
    [rows],
  )
  const firstRef = useLatest(onFirst)
  useLaunched(
    async (sc) => {
      const built = await sc.guard(buildRows(c, favorites))
      const was = LiveRowsCache.rows == null && rows == null
      setRows(built)
      LiveRowsCache.rows = built
      if (was && firstRef.current) {
        await sc.delay(60)
        firstRef.current()
      }
      // Posters and ratings for the films in the rows: looked up once, then the rows are built again with them.
      const films: Airing[] = []
      for (const r of built) if (r.posters) for (const it of r.items) if (it instanceof ProgrammeTile) films.push(it.a)
      await sc.guard(c.liveArt.fetch(films))
    },
    [catalogVersion, savedVersion, favorites, artVersion, tick],
  )
  useLaunched(async (sc) => {
    for (;;) {
      const m = await sc.guard(withTimeoutOrNull(10_000, c.sport.today()))
      if (m != null) {
        setSport(m)
        LiveRowsCache.sport = m
      }
      const r = await sc.guard(withTimeoutOrNull(20_000, c.sport.repeats()))
      if (r != null) {
        setRepeats(r)
        LiveRowsCache.repeats = r
      }
      await sc.delay(60_000)
    }
  }, [])
  return { rows, list, sport, repeats, favorites }
}

/** A tile the remote was on: its row, its key, its place in the row; [byRemote]: moved there with the remote. */
class Spot {
  constructor(readonly row: string, readonly key: string, readonly index: number, readonly time: number, readonly byRemote: boolean) {}
}

/** Lifecycle states in order, for `currentState.isAtLeast(…)`. */
const STATES = ['DESTROYED', 'INITIALIZED', 'CREATED', 'STARTED', 'RESUMED']
const atLeast = (state: string, wanted: string) => STATES.indexOf(state) >= STATES.indexOf(wanted)

/**
 * The Live TV page: like Home, with the channel playing in the big picture at the top and rows of
 * channels, programmes and matches below. Resting on a channel tunes the picture to it; OK goes full
 * screen, where Back comes back here with the same channel still playing.
 */
export function LiveTvScreen(p: { focus: FocusRequester; active: boolean; onDeep: (deep: boolean) => void }): JSX.Element {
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
  const { rows, list, sport, repeats, favorites } = useLiveRows(() => {
    if (activeRef.current) first.requestFocus()
  })
  const listRef = useLatest(list)
  // Read only by the big picture: a move of the remote redraws it and the two tiles, not the page.
  const focused = useConst(() => new MutableStateFlow<LiveItem | null>(null))
  const [actions, setActions] = useState<[LiveChannel, Airing] | null>(null)
  // Search of live TV only, over this page: a channel plays, a programme opens its page (Back: the search again).
  const [searching, setSearching] = useState(false)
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
  const overlay = actions != null || versionsOf != null || menuOf != null
  // Whatever lies over the rows, the live search too: closed, the remote goes back to the tile it was on.
  const covering = overlay || searching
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
    else if (tap.kind === 'search') setSearching(true)
    else Playback.live(s.current.value?.main.id ?? null, tap.kind)
  }
  const openRef = useLatest(open)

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
  const searchingRef = useLatest(searching)
  const focusedTile = (row: LiveRowData, item: LiveItem) => {
    const now = Date.now()
    spot[1] = spot[0]
    spot[0] = new Spot(row.id, item.key, row.items.indexOf(item), now, now - keyAt.current < 700)
    leftRows.current = false
  }
  useLifecycleEventEffect('ON_STOP', () => {
    const sp = spot[0]
    leftAt.current = sp != null && activeRef.current && !overlayRef.current && !searchingRef.current && !leftRows.current ? sp.row + '\n' + sp.key + '\n' + sp.index : null
  })
  useLifecycleEventEffect('ON_RESUME', () => setBackAt(Date.now()))
  useLaunched(
    async (sc) => {
      await sc.delay(250) // after the main screen has put the focus back on this page, and the rows are in place
      if (!atLeast(lifecycle.currentState, 'RESUMED') || !activeRef.current || overlayRef.current || searchingRef.current || leftRows.current) return
      const now = Date.now()
      const parts = leftAt.current?.split('\n') ?? null
      const back = parts != null && parts.length === 3 && now - backAt < 10_000 ? new Spot(parts[0], parts[1], parseInt(parts[2], 10) || 0, 0, true) : null
      // The last move not made with the remote, while the tile before it is gone: the page moved the remote
      // to a neighbour when that tile went. The tile before counts.
      const prev = spot[1]
      const prevRow = prev != null ? firstOrNull(list, (it) => it.id === prev.row) : null
      const prevGone = prev != null && (prevRow == null || !prevRow.items.some((it) => it.key === prev.key))
      const cur0 = spot[0]
      const want = back ?? (cur0 != null ? (!cur0.byRemote && prevGone ? prev : cur0) : null)
      if (want == null) return
      const i = list.findIndex((it) => it.id === want.row)
      if (i < 0) return
      const row = list[i]
      if (row.items.length === 0) return
      const key = firstOrNull(row.items, (it) => it.key === want.key)?.key ?? row.items[Math.min(Math.max(want.index, 0), row.items.length - 1)].key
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

  const firstVisible = useFlow(listState.firstVisible)
  useBackHandler(active && firstVisible > 0, () => {
    scope.launch(async (sc) => {
      await listState.scrollToItem(0)
      await sc.delay(60)
      first.requestFocus()
    })
  })
  const deep = firstVisible > 0
  const onDeep = useLatest(p.onDeep)
  useEffect(() => onDeep.current(deep || actions != null || searching), [deep, actions, searching, onDeep])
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
    warmAhead.current()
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
    <FocusGroup className={css.screen} focus={keys} data={{ 'data-testid': 'live-home' }}>
      <LocalMatches.Provider value={sport}>
        <LocalRepeats.Provider value={repeats}>
          <LiveHero focused={focused} fallback={rows?.[0]?.items[0] ?? null} playing={playing} compact={deep} bind={bind} />
          <div className={css.rails + (deep ? ' ' + css.deep : '')} data-testid="live-rails">
            {rows == null ? null : list.length === 0 ? (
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
          {versionsOf != null ? (
            <MatchVersions
              m={versionsOf}
              onDone={() => setVersionsOf(null)}
              onPick={(v) => {
                setVersionsOf(null)
                watch(v.channel)
              }}
            />
          ) : null}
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
            />
          ) : null}
        </LocalRepeats.Provider>
      </LocalMatches.Provider>
    </FocusGroup>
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
  | { readonly kind: 'guide' | 'channels' | 'search' }

export function liveTap(it: LiveItem, now: number = Date.now()): LiveTap | null {
  if (it instanceof ChannelTile) return { kind: 'watch', ch: it.ch }
  if (it instanceof MatchTile) {
    // A finished match plays from its start, from catch-up: its channel live shows something else by now.
    const again = it.m.over ? it.m.again : null
    // Not on yet: its page, to be reminded (its channel now shows something else).
    const ahead = !it.m.over && !it.m.onAir(now) ? it.m.best : null
    if (again != null) return { kind: 'replay', ch: again.channel, start: again.start }
    // Marked as sport: its page then knows it is a match and offers alerts (goals, kick-off, the end).
    if (ahead != null) return { kind: 'page', ch: ahead.channel, a: sportAiring(ahead, it.m) }
    if (it.m.versions.length > 1 || it.m.unsure) return { kind: 'versions', m: it.m }
    return { kind: 'watch', ch: it.m.best.channel }
  }
  if (it instanceof ShortcutTile) return { kind: it.search ? 'search' : it.guide ? 'guide' : 'channels' }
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
    channelId: v.channel.main.id, channelName: v.channel.name, logo: v.channel.logo, family: v.channel.family, start: v.start, stop: v.stop,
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

/** A first guess of a row's height, dp (the list measures the real one). */
function rowHeight(row: LiveRowData): number {
  // The tile, then its title (10 dp under it) and a line under that.
  const tile = row.posters ? POSTER_H + 8 + 20 + 16 : WIDE_H + 10 + 21 + 18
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
 * ESPN knows the teams and the score. A programme that ends up to half an hour before kick-off is its
 * build-up, and counts too.
 */
export function matchOn(matches: readonly LiveSport.Match[], family: string | null | undefined, start: number, stop: number): LiveSport.Match | null {
  if (family == null) return null
  return firstOrNull(matches, (m) => m.versions.some((v) => v.channel.family === family && v.start - 30 * 60_000 < stop && v.stop > start))
}

/** The match behind a tile, if any: a channel's for what is on now, a programme's for its own times. */
function useMatchOf(item: LiveItem | null): LiveSport.Match | null {
  const matches = useContext(LocalMatches)
  return matchOfIn(matches, item)
}

export function matchOfIn(matches: readonly LiveSport.Match[], item: LiveItem | null): LiveSport.Match | null {
  if (matches.length === 0) return null
  const now = Date.now()
  if (item instanceof ChannelTile) return matchOn(matches, item.ch.family, item.now?.start ?? now, item.now?.stop ?? now + 1)
  if (item instanceof ProgrammeTile) return GuideGenre.any(item.a.genres, GuideGenre.FILM) ? null : matchOn(matches, item.ch?.family, item.a.start, item.a.stop)
  return null
}

/** Crests and score (or kick-off) over a tile's picture, and the minute while it is played. */
function MatchBand(p: { m: LiveSport.Match }): JSX.Element {
  const e = p.m.event
  return (
    <div className={css.matchBand}>
      {e.sport === Sport.SOCCER ? (
        <>
          <Crest url={e.home?.logo} size={30} />
          <span className={'text-titleLarge ' + css.text + ' ' + css.oneLine}>{scoreLine(p.m)}</span>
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
  const item = useFlow(p.focused) ?? p.fallback
  const now = Date.now()
  // The picture plays when the item is what is playing (or nothing else is chosen yet); otherwise its image.
  const itemFamily =
    item instanceof ChannelTile ? item.ch.family
    : item instanceof MatchTile ? (item.m.onAir() ? item.m.best.channel.family : null)
    : item instanceof ProgrammeTile ? (item.a.start <= now && item.a.stop > now ? item.ch?.family ?? null : null)
    : current?.family ?? null
  const showVideo = playing && itemFamily != null && itemFamily === current?.family && replay == null
  const image = item instanceof ChannelTile ? item.now?.image ?? null : item instanceof ProgrammeTile ? item.art?.backdrop ?? item.a.image : null
  // Not before the channel has played: until then the surface holds the last frame of the one before.
  const video = playing && showVideo && !buffering && started

  const heroMatch = useMatchOf(item)
  const heroRepeat = repeatOfIn(useContext(LocalRepeats), item, current?.family ?? null)
  let text: ReactNode
  if (item instanceof MatchTile) text = <MatchHero m={item.m} />
  else if (heroRepeat != null) text = <RepeatHero r={heroRepeat} a={item instanceof ChannelTile ? item.now : item instanceof ProgrammeTile ? item.a : null} />
  else if (heroMatch != null) text = <MatchHero m={heroMatch} />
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
          {live ? <LiveBadge className={css.gapRight8} /> : null}
          <span className={'text-labelSmall ' + css.eyebrow}>{eyebrow.toUpperCase()}</span>
        </div>
        <Lines max={2} className={'text-displayMedium wrap ' + css.heroTitle}>{a?.title ?? ch?.name ?? ''}</Lines>
        <MetaLine
          parts={[
            a?.episode, a?.subtitle, a?.categories != null ? take(a.categories.split('|'), 2).join(', ') : null, a?.year != null ? String(a.year) : null,
            art != null && art.rating > 0 ? format(Texts.language, '★ %.1f', [art.rating]) : null,
          ]}
        />
        {live && a != null ? (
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
          <Crossfade targetState={image} stateKey={(u) => u ?? ''} ms={350} className={css.fill}>
            {(url) => (url != null ? <GuideImage url={url} wide width={1280} className={css.fill} /> : <div className={css.fill + ' ' + css.surface} />)}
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
            <span className={'text-displaySmall ' + css.soft + ' ' + css.crestGap}>–</span>
            <Crest url={e.away.logo} size={56} />
          </div>
          <div className={'text-headlineSmall ' + css.text + ' ' + css.oneLine}>{e.home.name + ' – ' + e.away.name}</div>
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

function MatchHero(p: { m: LiveSport.Match }): JSX.Element {
  const { m } = p
  const e = m.event
  const c = useContainer()
  const home = e.home
  const away = e.away
  // Who scored, once there are goals: looked up again when the score changes.
  const wantsGoals = e.sport === Sport.SOCCER && home != null && away != null && e.state !== EventState.PRE && (home.score ?? 0) + (away.score ?? 0) > 0
  const goals = useProduce<Goal[]>([], async () => (wantsGoals ? (await c.sport.stats(m))?.goals ?? [] : []), [e.id, home?.score, away?.score, wantsGoals])
  const meta = [
    e.state === EventState.LIVE ? null : e.state === EventState.PRE ? dayTime(e.start) : t('match_done'),
    m.versions.length > 1 && !m.unsure ? t('live_versions', m.versions.length) : null,
  ].filter((x): x is string => x != null)
  return (
    <>
      {/* The minute goes with LIVE at the top ("LIVE 44' · EREDIVISIE · ESPN"): one line fewer, so a match with
          scorers still fits the space above the rows. */}
      <div className={css.eyebrowRow}>
        {e.state === EventState.LIVE ? <LiveBadge className={css.gapRight8} /> : null}
        <span className={'text-labelSmall ' + css.eyebrow}>
          {[e.state === EventState.LIVE && e.clock.trim() !== '' ? e.clock : null, e.leagueName, m.unsure ? t('channel_unsure') : m.best.channel.name]
            .filter((x): x is string => x != null)
            .join(' · ')
            .toUpperCase()}
        </span>
      </div>
      {e.sport === Sport.SOCCER && home != null && away != null ? (
        <>
          <div className={css.crestRow}>
            <Crest url={home.logo} size={56} />
            <span className={'text-displaySmall ' + css.text + ' ' + css.crestGap}>{scoreLine(m)}</span>
            <Crest url={away.logo} size={56} />
          </div>
          <div className={'text-headlineSmall ' + css.text + ' ' + css.oneLine}>{home.name + ' – ' + away.name}</div>
          {goals.length > 0 ? <div className={'text-titleMedium ' + css.soft + ' ' + css.oneLine}><EmojiText>{'⚽ ' + goals.map(goalText).join('   ')}</EmojiText></div> : null}
        </>
      ) : (
        <>
          <Lines max={2} className={'text-displaySmall ' + css.text}>{e.title}</Lines>
          {e.f1 != null && e.f1.top.length > 0 ? (
            <div className={'text-titleMedium lines ' + css.soft}>{take(e.f1.top, 3).map((it) => it.position + '. ' + it.shortName).join('   ')}</div>
          ) : null}
        </>
      )}
      {meta.length > 0 ? <MetaLine parts={meta} /> : null}
      {m.unsure ? <RoomLines max={2} style="bodyMedium" className={css.muted}>{t('channel_unsure_long')}</RoomLines> : null}
      {/* The last line takes what room is left: what does not fit ends in …, never cut through under the rows. */}
      <RoomLines max={2} style="bodyLarge" className={css.soft}>
        {take(m.versions, 4)
          .map((v) => [v.channel.name, languageName(v.language)].filter((x): x is string => x != null).join(' '))
          .join('  ·  ')}
      </RoomLines>
    </>
  )
}

export function scoreLine(m: LiveSport.Match): string {
  const e = m.event
  return e.state === EventState.PRE ? hm(e.start) : (e.home?.score ?? 0) + ' – ' + (e.away?.score ?? 0)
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
  const focus = useMemo<FocusProps>(() => focusRestorerAroundList(inner), [inner])
  const n = row.items.length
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
    <div className={css.row} data-testid={'live-row-' + row.id} data-row={row.id}>
      <div className={css.rowTitle}>
        <span className={'text-titleLarge ' + css.rowTitleText}>{row.title}</span>
      </div>
      <LazyRow
        state={rowState}
        count={n}
        itemKey={(i) => row.items[i].key}
        itemSize={row.posters ? POSTER_W : WIDE_W}
        spacing={16}
        contentPadding={{ start: EDGE, end: EDGE, top: ROW_PAD_TOP }}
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
        <span className={'text-labelSmall ' + css.chip + (onAir ? ' ' + css.chipLive : '')}>{whenText.toUpperCase()}</span>
        {onAir ? <Progress a={a} /> : null}
      </Tile>
      <div className={'text-labelLarge ' + css.text + ' ' + css.oneLine + ' ' + css.pad8}>{item.ch?.name ?? a.channelName}</div>
      {item.art != null && item.art.rating > 0 ? <div className={'text-labelSmall ' + css.muted + ' ' + css.oneLine}>{format(Texts.language, '★ %.1f', [item.art.rating])}</div> : null}
    </div>
  )
}

function LiveTile(p: { item: LiveItem; playing: boolean; favorite: boolean; focus: FocusProps; onFocus: () => void; onClick: () => void; onLongClick: () => void }): JSX.Element {
  const { item } = p
  const c = useContainer()
  const now = Date.now()
  const matches = useContext(LocalMatches)
  const tileMatch = matchOfIn(matches, item)
  const repeats = useContext(LocalRepeats)
  const tileRepeat = item instanceof ChannelTile || item instanceof ProgrammeTile ? repeatOfIn(repeats, item, null) : null
  const alertsOn = useFlow(c.alerts.on)
  let content: ReactNode = null
  if (item instanceof ChannelTile) {
    // What is on now, as the guide pictures it: the tile shows the programme, the channel is a
    // small mark in the corner. A live picture per tile cannot be had: a provider line plays
    // one stream at a time. Without a guide picture the logo stands in, large.
    const still = item.now?.image ?? null
    const logo = item.ch.logo != null && item.ch.logo.trim() !== '' ? item.ch.logo : null
    content = (
      <>
        {still != null ? (
          <>
            <GuideImage url={still} wide width={640} className={css.fill} contentDescription={item.now?.title} />
            <div className={css.fill + ' ' + css.channelShade} />
            <div className={css.logoPill}>
              {logo != null ? <Image src={logo} alt={item.ch.name} scale="fit" className={css.logoSmall} /> : <span className={'text-labelLarge ' + css.text + ' ' + css.oneLine}>{item.ch.name}</span>}
            </div>
          </>
        ) : (
          <>
            <div className={css.fill + ' ' + css.plainShade} />
            {logo != null ? (
              <Image src={logo} alt={item.ch.name} scale="fit" className={css.logoLarge} />
            ) : (
              <div className={css.logoNameBox}>
                <div className={'text-titleLarge lines ' + css.text + ' ' + css.logoName}>{item.ch.name}</div>
              </div>
            )}
          </>
        )}
        {p.playing ? (
          <LiveBadge className={css.topEnd} />
        ) : p.favorite ? (
          <span className={css.star}>
            <SymIcon sym="Star" filled size={18} />
          </span>
        ) : null}
        {item.now != null ? <Progress a={item.now} /> : null}
        {tileMatch != null ? (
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
        ) : logo != null ? (
          <Image src={logo} alt={a.channelName} scale="fit" className={css.logoMid} />
        ) : null}
        <div className={css.topStart}>{live ? <LiveBadge /> : item.missed ? <OverTag text={t('watch_back')} /> : <OverTag text={dayTime(a.start)} />}</div>
        {img != null && logo != null ? <Image src={logo} scale="fit" className={css.logoCorner} /> : null}
        {live ? <Progress a={a} /> : null}
        {tileMatch != null ? (
          <div className={css.bandAt}>
            <MatchBand m={tileMatch} />
          </div>
        ) : null}
      </>
    )
  } else if (item instanceof ShortcutTile) {
    const sym: Sym = item.search ? 'Search' : item.guide ? 'Calendar' : 'List'
    content = (
      <>
        <div className={css.fill + ' ' + css.shortcutBg} />
        <div className={css.shortcut}>
          <SymIcon sym={sym} filled size={44} />
          <span className={'text-titleLarge ' + css.text + ' ' + css.shortcutName}>{t(item.search ? 'search' : item.guide ? 'tv_guide' : 'all_channels')}</span>
        </div>
      </>
    )
  } else {
    const e = item.m.event
    // Alerts on for this match: a bell in the corner.
    const bell = MatchAlerts.keysOf(item.m).some((k) => alertsOn.has(k))
    content = (
      <>
        <div className={css.fill + ' ' + css.matchBg} />
        <div className={css.matchCenter}>
          {e.sport === Sport.SOCCER ? (
            <>
              <Crest url={e.home?.logo} size={48} />
              <span className={'text-headlineMedium ' + css.text + ' ' + css.matchScore}>{scoreLine(item.m)}</span>
              <Crest url={e.away?.logo} size={48} />
            </>
          ) : (
            <span className="text-displaySmall" style={{ color: LiveRed }}>
              F1
            </span>
          )}
        </div>
        <div className={css.topStart + ' ' + css.tagRow}>
          {e.state === EventState.LIVE ? (
            <>
              <LiveBadge />
              {e.clock.trim() !== '' ? <Tag text={e.clock} className={css.gapLeft6} /> : null}
            </>
          ) : (
            <Tag text={e.leagueName} />
          )}
        </div>
        {bell ? (
          <span className={css.bell}>
            <SymIcon sym="Notifications" filled size={20} />
          </span>
        ) : null}
      </>
    )
  }

  const { title, line } = tileText(item, tileMatch, tileRepeat)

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
export function tileText(item: LiveItem, match: LiveSport.Match | null, repeat: LiveSport.Repeat | null): { title: string; line: string | null } {
  if (repeat != null && match == null) return { title: repeat.event.title, line: [repeat.channel.name, t('repeat')].join(' · ') }
  if (match != null && match.event.home != null) {
    const name = item instanceof ChannelTile ? item.ch.name : item instanceof ProgrammeTile ? item.ch?.name ?? item.a.channelName : null
    return { title: match.event.title, line: [name, match.event.leagueName].filter((x): x is string => x != null).join(' · ') }
  }
  if (item instanceof ChannelTile) return { title: item.ch.name, line: item.now?.title ?? null }
  if (item instanceof ProgrammeTile) {
    return { title: item.a.title, line: [item.ch?.name ?? item.a.channelName, item.a.episode ?? item.a.subtitle].filter((x): x is string => x != null).join(' · ') }
  }
  if (item instanceof MatchTile) {
    const again = item.m.over ? item.m.again : null
    const line = (
      again != null
        ? [again.channel.name, t('row_watch_again')]
        : item.m.unsure
          ? [take(item.m.versions, 3).map((it) => it.channel.name).join(' / ') + '?']
          : [item.m.best.channel.name, item.m.versions.length > 1 ? t('live_versions', item.m.versions.length) : null].filter((x): x is string => x != null)
    ).join(' · ')
    return { title: item.m.event.title, line }
  }
  if (item.search) return { title: t('search_live_title'), line: t('search_live_explain') }
  return { title: t(item.guide ? 'tv_guide' : 'all_channels'), line: t(item.guide ? 'guide_shortcut_line' : 'channels_shortcut_line') }
}

function Progress(p: { a: Airing }): JSX.Element {
  const f = Math.min(1, Math.max(0.03, (Date.now() - p.a.start) / Math.max(p.a.stop - p.a.start, 1)))
  return (
    <div className={css.tileProgress}>
      <div className={css.tileProgressFill} style={{ width: f * 100 + '%' }} />
    </div>
  )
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
        text={v.channel.name}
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
  // A side panel as the others: the remote stays in it, and a long list scrolls.
  return (
    <SidePanel title={m.event.title} onDone={p.onDone} subtitle={m.event.leagueName} first={first} icon="LiveTv">
      {lines}
    </SidePanel>
  )
}

/** What holding OK on a tile of the Live TV page offers (holding a tile on the phone). */
export class Act {
  constructor(readonly label: string, readonly icon: Sym, readonly on: boolean, readonly run: () => void) {}
  /** It switches something (shows a tick while on), rather than going somewhere. */
  get switches(): boolean {
    return this.icon !== 'PlayArrow' && this.icon !== 'Replay' && this.icon !== 'Info'
  }
}

/** Where the lines of a tile's menu go; [done] closes the menu. */
export interface TileMenuTo {
  done: () => void
  watch: (ch: LiveChannel) => void
  replay: (ch: LiveChannel, start: number) => void
  page: (ch: LiveChannel, a: Airing) => void
  versions: (m: LiveSport.Match) => void
}

/** The menu of a tile: its title, a line under it, and what can be done; null for a tile without a channel. */
export interface TileMenu {
  readonly ch: LiveChannel
  readonly title: string
  readonly subtitle: string | null
  readonly acts: Act[]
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
  const saved = useProduce<LiveSavedEntity[]>([], () => c.liveLibrary.savedNow(), [version])
  const reminders = useProduce<ReminderEntity[]>([], () => c.liveLibrary.reminded(), [version])
  const match = useMatchOf(item) ?? (item instanceof MatchTile ? item.m : null)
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
  // Alerts: a match on the scoreboard that is not over; else a sport programme still to come named by its
  // two sides (or a race), found on the scoreboard on its day.
  const sport = a != null && GuideGenre.any(a.genres, GuideGenre.SPORT)
  const twoSides = sport && !aired && a != null && (TWO_SIDES.test(a.title) || RACE.test(a.title))
  let alert: [string, number, SportEvent | null] | null = null
  if (match != null && match.event.state !== EventState.DONE) alert = [MatchAlerts.key(match.event), MatchAlerts.until(match.event), match.event]
  else if (twoSides && a != null) alert = [MatchAlerts.key(chan.family, a.start), a.stop + 3 * 3_600_000, null]
  const again = item instanceof MatchTile && item.m.over ? item.m.again : null

  const acts: Act[] = []
  if (again != null) acts.push(new Act(t('watch_from_start'), 'Replay', false, go(() => to.replay(again.channel, again.start))))
  else if (item instanceof MatchTile && item.m.onAir(now) && (item.m.versions.length > 1 || item.m.unsure)) acts.push(new Act(t('watch'), 'PlayArrow', false, go(() => to.versions(item.m))))
  else if (item instanceof ChannelTile || onAir) acts.push(new Act(t('watch'), 'PlayArrow', false, go(() => to.watch(chan))))
  if (a != null && !(item instanceof MatchTile) && chan.archive && (aired || onAir)) {
    const start = a.start
    acts.push(new Act(t('watch_from_start'), 'Replay', false, go(() => to.replay(chan, start))))
  }
  if (alert != null) {
    const [key, until, event] = alert
    const name = [event?.title ?? a?.title ?? null, chan.name, (event?.start ?? a?.start) != null ? hm((event?.start ?? a?.start)!) : null].filter((x): x is string => x != null).join(' · ')
    acts.push(new Act(t('alerts_for_match'), 'Notifications', alertsOn.has(key), bg(() => c.alerts.toggle(key, until, event, name))))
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
  if (a != null) {
    const aa = a
    acts.push(new Act(t('about_programme'), 'Info', false, go(() => to.page(chan, aa))))
  }
  acts.push(new Act(t('favorite_channel'), 'LiveTv', favorites.has(chan.family), bg(() => c.library.toggleFavorite(chan.copies))))
  return { ch: chan, title, subtitle, acts }
}

const TWO_SIDES = /\s(-|–|vs\.?|v)\s/
const RACE = /\b(race|grand prix|gp)\b/i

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
}): JSX.Element | null {
  const first = useFocusRequester()
  const onDone = useLatest(p.onDone)
  const menu = useTileMenu(p.item, p.favorites, { done: p.onDone, watch: p.onWatch, replay: p.onReplay, page: p.onPage, versions: p.onVersions })
  useEffect(() => {
    if (menu == null) onDone.current()
  }, [menu == null]) // eslint-disable-line react-hooks/exhaustive-deps
  if (menu == null) return null

  return (
    <SidePanel title={menu.title} onDone={p.onDone} subtitle={menu.subtitle} first={first} icon="LiveTv">
      {menu.acts.map((l, i) => {
        // A line that switches something shows a tick while it is on; one that goes somewhere, an arrow.
        const switches = l.switches
        return (
          <ChoiceRow
            key={l.label + '/' + i}
            text={l.label}
            selected={false}
            onClick={l.run}
            focus={i === 0 ? { requester: first } : undefined}
            icon={l.icon}
            iconOn={l.on}
            toggle={switches ? l.on : null}
            opens={!switches}
            testId={'menu-line'}
          />
        )
      })}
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
