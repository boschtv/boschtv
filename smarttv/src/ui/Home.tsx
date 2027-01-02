/**
 * ui/Home.kt: the Home page (hero plus rows), the arguments of a browse page, the navigation callbacks
 * every page gets, and the logo shown while the first rows load.
 */
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { maskOr } from '../core/Kt'
import { Flags, Genre, Service } from '../core/Taxonomy'
import { TitleQuery, type Card } from '../data/Catalog'
import type { Airing } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import { inProgress, kindLabel } from '../data/Library'
import { CALENDAR_ROW, FILM_SERIES, withoutTaken, type HomeRow } from '../data/Recommender'
import { SeriesList } from '../data/SeriesList'
import { afterStep } from '../kit/afterStep'
import { Crossfade } from '../kit/anim'
import { useLifecycle, useLifecycleEventEffect } from '../kit/activity'
import { MutableStateFlow } from '../kit/flow'
import type { FocusRequester } from '../kit/focus/engine'
import { useBackHandler } from '../kit/focus/back'
import { useFocusRequester } from '../kit/focus/react'
import { useConst, useEvent, useFlow, useFlowAfterStep, useFlowEntry, useLatest, useLaunched, useScope } from '../kit/hooks'
import { Image, preload } from '../kit/Image'
import { Lines } from '../kit/Lines'
import { LazyColumn } from '../kit/lazy/LazyList'
import type { LazyListState } from '../kit/lazy/LazyListState'
import { orNull, type Scope } from '../kit/scope'
import { Ahead, queuePicture } from '../kit/pictureQueue'
import { Elsewhere } from '../player/Elsewhere'
import { Playback } from '../player/Playback'
import type { Engine } from '../player/engine/Engine'
import { VideoSurface } from '../player/engine/VideoSurface'
import { DrawableIcon } from './Sym'
import { format, genreLine, t, Texts } from './Texts'
import { Ink, alpha } from './Theme'
import { TintLayer, TitleOrLogo, useDrift, useTint } from './HeroArt'
import {
  CardRow,
  EDGE,
  MetaLine,
  pictureFades,
  rememberAheadListState,
  ROW_PAD_BOTTOM,
  ROW_PAD_TOP,
  ROW_TITLE_H,
  RowStyle,
  sized,
  useContainer,
  WithPivot,
} from './Components'
import { POSTER_H, WIDE_H } from './components/Cards'
import { SavedRowLists, warmRow } from './components/Rows'
import css from './Home.module.css'
import { WaitingRows } from './components/WaitingRows'
import { WarmPages, pageName } from './WarmPages'

/** The rows whose pictures are fetched before they come on screen, from the row the remote is on, nearest first. */
const ROWS_AHEAD = [1, -1, 2, 3, -2, 4, 5, 6, 7, 8, 9, 10]

/** A large picture into the browser's cache, after the tiles' own pictures. */
const later = (url: string) => queuePicture(url, Ahead.Far, (ended) => preload(url, ended))

export class BrowseArgs {
  constructor(
    readonly title: string,
    readonly query: TitleQuery,
    /** TMDB's number of an actor: the page shows what the catalog has with them. */
    readonly person: number | null = null,
    /** TMDB's number of a film series: the page shows its films. */
    readonly series: number | null = null,
    /** The episode calendar: a page by day. */
    readonly calendar: boolean = false,
  ) {}
}

export class Nav {
  constructor(
    readonly openTitle: (key: string) => void,
    readonly resumeTitle: (key: string) => void,
    readonly openBrowse: (args: BrowseArgs) => void,
    readonly openService: (service: Service) => void,
    readonly openLive: (channelId: number | null) => void,
    /** A programme's own page (watch, from the start, remind me, alerts), as a page of its own. */
    readonly openProgramme: (ch: LiveChannel, airing: Airing) => void = () => {},
  ) {}
}

/** The share of the screen the big picture takes: 66 % of the width, 66.5 % of the height, top right. */
const PIC_W = 0.66
const PIC_H = 0.665

/** Full-bleed artwork plus the essentials of whatever tile has focus. Purely local data: instant. */
export function Hero(p: {
  tile: Card | null
  className?: string
  preview?: boolean
  showService?: boolean
  compact?: boolean
  textShown?: boolean
  tintOut?: MutableStateFlow<string> | null
}): JSX.Element {
  const { tile, preview = false, showService = true, compact = false, textShown = true, tintOut = null } = p
  const c = useContainer()
  // Compact (further down the rows, menu bar out of the way): everything moves up into the bar's place and
  // the picture fades out a little sooner, so the rows can come up without running into the text.
  // (fadeEnd 0.665 to 0.52 and top 84 to 26 dp, 250 ms: two fades crossfaded and a slide, in the CSS.)
  // Text follows focus immediately; the big image waits a beat so fast scrolling stays smooth.
  // What was fetched for this tile after its row was built (description, picture, genres): see Prefetch.
  const f = useFlowEntry(c.prefetch.filled, tile?.key ?? '')
  const card = useMemo(() => {
    if (!tile) return null
    if (!f) return tile
    return tile.copy({ plot: f.plot ?? tile.plot, backdrop: f.backdrop ?? tile.backdrop, genres: maskOr(tile.genres, f.genres), logo: f.logo ?? tile.logo })
  }, [tile, f])
  const [shown, setShown] = useState<Card | null>(card)
  const shownRef = useLatest(shown)
  useLaunched(
    async (s) => {
      if (shownRef.current != null) await s.delay(280)
      setShown(card)
    },
    [card?.key],
  )
  // The same tile, completed while it is on screen (picture, logo, description): in without waiting again.
  useEffect(() => {
    if (shownRef.current?.key === card?.key) setShown(card)
  }, [card]) // eslint-disable-line react-hooks/exhaustive-deps

  // The whole screen takes on the colour of the picture, kept dark (see rememberTint).
  const bg = useTint(shown?.backdrop ?? shown?.poster, Ink.Bg)
  useEffect(() => {
    if (tintOut) tintOut.value = bg
  })
  const previews = useFlow(c.prefs.previews)
  const pictureUrl = shown?.backdrop ?? shown?.poster ?? null

  // While you move along a row the text fades out, and the title you stop on fades in with its
  // picture: never the previous title next to the new tile.
  // A page opening on top (a title's own page) takes the text away at once: only the picture carries over.
  const visible = card?.key === shown?.key && textShown
  const textStyle: CSSProperties = { opacity: visible ? 1 : 0, transition: 'opacity ' + (visible ? 220 : 120) + 'ms cubic-bezier(0.4, 0, 0.2, 1), transform 250ms cubic-bezier(0.4, 0, 0.2, 1)' }

  const fades = (fadeEnd: number) =>
    pictureFades(
      PIC_W,
      PIC_H,
      [[0, bg], [0.34, bg], [0.62, alpha(bg, 0.35)], [1, alpha(bg, 0)]],
      [[0, alpha(bg, 0.55)], [fadeEnd * 0.26, alpha(bg, 0)], [fadeEnd * 0.65, alpha(bg, 0)], [fadeEnd, bg]],
    )

  return (
    <div className={css.hero + (p.className ? ' ' + p.className : '')} data-testid="hero">
      <div className={css.tint}>
        <TintLayer colour={bg} />
      </div>
      <div className={css.picture}>
        <Crossfade targetState={pictureUrl} stateKey={(u) => u ?? ''} ms={350}>
          {(url) => (url != null ? <HeroPicture url={url} /> : null)}
        </Crossfade>
      </div>
      {preview && previews[0] ? <Preview card={card} sound={previews[1]} className={css.picture} /> : null}
      <div className={css.normalFade + (compact ? ' ' + css.off : '')} style={fades(0.665)} />
      <div className={css.compactFade + (compact ? ' ' + css.on : '')} style={fades(0.52)} />
      {shown != null ? <HeroText card={shown} showService={showService} compact={compact} style={textStyle} /> : null}
    </div>
  )
}

function HeroPicture(p: { url: string }): JSX.Element {
  const drift = useDrift(p.url)
  return (
    <div ref={drift} className={css.fill}>
      <Image src={p.url} scale="crop" position="center top" className={css.fill} crossfade={0} />
    </div>
  )
}

function HeroText(p: { card: Card; showService: boolean; compact: boolean; style: CSSProperties }): JSX.Element {
  const { card, compact } = p
  const parts: string[] = []
  const badge = card.newBadge
  if (badge != null) parts.push(badge)
  const inCinema = (card.flags & Flags.CINEMA) !== 0 && (card.year ?? 0) >= new Date().getFullYear() - 1
  if (inCinema) parts.push(t('label_cinema'))
  else if (p.showService) {
    const s = Service.of(card.services)[0]
    if (s) parts.push(s.label.toUpperCase())
  }
  parts.push(kindLabel(card).toUpperCase())
  const eyebrow = parts.join(' · ')
  // A title that needs two lines leaves room for less description, so nothing runs into the rows below.
  const [lines, setLines] = useState<{ key: string; n: number }>({ key: card.key, n: 1 })
  const titleLines = lines.key === card.key ? lines.n : 1
  const plotLines = titleLines > 1 ? (compact ? 1 : 2) : compact ? 2 : 3
  return (
    <div className={css.text + (compact ? ' ' + css.compact : '')} style={p.style} data-testid="hero-text" data-key={card.key}>
      <div className={'text-labelSmall lines ' + css.eyebrow}>{eyebrow}</div>
      <div className={css.gap6} />
      <TitleOrLogo title={card.title} logo={card.logo} textClass="text-displayMedium" color={Ink.Text} onLines={(n) => setLines((o) => (o.key === card.key && o.n === n ? o : { key: card.key, n }))} />
      <div className={css.gap6} />
      <MetaLine
        parts={[
          card.year != null ? String(card.year) : null,
          card.rating > 0 ? format(Texts.language, '★ %.1f', [card.rating]) : null,
          // A label of several parts (day, episode, ready to watch) needs the room the genres take.
          card.label?.includes(' · ') ? null : genreLine(Genre.of(card.genres).map((g) => g.name)) || null,
          card.label,
        ]}
      />
      {card.plot != null ? (
        <>
          <div className={css.gap6} />
          <Lines max={plotLines} className={'text-bodyLarge wrap ' + css.plot} data-lines={plotLines}>
            {card.plot}
          </Lines>
        </>
      ) : null}
    </div>
  )
}

export const HomeScreen = memo(function HomeScreen(p: {
  kind: number | null
  service: Service | null
  nav: Nav
  focus: FocusRequester
  kids?: boolean
  active?: boolean
  onDeep?: (deep: boolean) => void
}): JSX.Element {
  const { kind, service, nav, focus, kids = false, active = true } = p
  const onDeep = useLatest(p.onDeep ?? (() => {}))
  const c = useContainer()
  const scope = useScope()
  const catalogVersion = useFlow(c.sync.version)
  const libraryVersion = useFlow(c.library.version)
  const profileId = useFlow(c.profiles.active)?.id
  const cacheName = pageName(c, profileId, kind, service, kids)
  const page = String(kind) + '/' + (service?.name ?? '')
  // A page seen before this session comes up at once with its rows (then refreshed); no logo screen.
  // remember(kind, service): everything below starts over for another page.
  const [st, setSt] = useState(() => ({ page, rows: c.homeRows.get(cacheName) ?? null, fresh: false, lastRow: null as string | null }))
  const now = st.page === page ? st : { page, rows: c.homeRows.get(cacheName) ?? null, fresh: false, lastRow: null }
  if (now !== st) setSt(now)
  const rows = now.rows
  const lastRow = now.lastRow
  const latest = useLatest(now)
  // Read only where it is shown (FocusedHero): moving along a row does not rebuild this screen or its rows.
  // The tile itself ("rowId/key") is only looked at when focus comes back or the rows are rebuilt, so it is
  // not state; the row it is in is, and changes only when the remote moves to another row.
  const perPage = useMemo(() => ({ focused: new MutableStateFlow<Card | null>(null), lastId: [null] as (string | null)[], rowAt: new Map<string, number>(), rowLists: new Map<string, LazyListState>() }), [page])
  const { focused, lastId } = perPage
  const first = useFocusRequester()
  // The row below the screen and the one that just left above are kept ready: moving down or back up
  // does not have to build a whole row of tiles at that moment.
  const listState = rememberAheadListState(260, 260)
  const firstVisible = useFlowAfterStep(listState.firstVisible)
  const activeRef = useLatest(active)
  // Back deep inside the rows returns to the top row first, as the big streaming apps do. Focus goes
  // to the first tile explicitly: the tile that had it scrolls out of view and would take focus along.
  useBackHandler(active && firstVisible > 0, () => {
    scope.launch(async (s) => {
      await listState.scrollToItem(0)
      await s.delay(60)
      first.requestFocus()
    })
  })
  // Where to land when focus comes back into the rows (from the top bar, a detail page, the player):
  // the tile you were on if it is still there, otherwise the first one.
  const restore = useFocusRequester()

  useLaunched(
    async (s) => {
      // The rows as they were last time come up at once; the fresh ones replace them when they are ready.
      const name = pageName(c, await s.guard(c.profiles.id()), kind, service, kids)
      let have = latest.current.rows
      if (have == null) {
        const stored = await s.guard(c.homeCache.load(name))
        if (stored && stored.length > 0) {
          have = stored
          setSt((o) => (o.page === page ? { ...o, rows: stored } : o))
        }
      }
      // Taken out of "Continue watching" a moment ago: gone at once, not only when every row is made again.
      if (have != null) {
        const left = withoutTaken(have, await s.guard(c.library.takenOutOfContinue()))
        if (left !== have) {
          setSt((o) => (o.page === page ? { ...o, rows: left } : o))
          if (activeRef.current && lastId[0] != null && !holds(left, lastId[0])) {
            await s.delay(60)
            first.requestFocus()
          }
        }
      }
      const fromCache = !latest.current.fresh && have != null
      WarmPages.pause() // this page first: the others wait for it
      // Nothing on screen yet: the rows from the top as they become ready, the rest joins below them.
      const early = have != null ? null : (some: HomeRow[]) => {
        if (s.active) setSt((o) => (o.page === page ? { ...o, rows: some } : o))
      }
      const built = await s.guard(c.recommender.home(kind, service?.bit ?? 0, kids, new Date(), early))
      const was = lastId[0]
      // The row the remote is in stays where it is; a film series elsewhere moves on to the film you are at now.
      setSt((o) => {
        if (o.page !== page) return o
        const held = o.rows?.find((r) => r.id === o.lastRow)
        return { ...o, rows: held ? built.map((r) => (r.id === held.id ? r.copy({ start: held.start }) : r)) : built, fresh: true }
      })
      c.homeRows.set(name, built)
      await s.guard(c.homeCache.save(name, built))
      WarmPages.start(c, kids)
      // The tile the remote was on is gone from the fresh rows (or the remote is still on the first tile of
      // the stored rows): onto the first tile of the fresh ones, so it is never lost.
      const gone = was != null && !holds(built, was)
      if (activeRef.current && (gone || (fromCache && was == null))) {
        await s.delay(60)
        first.requestFocus()
      }
    },
    [page, catalogVersion, libraryVersion],
  )
  const loaded = rows != null
  // Past the first row the menu bar steps aside and the title moves up into its place: the rows get that
  // room, so the top of the next one already shows. The picture and its preview stay as large as they
  // were. Up to the first row (or Back) brings the bar back.
  const deep = firstVisible > 0
  useEffect(() => onDeep.current(deep), [deep, onDeep])
  useEffect(() => () => onDeep.current(false), [onDeep])
  useLaunched(
    async (s) => {
      if (loaded) {
        await s.delay(60)
        first.requestFocus()
      }
    },
    [loaded, page],
  )

  const heroAhead = useHeroAhead()
  // The rows below and above the one you are on: their pictures are fetched before they come on screen, not
  // as they do. Above too: those were shown before, but memory lets go of them while you are further down.
  // (LocalLook.current.wideFocus: the wide look is the only look here, see the memory "no look settings".)
  const widen = true
  // Where each row stands (the tile you were on in it), by row id. remember(kind, service): per page.
  const rowAt = perPage.rowAt
  useEffect(() => {
    const l = rows
    if (l == null) return
    const i = l.findIndex((r) => r.id === lastRow)
    // The rows next to it first. The ones after that only when nothing nearer waits, so there can be more of them.
    for (const d of ROWS_AHEAD) {
      const r = l[i + d]
      if (r) warmRow(r, widen, rowAt.get(r.id) ?? r.start, Math.abs(d) === 1 ? Ahead.Near : Ahead.Far)
    }
  }, [rows, lastRow]) // eslint-disable-line react-hooks/exhaustive-deps

  const { pageTint, box: railsBox } = useRowsTint()

  const lastRowAsked = useRef<string | null>(null)
  const list = rows
  const fallback = list?.find((r) => r.cards.length > 0)?.cards[0] ?? null
  const holdsRef = useLatest(list)
  const enter = useMemo(
    () => ({ requester: focus, enter: () => (latest.current.lastRow != null && holdsRef.current != null && holds(holdsRef.current, lastId[0]) ? restore : first) }),
    [focus, restore, first, lastId, latest, holdsRef],
  )
  // After the step: the page draws again for it, and the slide to that row should not wait for that.
  const setLastRow = (id: string) => {
    if (latest.current.lastRow !== id || lastRowAsked.current !== id) afterStep(lastRowAsked, () => setSt((o) => (o.page === page && o.lastRow !== id ? { ...o, lastRow: id } : o)))
    lastRowAsked.current = id
  }

  // The same functions for every drawing: a step to another row then draws two rows again, not all of them.
  const onFocus = useEvent((row: HomeRow, card: Card | null) => {
    if (card == null) return
    const at = row.cards.findIndex((x) => x.key === card.key)
    focused.value = card
    rowAt.set(row.id, Math.max(at, 0))
    heroAhead(row, card)
  })
  const onFocusId = useEvent((row: HomeRow, id: string) => {
    lastId[0] = id
    setLastRow(row.id)
  })
  const serviceLogo = useEvent((sv: Service) => serviceLogoOf(c, sv))
  const render = (i: number) => (
    <HomeRowItem row={list![i]} nav={nav} firstFocus={i === 0 ? first : null} restore={list![i].id === lastRow ? restore : null} onFocus={onFocus} onFocusId={onFocusId} serviceLogo={serviceLogo} />
  )

  return (
    <div className={css.screen} data-testid="home">
      <FocusedHero focused={focused} fallback={fallback} preview={active} showService={service == null} compact={deep} textShown={active} tintOut={pageTint} />
      <div ref={railsBox} className={css.rails + (deep ? ' ' + css.deep : '')} data-testid="home-rails">
        {list == null ? (c.homeRows.size > 0 ? <WaitingRows wide={false} /> : null) : list.length === 0 ? (
          <div className={'text-titleLarge ' + css.nothing}>{t('nothing_yet')}</div>
        ) : (
          <WithPivot pivot={ROW_TITLE_H + ROW_PAD_TOP}>
            <SavedRowLists.Provider value={perPage.rowLists}>
            <LazyColumn
              className={css.fill}
              state={listState}
              count={list.length}
              itemKey={(i) => (list[i].start > 0 ? list[i].id + '@' + list[i].start : list[i].id)}
              itemSize={(i) => rowHeight(list[i])}
              focus={enter}
              contentPadding={{ bottom: RAILS_H - 60 }}
              data-testid="home-rows"
            >
              {render}
            </LazyColumn>
            </SavedRowLists.Provider>
          </WithPivot>
        )}
      </div>
      {/* The logo only while the very first rows of this session are being made; a page switched to later
          shows its own rows at once (above), or their places until they are ready. */}
      {list == null && c.homeRows.size === 0 ? <Splash className={css.splashAt} /> : null}
    </div>
  )
})

/** The page colour, and the box of the rows that fade into it: [box] goes on the box, [pageTint] to the [Hero]. */
export function useRowsTint(): { pageTint: MutableStateFlow<string>; box: RefObject<HTMLDivElement> } {
  // The page colour, for the rows to fade the tile left of their ring into (LocalPageTint): set straight
  // on the rows' box as CSS variables, so a new colour does not rebuild the rows.
  const pageTint = useConst(() => new MutableStateFlow<string>(Ink.Bg))
  const box = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const paint = (colour: string) => {
      const el = box.current
      if (!el) return
      el.style.setProperty('--page-tint', colour)
      el.style.setProperty('--page-tint-clear', alpha(colour, 0))
    }
    paint(pageTint.value)
    return pageTint.subscribe(paint)
  }, [pageTint])
  return { pageTint, box }
}

/** What the big area needs for the tile the remote is on and the next few in its row, asked for just before they show. */
export function useHeroAhead(): (row: HomeRow, card: Card) => void {
  const c = useContainer()
  const scope = useScope()
  const waiting = useConst(() => [null] as (Scope | null)[])
  return useEvent((row: HomeRow, card: Card) => {
    const at = row.cards.findIndex((x) => x.key === card.key)
    // Its description and picture, and those of the next few, just before they show.
    const next = at < 0 ? [] : row.cards.slice(at, at + 4)
    c.prefetch.want(next.map((n) => n.key).filter((key) => SeriesList.idOf(key) === null))
    // Their big picture and logo into the image cache, so they are there when you stop.
    // Not while the ring is still running along the row: these are the largest
    // pictures there are, and decoding one for every tile passed kept the tiles'
    // own pictures waiting.
    waiting[0]?.cancel()
    waiting[0] = scope.launch(async (s) => {
      await s.delay(120)
      for (const n of next) {
        const big = n.backdrop ?? n.poster
        if (big != null) later(big)
        // Asked for the way TitleOrLogo asks, so the copy in memory is the one it uses.
        if (n.logo != null && n.logo.trim() !== '') later(sized(n.logo, 'w780')!)
      }
    })
  })
}

/** One row of the page, drawn again only when something of its own changes. */
const HomeRowItem = memo(function HomeRowItem(p: {
  row: HomeRow
  nav: Nav
  firstFocus: FocusRequester | null
  restore: FocusRequester | null
  onFocus: (row: HomeRow, card: Card | null) => void
  onFocusId: (row: HomeRow, id: string) => void
  serviceLogo: (service: Service) => string | null
}): JSX.Element {
  const { row, nav } = p
  return (
    <CardRow
      row={row}
      testId={'row-' + row.id}
      onFocus={(card) => p.onFocus(row, card)}
      // "Continue watching" carries on right away; every other tile opens its page.
      onClick={(card) => (row.id === 'continue' ? nav.resumeTitle(card.key) : nav.openTitle(card.key))}
      firstFocus={p.firstFocus}
      onService={nav.openService}
      onMore={
        row.id === CALENDAR_ROW
          ? () => nav.openBrowse(new BrowseArgs(row.title, new TitleQuery(), null, null, true))
          : row.more
            ? () => nav.openBrowse(new BrowseArgs(row.title, row.more!.copy({ limit: 60 })))
            : null
      }
      restore={p.restore}
      onFocusId={(id) => p.onFocusId(row, id)}
      serviceLogo={p.serviceLogo}
      start={row.start}
      ends={row.id.startsWith(FILM_SERIES)}
    />
  )
})

/** `maxHeight * 0.485f`: the rows' share of the screen while the bar shows (540 dp high). */
const RAILS_H = 540 * 0.485

/** A first guess of a row's height, dp (the list measures the real one). */
function rowHeight(row: HomeRow): number {
  const style = row.style ?? RowStyle.POSTER
  const tile = style === RowStyle.WIDE ? WIDE_H : style === RowStyle.SERVICES ? 104 : POSTER_H
  return ROW_TITLE_H + ROW_PAD_TOP + tile + ROW_PAD_BOTTOM
}

/** `serviceLogo(service, width)` of Components.kt: TMDB's logo of the service, when it is known. */
export function serviceLogoOf(c: { trends: { logos: { value: ReadonlyMap<Service, string> } } }, service: Service | null, width = 'w300'): string | null {
  if (service == null) return null
  // (Kotlin first looks for the owner's own logo files in the app's assets: none are shipped here.)
  const path = c.trends.logos.value.get(service)
  return path != null ? 'https://image.tmdb.org/t/p/' + width + path : null
}

/** Whether the tile "rowId/key" is (still) in [rows]. */
export function holds(rows: readonly HomeRow[], id: string | null): boolean {
  return (
    id != null &&
    rows.some((r) => id.startsWith(r.id + '/') && (r.cards.some((x) => r.id + '/' + x.key === id) || (r.services ?? []).some((s) => r.id + '/' + s.name === id)))
  )
}

/** The big area for the tile the remote is on ([fallback] before it has been on any). */
export function FocusedHero(p: { focused: MutableStateFlow<Card | null>; fallback: Card | null; preview: boolean; showService: boolean; compact: boolean; textShown: boolean; tintOut: MutableStateFlow<string> }): JSX.Element {
  const f = useFlowAfterStep(p.focused)
  return <Hero tile={f ?? p.fallback} preview={p.preview} showService={p.showService} compact={p.compact} textShown={p.textShown} tintOut={p.tintOut} />
}

/** Shown for the moment the first rows load: the mark eases in and the wordmark follows. */
export function Splash(p: { className?: string }): JSX.Element {
  const [on, setOn] = useState(false)
  useEffect(() => {
    // Two frames: drawn once at the start values before the transitions can run.
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setOn(true))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [])
  return (
    <div className={css.splash + (on ? ' ' + css.on : '') + (p.className ? ' ' + p.className : '')} data-testid="splash">
      <div className={css.splashMark}>
        <DrawableIcon name="ic_logo" size={84} />
      </div>
      <span className={'text-displayLarge ' + css.splashWord}>{'\u00a0\u00a0boschtv'}</span>
    </div>
  )
}

/**
 * Rest on a title for a moment and it starts playing, muted, where its artwork was. The rows stay
 * exactly where they are. Stops as soon as you move on, open something, or leave the screen.
 */
/** Where a preview of something not yet started begins: past the logos and opening titles. */
export const INTRO_SKIP_MS = 240_000

function Preview(p: { card: Card | null; sound: boolean; className: string }): JSX.Element | null {
  const c = useContainer()
  const [url, setUrl] = useState<string | null>(null)
  const startMs = useRef(INTRO_SKIP_MS)
  const lifecycle = useLifecycle()
  const key = p.card?.key ?? null
  useLaunched(
    async (s) => {
      setUrl(null)
      if (key == null) return
      await s.delay(2500)
      // Something this profile is in the middle of: show where they are, not the first episode.
      // Only the real player saves progress, so watching a preview never moves that spot.
      const resume = await s.guard(orNull(async () => inProgress(await c.library.progressOf(key))))
      const resumeUrl = resume != null ? await s.guard(orNull(() => c.catalog.resumeUrl(resume))) : null
      startMs.current = resumeUrl != null && resume != null && resume.positionMs > 0 ? Math.max(resume.positionMs - 3_000, 0) : INTRO_SKIP_MS
      // The screen can be left while the lines above wait (Home button, another app): starting now
      // would play sound behind whatever is on screen, with nothing left to stop it.
      if (lifecycle.currentState !== 'RESUMED' || Elsewhere.full(c.room)) return
      setUrl(resumeUrl ?? (await s.guard(orNull(() => c.catalog.previewUrl(key)))))
      await s.delay(30_000) // a taste, not the whole film: then back to the artwork
      setUrl(null)
    },
    [key],
  )
  // One stream at a time on this kind of line: the preview's connection is closed synchronously the
  // moment the screen is left, before the real player opens its own.
  // The player itself is kept from one preview to the next (making one takes a moment); between previews
  // it is stopped, which closes its connection. It is let go when the previews leave the screen.
  const holder = useRef<Engine | null>(null)
  const kill = () => {
    holder.current?.release()
    holder.current = null
    setUrl(null)
  }
  useLifecycleEventEffect('ON_PAUSE', kill)
  useEffect(
    () => () => {
      holder.current?.release()
      holder.current = null
    },
    [],
  )
  if (url == null) return null
  return <PreviewPlayer key={url} stream={url} startMs={startMs.current} sound={p.sound} holder={holder} onFail={() => setUrl(null)} className={p.className} />
}

function PreviewPlayer(p: { stream: string; startMs: number; sound: boolean; holder: { current: Engine | null }; onFail: () => void; className: string }): JSX.Element {
  const { stream, holder } = p
  const { room } = useContainer()
  const [showing, setShowing] = useState(false)
  const onFail = useLatest(p.onFail)
  const player = useMemo(() => {
    const e = holder.current ?? (holder.current = Playback.player(false))
    e.volume = p.sound ? 0.5 : 0 // half volume, or silent when switched off in Settings
    // setMediaItem(item, startMs): the start goes with the item.
    e.setMediaItem({ ...Playback.item(stream), startPositionMs: p.startMs })
    e.prepare()
    e.playWhenReady = true
    return e
  }, [stream]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // No subtitles in a preview (Kotlin turns the text tracks off).
    player.selectTrack('text', null)
    const first = player.renderedFirstFrame.collect(() => setShowing(true))
    const failed = player.error.subscribe((e) => {
      if (e != null) onFail.current()
    })
    // On a line with one stream a preview makes way for a device that watches, without a word.
    const others = room === undefined ? null : new Elsewhere(room, {
      quiet: () => true,
      stop: () => {
        if (holder.current === player) player.stop()
        onFail.current()
        return null
      },
      go: () => {},
    })
    const state = player.playbackState.subscribe((s) => others?.playback(s))
    return () => {
      first()
      failed()
      state()
      others?.leave()
      // Stop, not pause: stopping closes the connection, and the line allows only one.
      if (holder.current === player) player.stop()
    }
  }, [player, holder, onFail, room])

  // Many films carry black bars in the picture itself (a wide cinema image inside a 16:9 frame), and those
  // are zoomed out of view like the backdrops fill the area. The picture always fills the area, cropping
  // what falls outside ('zoom'); past the bars it is scaled up a little more.
  const [bars, setBars] = useState(0)
  const format_ = useFlow(player.videoFormat)
  const box = useRef<HTMLDivElement | null>(null)
  useLaunched(
    async (s) => {
      if (!showing) return
      for (const wait of [1_500, 3_500, 5_000]) {
        await s.delay(wait)
        const video = box.current?.querySelector('video') ?? null
        const px = video ? framePixels(video, 96, 54) : null
        if (!px) continue
        const b = letterbox(px, 96, 54)
        if (b != null) setBars((old) => (b > old ? b : old))
      }
    },
    [stream, showing],
  )
  let extra = 1
  const host = box.current
  if (bars > 0 && format_ && format_.width > 0 && format_.height > 0 && host && host.clientWidth > 0) {
    const w = host.clientWidth
    const h = host.clientHeight
    const crop = Math.max(w / format_.width, h / format_.height)
    extra = Math.max(w / format_.width, h / (format_.height * (1 - 2 * bars))) / crop
  }
  return (
    <div ref={box} className={p.className + ' ' + css.preview + (showing ? ' ' + css.on : '')} data-testid="hero-preview">
      <VideoSurface engine={player} mode="zoom" className={css.fill} style={extra !== 1 ? { transform: 'scale(' + extra + ')' } : undefined} />
    </div>
  )
}

/** A small copy of the frame on screen, or null when the TV or the server does not let a page read it. */
function framePixels(video: HTMLVideoElement, w: number, h: number): Uint8ClampedArray | null {
  try {
    const cv = document.createElement('canvas')
    cv.width = w
    cv.height = h
    const g = cv.getContext('2d')
    if (!g) return null
    g.drawImage(video, 0, 0, w, h)
    return g.getImageData(0, 0, w, h).data
  } catch (e) {
    return null
  }
}

/**
 * The share of the picture's height taken by black bars at the top (and as much at the bottom), from a
 * small copy of a frame (RGBA, [width] x [height]); null when there are none. A dark scene is not taken
 * for bars: they have to be equal at top and bottom, end sharply, and leave a picture with something in
 * it between them.
 */
export function letterbox(px: ArrayLike<number>, width: number, height: number): number | null {
  const dark = (y: number): boolean => {
    let max = 0
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4
      max = Math.max(max, Math.floor((px[i] + px[i + 1] + px[i + 2]) / 3))
    }
    return max < 28
  }
  const h = height
  let top = 0
  while (top < Math.floor(h / 3) && dark(top)) top++
  let bottom = 0
  while (bottom < Math.floor(h / 3) && dark(h - 1 - bottom)) bottom++
  if (top < 3 || bottom < 3 || Math.abs(top - bottom) > 2) return null
  if (dark(top + 1) || dark(Math.floor(h / 2))) return null // no sharp edge, or the whole picture is dark
  return Math.min(Math.min(top, bottom) / h, 0.2)
}
