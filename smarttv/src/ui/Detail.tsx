/**
 * ui/Detail.kt: a film's or a series' own page: the picture and the title, the buttons (play, versions,
 * trailer, My List, thumbs), seasons and episodes, who is in it, and more like this.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Genre, Service } from '../core/Taxonomy'
import { photoOf } from '../data/EpisodePhotos'
import { Card, toCard, backdrop as backdropOf, filmLength } from '../data/Catalog'
import type { Person } from '../data/Trends'
import { HomeRow } from '../data/Recommender'
import { resumeMs, rewatching } from '../data/Library'
import type { EpisodeEntity, TitleEntity } from '../data/db/Entities'
import { KIND_MOVIE } from '../data/db/Entities'
import { ContentIds, type ProgressEntity } from '../data/db/UserDatabase'
import { newEpisodes, newSeason } from '../data/NewEpisodes'
import { Watching } from '../data/Watching'
import { distinct, groupBy, minOfOrNull, sorted } from '../kit/collections'
import { useLifecycleEventEffect } from '../kit/activity'
import { focusEngine, type FocusNode, type FocusProps, type FocusRequester } from '../kit/focus/engine'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { afterStep } from '../kit/afterStep'
import { useConst, useFlow, useLaunched, useScope } from '../kit/hooks'
import { Image } from '../kit/Image'
import { Lines } from '../kit/Lines'
import { Key, type KeyEvent } from '../kit/keys'
import { LazyColumn, LazyRow, type ListInfo } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { DP } from '../kit/stage'
import { orDefault, orNull } from '../kit/scope'
import { Playback } from '../player/Playback'
import {
  CardRow,
  ChoiceRow,
  duration,
  EDGE,
  IconAction,
  MainButton,
  MetaLine,
  NavItem,
  pictureFades,
  railEdge,
  RowArrows,
  RingRow,
  RingRowState,
  updateRing,
  ROW_PAD_BOTTOM,
  ROW_PAD_TOP,
  ROW_TITLE_H,
  Tile,
  useContainer,
  WIDE_H,
  WIDE_W,
  WideCard,
  WithPivot,
} from './Components'
import { SidePanel } from './Notifications'
import { PanelButtons, PictureHeader } from './Popup'
import popup from './Popup.module.css'
import { WatchedPanel } from './WatchedPanel'
import { BrowseArgs, type Nav } from './Home'
import { TintLayer, TitleOrLogo, useDrift, useTint } from './HeroArt'
import { TitleQuery } from '../data/Catalog'
import { format, genreLine, plural, t, Texts, versionLabel } from './Texts'
import { alpha, Ink } from './Theme'
import css from './Detail.module.css'

/** "Season 5 · 2001", or "Season 5" when the year is not known. */
export function seasonLabel(season: number, year: number | null | undefined): string {
  return t('season_n', season) + (year != null ? ' · ' + year : '')
}

/**
 * `remember(key)`: another title starts the page over. [focus] lands on the play button. [back] is put on the
 * tile that opened a page over this one (an actor, a film in a row), so Back from that page lands on it again.
 */
export function DetailScreen(p: { key_: string; nav: Nav; focus: FocusRequester; back: FocusRequester; atEpisode?: boolean }): JSX.Element {
  return <Detail key={p.key_} {...p} />
}

function Detail(p: { key_: string; nav: Nav; focus: FocusRequester; back: FocusRequester; atEpisode?: boolean }): JSX.Element {
  const { key_: key, nav } = p
  const atEpisode = p.atEpisode ?? false
  const c = useContainer()
  const scope = useScope()
  const libraryVersion = useFlow(c.library.version)

  const [title, setTitle] = useState<TitleEntity | null>(null)
  const [loading, setLoading] = useState(true)
  const [episodes, setEpisodes] = useState<EpisodeEntity[]>([])
  const [progress, setProgress] = useState<Map<string, ProgressEntity>>(new Map())
  const [resume, setResume] = useState<[EpisodeEntity, number] | null>(null)
  /** Every episode seen: the last one. The page opens there, and Play offers to start over. */
  const [allSeen, setAllSeen] = useState<EpisodeEntity | null>(null)
  const [inList, setInList] = useState(false)
  const [liked, setLiked] = useState<boolean | null>(null)
  const [similar, setSimilar] = useState<Card[]>([])
  /** The other films of the film series this one is part of, in order of release, under the series' name. */
  const [series, setSeries] = useState<[string, Card[]] | null>(null)
  const [trailer, setTrailer] = useState<string | null>(null)
  /** Who is in it: asked of TMDB only when the Cast button is pressed, null until then. */
  const [cast, setCast] = useState<Person[] | null>(null)
  /** The Cast button is on: the people show in a row right under the buttons. Off again on every page. */
  const [showCast, setShowCast] = useState(false)
  const [season, setSeason] = useState(-1)
  /** A season chosen with the remote stays; until then the page follows the episode list as it comes in. */
  const seasonPicked = useRef(false)
  /** All seasons as a list, for a series with many of them. */
  const [seasonList, setSeasonList] = useState(false)
  /** The seasons, to tick off without playing them ([WatchedPanel]). */
  const [marking, setMarking] = useState(false)
  const markButton = useFocusRequester()
  /** The episode OK was held on: what can be done with it, on the right. */
  const [held, setHeld] = useState<EpisodeEntity | null>(null)
  const [heldMenu, setHeldMenu] = useState(false)
  const heldTile = useFocusRequester()
  const seasonTab = useFocusRequester()
  // The year each season was first shown, where the provider says.
  const seasonYears = useMemo(() => {
    const years = new Map<number, number>()
    groupBy(episodes.filter((it) => it.airedYear > 0), (it) => it.season).forEach((l, s) => years.set(s, minOfOrNull(l, (it) => it.airedYear) as number))
    return years
  }, [episodes])
  /** Episodes added lately (a new season): marked NEW, and the page opens on their season. */
  const fresh = useMemo(() => newEpisodes(episodes), [episodes])
  const playFocus = p.focus
  /** What opened the page that is over this one now: "cast/<person>", "series" or "similar". */
  const [opened, setOpened] = useState<string | null>(null)
  /** The episode being watched, for landing on it when coming back from the player. */
  const episodeFocus = useFocusRequester()
  const [inRows, setInRows] = useState(false)
  /** Set once focus has been in the rows: only then does entering the buttons mean "coming up from below". */
  const inRowsBefore = useRef(false)
  const [titleLines, setTitleLines] = useState(1)
  const [attempt, setAttempt] = useState(0)
  const buttonsHadFocus = useRef(false)
  const listState = useConst(() => new LazyListState())
  // The cast row goes in above the others: the rows go to the top with it, or it would come in out of sight.
  useEffect(() => {
    if (showCast && cast !== null) void listState.scrollToItem(0)
  }, [showCast, cast])

  useLaunched(async (s) => {
    setLoading(true)
    let tt = await s.guard(c.catalog.title(key)) // instant, from the local catalog
    setTitle(tt)
    setInList(await s.guard(c.library.inList(key)))
    setLiked(await s.guard(c.library.rating(key)))
    setEpisodes(await s.guard(c.catalog.episodes(key)))
    if (attempt === 0 && !atEpisode) {
      await s.delay(80)
      playFocus.requestFocus()
    }
    tt = (await s.guard(c.catalog.detail(key))) ?? tt // then plot, cast and a fresh episode list
    setTitle(tt)
    // The provider's description is often English only: TMDB may have it in the viewer's language
    // (and the poster, genres and picture), when that was not looked up yet.
    if (await s.guard(orDefault(false, () => c.trends.lookUpOne(key)))) {
      tt = (await s.guard(c.catalog.title(key))) ?? tt
      setTitle(tt)
      // Its page was read while it went by another film's name: read again ([Trends.lookUpOne]).
      if (tt?.detailAt === 0) {
        tt = (await s.guard(c.catalog.detail(key))) ?? tt
        setTitle(tt)
      }
    }
    setEpisodes(await s.guard(c.catalog.episodes(key)))
    setLoading(false)
    // What each of a film's versions is, so the player's list has their names at once. Not next to a stream.
    const film = tt
    if (film?.kind === KIND_MOVIE) s.launch(() => c.catalog.askFiles(film, () => !Watching.active))
    setSeries(await s.guard(orNull(() => c.recommender.filmSeries(key))))
    if (tt) setSimilar(await s.guard(c.recommender.similar(toCard(tt))))
    setTrailer(await s.guard(orNull(() => c.trends.trailer(key))))
  }, [key, attempt])
  useLaunched(async (s) => {
    const prog = new Map((await s.guard(c.library.progressOf(key))).map((it) => [it.contentId, it] as [string, ProgressEntity]))
    setProgress(prog)
    const r = await s.guard(c.library.resumePoint(key))
    const all = await s.guard(c.library.seenAllOf(key))
    setResume(r)
    setAllSeen(all)
    if (!seasonPicked.current || episodes.every((it) => it.season !== season)) {
      // Not watched here yet but a new season is in: open on that, not on season 1. Watching it
      // already: the season of the episode you are at (that is the new one once you are caught up); all of it
      // seen: the last season, not back to the first.
      const newSeasonNo = minOfOrNull(episodes.filter((it) => fresh.has(it.id) && !prog.has(ContentIds.of(it))), (it) => it.season)
      setSeason((prog.size === 0 ? newSeasonNo : null) ?? (all ?? r?.[0])?.season ?? newSeasonNo ?? episodes[0]?.season ?? -1)
    }
  }, [key, libraryVersion, episodes.length])

  // Back from the player: on the episode being watched when this page was opened from "Continue watching"
  // (and it is a series), otherwise on the play button.
  const landOnEpisode = atEpisode && episodes.length > 0
  useLifecycleEventEffect('ON_RESUME', () => {
    setHeld(null) // back from the player: the row may go to the episode you are at now
    if (!landOnEpisode || !episodeFocus.requestFocus()) playFocus.requestFocus()
  })
  const t0 = title
  const bg = useTint(t0 ? backdropOf(t0) ?? t0.poster : null, Ink.Bg)
  const chosenAll = useFlow(Playback.Quality.chosen)

  const headerHeight = inRows && titleLines > 1 ? 174 : inRows ? 134 : titleLines > 1 ? 344 : 304
  // The header takes its new height at once and the list underneath slides to its new place: only a transform moves.
  const listBox = useRef<HTMLDivElement | null>(null)
  const was = useRef(headerHeight)
  useLayoutEffect(() => {
    const d = was.current - headerHeight
    was.current = headerHeight
    const el = listBox.current
    if (d === 0 || !el) return
    el.style.transition = 'none'
    el.style.transform = 'translate3d(0,' + d * DP + 'px,0)'
    void el.offsetWidth
    el.style.transition = 'transform 300ms cubic-bezier(0.4, 0, 0.2, 1)'
    el.style.transform = 'translate3d(0,0,0)'
  }, [headerHeight])

  const pageStyle = { '--page-tint': bg, '--page-tint-clear': alpha(bg, 0) } as Record<string, string | undefined>
  const driftRef = useDrift(t0 ? backdropOf(t0) ?? t0.poster : null)

  // Nothing painted until the title is read (a moment): the page fades in over the one underneath.
  if (!t0) return <div className={css.page} />
  const backdrop = backdropOf(t0) ?? t0.poster

  const seasons = sorted(distinct(episodes.map((it) => it.season)))
  const isMovie = t0.kind === KIND_MOVIE
  const movieProgress = progress.get(ContentIds.movie(t0.key))

  // ---- the header ----
  const unseen = new Set(Array.from(fresh).filter((id) => episodes.find((it) => it.id === id) != null && progress.get(ContentIds.of(episodes.find((it) => it.id === id)!))?.finished !== true))
  const news = unseen.size === 0 ? null : newSeason(episodes, fresh) != null ? t('new_season').toUpperCase() : t('new_episodes').toUpperCase()
  const eyebrow = [...(news ? [news] : []), t(isMovie ? 'kind_movie' : 'kind_series').toUpperCase(), ...Service.of(t0.services).slice(0, 2).map((it) => it.label.toUpperCase())].join(' · ')
  const seasonCount = distinct(episodes.map((it) => it.season)).length

  const buttons: ReactNode[] = []
  if (isMovie) {
    const pr = movieProgress && resumeMs(movieProgress) > 0 ? movieProgress : null
    const left = pr ? Math.floor((pr.durationMs - pr.positionMs) / 60_000) : 0
    buttons.push(
      <MainButton key="play" text={pr ? t('continue_left', duration(left * 60)) : t('play')} onClick={() => Playback.title(t0.key)} focus={{ requester: playFocus }} icon="PlayArrow" />,
    )
    if (pr) buttons.push(<IconAction key="restart" icon="Replay" label={t('from_start')} onClick={() => Playback.title(t0.key, null, null, null, true)} />)
    c.catalog.versions(t0).slice(1).forEach((v) => {
      buttons.push(<MainButton key={'v' + v.streamId} text={versionLabel(v.label)} onClick={() => Playback.title(t0.key, null, v.streamId, v.container)} primary={false} />)
    })
  } else {
    const r = resume
    const label =
      // Nothing came back: the provider did not answer. Offer another try rather than claim there is nothing.
      r === null ? (loading || episodes.length > 0 ? t('loading') : t('play')) : allSeen !== null ? t('from_start') : r[1] > 0 ? t('continue_ep', r[0].season, r[0].number) : progress.size > 0 ? t('next_ep', r[0].season, r[0].number) : t('play_ep', r[0].season, r[0].number)
    buttons.push(
      <MainButton
        key="play"
        text={label}
        onClick={() => {
          if (r !== null) Playback.title(t0.key, r[0].id)
          else if (!loading) setAttempt(attempt + 1)
        }}
        focus={{ requester: playFocus }}
        icon={allSeen !== null ? 'Replay' : 'PlayArrow'}
      />,
    )
    // A sharper listing in the same language ("4K"): a choice for the whole series, on or off,
    // remembered. With it on, Play, every episode below and the next episodes all play from there.
    // Without a choice, the sharpest this TV shows is on by itself; turning it off sticks.
    const stored = chosenAll.get(t0.key)
    const pick = stored === Playback.Quality.REGULAR ? null : stored === undefined ? Playback.sharpest(c.catalog, t0)?.streamId ?? null : stored
    c.catalog.versions(t0).slice(1).forEach((v) => {
      const on = pick === v.streamId
      buttons.push(
        <MainButton key={'v' + v.streamId} text={versionLabel(v.label)} onClick={() => Playback.Quality.choose(t0.key, on ? Playback.Quality.REGULAR : v.streamId)} primary={false} icon={on ? 'Check' : undefined} />,
      )
    })
  }
  // Only when there is one: from the provider, or TMDB's official trailer.
  if (trailer !== null) {
    const id = trailer
    buttons.push(<IconAction key="trailer" icon="Movie" label={t('trailer')} onClick={() => Playback.trailer(id, t0.name, backdrop)} />)
  }
  // Who is in it, only when wanted: the row comes under the buttons, pressed again it goes.
  if (c.trends.knowsCast(key)) {
    buttons.push(
      <IconAction
        key="cast"
        icon="Group"
        label={t('cast')}
        onClick={() => {
          const on = !showCast
          setShowCast(on)
          if (on && cast === null) scope.launch(async () => setCast(await orDefault<Person[]>([], () => c.trends.cast(key))))
        }}
        active={showCast}
      />,
    )
  }
  buttons.push(
    <IconAction
      key="list"
      icon={inList ? 'BookmarkAdded' : 'BookmarkAdd'}
      label={inList ? t('in_my_list') : t('tab_my_list')}
      onClick={() => scope.launch(async () => setInList(await c.library.toggleList(t0.key)))}
    />,
  )
  // Seen before, somewhere else: all of it ticked off, or some seasons.
  if (!isMovie) {
    buttons.push(
      <IconAction
        key="watched"
        icon="Check"
        label={t('mark_watched')}
        onClick={() => setMarking(true)}
        active={episodes.length > 0 && episodes.every((it) => progress.get(ContentIds.of(it))?.finished === true)}
        focus={{ requester: markButton }}
      />,
    )
  }
  buttons.push(
    <IconAction
      key="like"
      icon="ThumbUp"
      label={t('like')}
      onClick={() => {
        const next = liked === true ? null : true
        setLiked(next)
        scope.launch(async () => c.library.rate(t0.key, next))
      }}
      active={liked === true}
    />,
    <IconAction
      key="dislike"
      icon="ThumbDown"
      label={t('dislike')}
      onClick={() => {
        const next = liked === false ? null : false
        setLiked(next)
        scope.launch(async () => c.library.rate(t0.key, next))
      }}
      active={liked === false}
    />,
  )

  // The buttons may run wider than the text column above them.
  // Coming up from the rows below: always the first button (Play / Continue), not the one that
  // happens to sit above the tile. Moving left and right inside the row is left alone.
  const buttonsFocus: FocusProps = {
    onFocusChanged: (f) => {
      if (f.hasFocus && !buttonsHadFocus.current && inRowsBefore.current) playFocus.requestFocus()
      buttonsHadFocus.current = f.hasFocus
    },
  }

  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  // Who is in it, with their photo, when the Cast button is on: OK shows what else the catalog has with
  // them. First, so it shows right under the button; nothing while TMDB is asked, words when it knows no one.
  if (showCast && cast !== null) {
    if (cast.length === 0) items.push({ key: 'cast', size: 40, node: <div className={'text-titleMedium ' + css.failed}>{t('no_cast')}</div> })
    else items.push({ key: 'cast', size: 6 + ROW_TITLE_H + ROW_PAD_TOP + 76 + 8 + 20 + 18 + ROW_PAD_BOTTOM, node: <CastRow cast={cast} nav={nav} opened={opened} back={p.back} onOpen={setOpened} /> })
  }
  if (episodes.length > 0) {
    items.push({
      key: 'seasons',
      size: 38,
      node: (
        <SeasonTabs
          seasons={seasons}
          season={season}
          episodes={episodes}
          fresh={fresh}
          progress={progress}
          seasonYears={seasonYears}
          seasonPicked={seasonPicked}
          seasonList={seasonList}
          seasonTab={seasonTab}
          onAll={() => setSeasonList(true)}
          onPick={(s) => {
            setSeason(s)
            seasonPicked.current = true
          }}
        />
      ),
    })
    items.push({
      key: 'episodes',
      size: 290,
      node: (
        <EpisodesRow
          key={'s' + season}
          titleKey={t0.key}
          episodes={episodes}
          season={season}
          current={allSeen !== null ? allSeen.id : resume ? resume[0].id : null}
          progress={progress}
          fresh={fresh}
          backdrop={backdrop}
          episodeFocus={episodeFocus}
          held={held}
          heldTile={heldTile}
          onHold={(e) => {
            setHeld(e)
            setHeldMenu(true)
          }}
        />
      ),
    })
  }
  // The episodes did not come (the provider did not answer): say so in words; Play tries again.
  if (!isMovie && episodes.length === 0 && !loading) {
    items.push({ key: 'failed', size: 40, node: <div className={'text-titleMedium ' + css.failed}>{t('episodes_failed')}</div> })
  }
  if (series !== null) {
    const [name, films] = series
    items.push({
      key: 'series',
      size: 6 + ROW_TITLE_H + 8 + 177 + 10,
      node: (
        // The same box as "More like this" below: 6 dp above the row.
        <div className={css.similar}>
          <CardRow
            row={new HomeRow('series', name, films)}
            onFocus={() => {}}
            onClick={(card) => {
              setOpened('series')
              nav.openTitle(card.key)
            }}
            restore={opened === 'series' ? p.back : null}
          />
        </div>
      ),
    })
  }
  if (similar.length >= 5) {
    items.push({
      key: 'similar',
      size: 6 + ROW_TITLE_H + 8 + 177 + 10,
      node: (
        <div className={css.similar}>
          <CardRow
            row={new HomeRow('similar', t('more_like_this'), similar)}
            onFocus={() => {}}
            onClick={(card) => {
              setOpened('similar')
              nav.openTitle(card.key)
            }}
            restore={opened === 'similar' ? p.back : null}
          />
        </div>
      ),
    })
  }

  const listFocus: FocusProps = {
    onFocusChanged: (f) => {
      if (f.hasFocus) inRowsBefore.current = true
      const inside = f.hasFocus
      afterStep(inRowsBefore, () => setInRows(inside)) // the header folds up once the step is on screen
    },
    // Up from the top row goes back to the play button (which also expands the header again).
    onPreviewKey: (e: KeyEvent) => {
      if (e.action === 'down' && e.key === Key.DPAD_UP) {
        if (!focusEngine.moveFocus('up')) playFocus.requestFocus()
        return true
      }
      return false
    },
  }

  const plot = t0.lPlot ?? t0.dPlot ?? t0.pPlot ?? (loading ? '' : t('no_description'))
  return (
    <div className={css.page} style={pageStyle}>
      <div className={css.tintHost}>
        <TintLayer colour={bg} />
      </div>
      {backdrop ? (
        <div className={css.backdrop}>
          <div ref={driftRef} className={css.drift}>
            <Image src={backdrop} scale="crop" position="center top" crossfade={120} className={css.backdropImage} />
          </div>
        </div>
      ) : null}
      <div style={pictureFades(0.66, 0.665, [[0, bg], [0.32, bg], [0.62, alpha(bg, 0.35)], [1, alpha(bg, 0)]], [[0.3, alpha(bg, 0)], [0.66, bg]])} />

      {/* The header never scrolls; only the episodes / "more like this" area underneath does. */}
      <div className={css.column}>
        {/* Full header while you are on its buttons; once you move down into seasons and episodes it
            collapses to the title line so the list gets the room. Going back up expands it again.
            The full header leaves room for the line that names the focused button. */}
        <div className={css.header} style={{ height: headerHeight * DP + 'px' }} data-collapsed={inRows ? '' : undefined}>
          <div className={css.headerText}>
            <div className={'text-labelSmall lines ' + css.eyebrow}>{eyebrow}</div>
            <TitleOrLogo title={t0.name} logo={t0.tLogo} textClass="text-displayMedium" color={Ink.Text} onLines={(n) => setTitleLines(n === 0 ? 2 : n)} />
            <MetaLine
              parts={[
                t0.year?.toString(),
                duration(isMovie ? filmLength(t0.durationSecs, t0.tRuntime, movieProgress?.durationMs ?? null) : t0.durationSecs),
                seasonCount > 0 ? plural('n_seasons', seasonCount) : null,
                t0.rating > 0 ? format(Texts.language, '★ %.1f', [t0.rating]) : null,
                genreLine(Genre.of(t0.genres).map((g) => g.name)),
              ]}
            />
            <Lines max={3} className={'text-bodyLarge wrap ' + css.plot}>{plot}</Lines>
            {t0.actors != null ? <div className={'text-bodyMedium ' + css.cast}>{t('with_cast', t0.actors)}</div> : null}
            <FocusGroup className={css.buttons} focus={buttonsFocus}>
              {buttons}
            </FocusGroup>
          </div>
        </div>
        <div ref={listBox} className={css.listBox}>
          {/* The pivot leaves room for the season buttons above the episode that has focus. */}
          <WithPivot pivot={64}>
            <LazyColumn
              className={css.list}
              count={items.length}
              itemKey={(i) => items[i].key}
              itemSize={(i) => items[i].size}
              contentPadding={{ top: 4, bottom: 260 }}
              focus={listFocus}
              state={listState}
            >
              {(i) => items[i].node}
            </LazyColumn>
          </WithPivot>
        </div>
      </div>
      {held && heldMenu ? (
        <EpisodeMenu
          e={held}
          watched={progress.get(ContentIds.of(held))?.finished === true}
          onPlay={() => Playback.title(t0.key, held.id)}
          // The panel lets the remote out only once it is gone: then the tile gets it back.
          onDone={() => {
            setHeldMenu(false)
            setTimeout(() => heldTile.requestFocus(), 60)
          }}
        />
      ) : null}
      {marking ? (
        <WatchedPanel
          library={c.library}
          titleKey={t0.key}
          name={t0.name}
          onDone={() => {
            setMarking(false)
            setTimeout(() => markButton.requestFocus(), 60)
          }}
        />
      ) : null}
      {seasonList ? (
        <SeasonList seasons={seasons} season={season} episodes={episodes} seasonYears={seasonYears} onDone={() => setSeasonList(false)} onPick={(s) => { setSeason(s); seasonPicked.current = true; setSeasonList(false) }} />
      ) : null}
    </div>
  )
}

// ---- the seasons ---------------------------------------------------------------------------------

/**
 * The season tabs. Many seasons (South Park has 26): "All seasons" first opens them as a list, and the row goes
 * round, so Left on the first season reaches the last one.
 */
function SeasonTabs(p: {
  seasons: number[]
  season: number
  episodes: EpisodeEntity[]
  fresh: ReadonlySet<string>
  progress: ReadonlyMap<string, ProgressEntity>
  seasonYears: ReadonlyMap<number, number>
  seasonPicked: { current: boolean }
  seasonList: boolean
  seasonTab: FocusRequester
  onAll: () => void
  onPick: (season: number) => void
}): JSX.Element {
  const { seasons, season } = p
  const scope = useScope()
  const many = seasons.length > 6
  const tabs = useConst(() => new LazyListState())
  const firstTab = useFocusRequester()
  const lastTab = useFocusRequester()
  const count = seasons.length + (many ? 1 : 0)
  const around = (toEnd: boolean) =>
    scope.launch(async (s) => {
      await tabs.scrollToItem(toEnd ? count - 1 : 0)
      await s.delay(60)
      ;(toEnd ? lastTab : firstTab).requestFocus()
    })
  // The season chosen in the list: the row shows it, with the remote on it.
  useLaunched(async (s) => {
    if (p.seasonList) return
    const i = seasons.indexOf(season)
    if (i < 0 || !p.seasonPicked.current) return
    await tabs.scrollToItem(i + (many ? 1 : 0))
    await s.delay(60)
    p.seasonTab.requestFocus()
  }, [p.seasonList])
  const tab = (index: number): ReactNode => {
    if (many && index === 0) {
      return (
        <NavItem
          label={t('all_seasons')}
          selected={false}
          icon="List"
          focus={{
            requester: firstTab,
            onPreviewKey: (e) => {
              if (e.action === 'down' && e.key === Key.DPAD_LEFT) {
                around(true)
                return true
              }
              return false
            },
          }}
          onClick={p.onAll}
        />
      )
    }
    const i = index - (many ? 1 : 0)
    const s = seasons[i]
    const isNew = p.episodes.some((it) => it.season === s && p.fresh.has(it.id) && p.progress.get(ContentIds.of(it))?.finished !== true)
    const first = i === 0 && !many
    const last = i === seasons.length - 1
    const requesters: FocusRequester[] = []
    if (first) requesters.push(firstTab)
    if (last) requesters.push(lastTab)
    if (s === season) requesters.push(p.seasonTab)
    return (
      <NavItem
        label={seasonLabel(s, p.seasonYears.get(s))}
        selected={s === season}
        dot={isNew}
        focus={{
          requester: requesters,
          onPreviewKey: (e) => {
            if (e.action !== 'down') return false
            if (first && e.key === Key.DPAD_LEFT) {
              around(true)
              return true
            }
            if (last && e.key === Key.DPAD_RIGHT) {
              around(false)
              return true
            }
            return false
          },
        }}
        onClick={() => p.onPick(s)}
      />
    )
  }
  // Tabs, as in the menu bar: a line under the season that is open, white only where the remote is.
  return (
    <LazyRow
      className={css.tabs}
      state={tabs}
      count={count}
      itemKey={(i) => (many && i === 0 ? 'all' : seasons[i - (many ? 1 : 0)])}
      itemSize={() => 110}
      spacing={4}
      contentPadding={{ start: EDGE - 14, end: EDGE - 14 }}
    >
      {tab}
    </LazyRow>
  )
}

/** The seasons as a list on the right, for a series with many of them. */
function SeasonList(p: {
  seasons: number[]
  season: number
  episodes: EpisodeEntity[]
  seasonYears: ReadonlyMap<number, number>
  onDone: () => void
  onPick: (season: number) => void
}): JSX.Element {
  const first = useFocusRequester()
  const last = useFocusRequester()
  const top = useFocusRequester()
  const { seasons, season } = p
  return (
    <SidePanel title={plural('n_seasons', seasons.length)} onDone={p.onDone} first={first} icon="List" startAt={Math.max(0, seasons.indexOf(season))} top={top} last={last}>
      {seasons.map((s, i) => {
        const n = p.episodes.filter((it) => it.season === s).length
        const requesters: FocusRequester[] = []
        // The open season takes the focus; Up on the first goes to the last and back round.
        if (s === season) requesters.push(first)
        if (i === seasons.length - 1) requesters.push(last)
        if (i === 0) requesters.push(top)
        const year = p.seasonYears.get(s)
        return (
          <ChoiceRow
            key={s}
            text={t('season_n', s)}
            selected={s === season}
            onClick={() => p.onPick(s)}
            focus={{ requester: requesters }}
            detail={[year != null ? String(year) : null, plural('n_episodes', n)].filter((x): x is string => x != null).join(' · ')}
          />
        )
      })}
    </SidePanel>
  )
}

// ---- one episode ---------------------------------------------------------------------------------

/** Holding OK on an episode: play it, or set its checkmark by hand. The tile gets the remote back. */
function EpisodeMenu(p: { e: EpisodeEntity; watched: boolean; onPlay: () => void; onDone: () => void }): JSX.Element {
  const { e, watched } = p
  const c = useContainer()
  const first = useFocusRequester()
  return (
    <SidePanel
      title={e.number + '. ' + e.name}
      onDone={p.onDone}
      first={first}
      header={
        <PictureHeader
          title={e.number + '. ' + e.name}
          subtitle={[t('season_n', e.season), e.durationSecs > 0 ? duration(e.durationSecs) : null].filter((it) => it !== null).join(' · ')}
          picture={e.image ? <Image src={e.image} scale="crop" className={popup.fill} /> : null}
        />
      }
    >
      {[
        <PanelButtons
          key="buttons"
          first={first}
          buttons={[
            {
              label: t('play'),
              icon: 'PlayArrow',
              onClick: () => {
                p.onDone()
                p.onPlay()
              },
            },
            {
              label: t(watched ? 'mark_not_watched' : 'mark_watched'),
              icon: watched ? 'Replay' : 'Check',
              onClick: () => {
                c.scope.launch(() => (watched ? c.library.markNotWatched(e) : c.library.markWatched(e)))
                p.onDone()
              },
            },
          ]}
        />,
      ]}
    </SidePanel>
  )
}

// ---- the episodes --------------------------------------------------------------------------------

/** The episodes of the season in a row under one fixed ring, as the rows of the home screen: they slide under it. */
function EpisodesRow(p: {
  titleKey: string
  episodes: EpisodeEntity[]
  season: number
  current: string | null
  progress: ReadonlyMap<string, ProgressEntity>
  fresh: ReadonlySet<string>
  backdrop: string | null
  episodeFocus: FocusRequester
  held: EpisodeEntity | null
  heldTile: FocusRequester
  onHold: (e: EpisodeEntity) => void
}): JSX.Element {
  const c = useContainer()
  const photos = useFlow(c.episodePhotos.instead)
  const shown = useMemo(() => p.episodes.filter((it) => it.season === p.season), [p.episodes, p.season])
  const { current } = p
  // However the page was opened, the row starts at the episode you are at, not at the first one.
  const at = Math.max(0, shown.findIndex((it) => it.id === current))
  const rowState = useConst(() => new LazyListState(at))
  // The same fixed ring as the rows on the home screen: the episodes slide under it.
  const ring = useConst(() => new RingRowState())
  const put = useRef(false)
  useLaunched(() => {
    // An episode ticked off in its menu: the row does not slide away under the remote.
    const ticked = p.held !== null && put.current
    put.current = true
    if (ring.focused || ticked) return
    ring.pos = at // coming down from the buttons lands on it too
    updateRing(ring)
    void rowState.scrollToItem(at)
  }, [current, p.season])
  const count = shown.length
  const focus = useMemo<FocusProps>(() => ({ enter: () => (ring.enterHeld ? ring.requesterFor(ring.pos) : undefined) }), [ring])
  const onFocusItem = (pos: number, _node: FocusNode) => {
    ring.pos = pos
    ring.focused = true
    updateRing(ring)
  }
  const onFocusLeft = () => {
    ring.focused = false
    updateRing(ring)
  }
  const onInfo = (info: ListInfo) => {
    ring.viewport = info.viewport / DP
    if (info.focused < 0) ring.focused = false
  }
  const tile = (index: number): ReactNode => {
    const e = shown[index]
    const pr = p.progress.get(ContentIds.of(e))
    const frac = pr ? (pr.finished && !rewatching(pr) ? 1 : pr.durationMs > 0 ? pr.positionMs / pr.durationMs : 0) : null
    const card = new Card(
      e.id, 1, e.number + '. ' + e.name, null, null, p.backdrop, 0, 0, 0, 0, 0, 0, e.plot, frac,
      [duration(e.durationSecs) || null, pr?.finished === true ? t('watched') : null].filter((x): x is string => x != null).join(' · ') || null,
      photoOf(e, photos) ?? p.backdrop,
    )
    const requesters: FocusRequester[] = [ring.requesterFor(index)]
    if (e.id === current) requesters.push(p.episodeFocus)
    if (e.id === p.held?.id) requesters.push(p.heldTile)
    return (
      <WideCard
        card={card}
        onClick={() => Playback.title(p.titleKey, e.id)}
        onLongClick={() => p.onHold(e)}
        focus={railEdge(index, count, { requester: requesters })}
        description={e.plot}
        framed
        isNew={p.fresh.has(e.id) && pr === undefined}
        seen={pr?.finished === true}
        onMissing={() => c.episodePhotos.missing(e)}
      />
    )
  }
  return (
    <div>
      <RingRow count={count} loops={false} tileW={WIDE_W} tileH={WIDE_H} top={12} state={ring}>
        <WithPivot pivot={EDGE}>
          <LazyRow
            state={rowState}
            count={count}
            itemKey={(i) => shown[i].id}
            itemSize={WIDE_W}
            spacing={12}
            contentPadding={{ start: EDGE, end: EDGE, top: 12, bottom: 8 }}
            focus={focus}
            onFocusItem={onFocusItem}
            onFocusLeft={onFocusLeft}
            onInfo={onInfo}
          >
            {tile}
          </LazyRow>
        </WithPivot>
        <RowArrows ring={ring} count={count} top={12} tileH={WIDE_H} />
      </RingRow>
    </div>
  )
}

// ---- who is in it --------------------------------------------------------------------------------

function CastRow(p: { cast: Person[]; nav: Nav; opened: string | null; back: FocusRequester; onOpen: (id: string) => void }): JSX.Element {
  const { cast } = p
  return (
    <div className={css.castRow} data-row="cast">
      <div className={css.castTitleBox}>
        <span className={'text-titleLarge ' + css.castTitle}>{t('cast')}</span>
      </div>
      <WithPivot pivot={EDGE}>
        <LazyRow
          count={cast.length}
          itemKey={(i) => cast[i].id}
          itemSize={92}
          spacing={14}
          contentPadding={{ start: EDGE, end: EDGE, top: ROW_PAD_TOP, bottom: ROW_PAD_BOTTOM }}
        >
          {(i) => {
            const person = cast[i]
            return (
              <div className={css.person}>
                <Tile
                  onClick={() => {
                    p.onOpen('cast/' + person.id)
                    p.nav.openBrowse(new BrowseArgs(person.name, new TitleQuery(), person.id))
                  }}
                  className={css.photo}
                  shape={38}
                  focusRing={38}
                  scale={1}
                  ring={false}
                  focus={railEdge(i, cast.length, p.opened === 'cast/' + person.id ? { requester: p.back } : {})}
                >
                  <Image src={person.photo} alt={person.name} scale="crop" position="center top" />
                </Tile>
                <div className={'text-labelLarge ' + css.personName}>{person.name}</div>
                {person.role != null ? <div className={'text-bodyMedium ' + css.personRole}>{person.role}</div> : null}
              </div>
            )
          }}
        </LazyRow>
      </WithPivot>
    </div>
  )
}
