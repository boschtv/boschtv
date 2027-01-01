import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Genre } from '../core/Taxonomy'
import { photoOf } from '../data/EpisodePhotos'
import { backdrop as backdropOf, Card, filmLength, TitleQuery, toCard } from '../data/Catalog'
import type { EpisodeEntity, TitleEntity } from '../data/db/Entities'
import { KIND_MOVIE } from '../data/db/Entities'
import { ContentIds, type ProgressEntity } from '../data/db/UserDatabase'
import { FileInfos } from '../data/FileInfos'
import { newEpisodes } from '../data/NewEpisodes'
import type { Person } from '../data/Trends'
import { distinct, sorted } from '../kit/collections'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { orDefault, orNull } from '../kit/scope'
import { Playback } from '../player/Playback'
import type { PlayerActivity } from '../player/PlayerActivity'
import { useContainer } from '../ui/Components'
import { duration } from '../ui/Format'
import { BrowseArgs } from '../ui/Home'
import { format, genreLine, t, Texts, versionLabel } from '../ui/Texts'
import { EpisodeDownload, FilmDownload, SeasonDownload } from './Downloads'
import { useNav } from './nav'
import { Button, Chip, Edge, Empty, firstPicture, Icon, IconButton, Loading, PageBar, Picture, PictureTop, Poster, Progress, Row, Scroller, Sheet, SheetLine } from './parts'
import { WatchedLines } from './WatchedLines'
import { usePlayingHere } from './Player'
import { filmFile, filmWeight, weightLine } from './versions'
import css from './Detail.module.css'

/**
 * A film's or series' page, as the TV app's Detail screen but top to bottom for a finger: the picture and
 * title, Play, the small buttons, the plot, who is in it, the seasons and episodes, and more like this.
 * The data is asked for in the TV app's order: the catalog's own copy first (instant), then plot, cast and
 * fresh episodes, then the rows underneath.
 */
export function DetailPage(p: { titleKey: string }): JSX.Element {
  const key = p.titleKey
  const c = useContainer()
  const nav = useNav()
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
  /** The other films of the film series this one is part of, under the series' name. */
  const [series, setSeries] = useState<[string, Card[]] | null>(null)
  const [trailer, setTrailer] = useState<string | null>(null)
  /** Who is in it: asked of TMDB only when the Cast button is tapped, null until then. */
  const [cast, setCast] = useState<Person[] | null>(null)
  const [showCast, setShowCast] = useState(false)
  const [showVersions, setShowVersions] = useState(false)
  const [marking, setMarking] = useState(false)
  /** Counts what the provider said about the film's files: the sizes are drawn again. */
  const [, setFilesSaid] = useState(0)
  const [plotOpen, setPlotOpen] = useState(false)
  const [season, setSeason] = useState(-1)
  /** A season tapped stays; until then the page follows the episode list as it comes in. */
  const seasonPicked = useRef(false)
  const [attempt, setAttempt] = useState(0)
  const chosenAll = useFlow(Playback.Quality.chosen)
  // Its film playing small at the top: the film is where the picture was, and Play is its Pause.
  const here = usePlayingHere(key)

  useLaunched(async (s) => {
    setLoading(true)
    let tt = await s.guard(c.catalog.title(key)) // instant, from the local catalog
    setTitle(tt)
    setInList(await s.guard(c.library.inList(key)))
    setLiked(await s.guard(c.library.rating(key)))
    setEpisodes(await s.guard(c.catalog.episodes(key)))
    tt = (await s.guard(c.catalog.detail(key))) ?? tt // then plot, cast and a fresh episode list
    setTitle(tt)
    // The provider's description is often English only: TMDB may have it in the viewer's language.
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
    setSeries(await s.guard(orNull(() => c.recommender.filmSeries(key))))
    if (tt) setSimilar(await s.guard(c.recommender.similar(toCard(tt))))
    setTrailer(await s.guard(orNull(() => c.trends.trailer(key))))
  }, [key, attempt])

  const fresh = useMemo(() => newEpisodes(episodes), [episodes])
  const seasons = useMemo(() => sorted(distinct(episodes.map((it) => it.season))), [episodes])
  // What depends on the library: back from the player this shows how far it got.
  useLaunched(async (s) => {
    const prog = new Map((await s.guard(c.library.progressOf(key))).map((it) => [it.contentId, it] as [string, ProgressEntity]))
    setProgress(prog)
    const r = await s.guard(c.library.resumePoint(key))
    const all = await s.guard(c.library.seenAllOf(key))
    setResume(r)
    setAllSeen(all)
    setInList(await s.guard(c.library.inList(key)))
    setLiked(await s.guard(c.library.rating(key)))
    if (!seasonPicked.current || episodes.every((it) => it.season !== season)) {
      // Not watched here yet but a new season is in: open on that. Watching already: the season you are at; all of
      // it seen: the last one, not back to the first.
      const fresher = episodes.filter((it) => fresh.has(it.id) && !prog.has(ContentIds.of(it))).map((it) => it.season)
      const newSeasonNo = fresher.length > 0 ? Math.min(...fresher) : null
      setSeason((prog.size === 0 ? newSeasonNo : null) ?? (all ?? r?.[0])?.season ?? newSeasonNo ?? episodes[0]?.season ?? -1)
    }
  }, [key, libraryVersion, episodes.length])

  // How large the film is, before it is played. A question about the file, not for it: the provider's one connection
  // stays free. After the page's own questions, which may have answered it.
  const film = title !== null && title.kind === KIND_MOVIE ? title : null
  const playsFile = film === null ? null : filmFile(c, film, progress.get(ContentIds.movie(film.key))?.streamId ?? null)
  useLaunched(async (s) => {
    if (loading || playsFile === null || c.catalog.files.get(FileInfos.film(playsFile.streamId)).asked) return
    if (await s.guard(c.catalog.askFile(playsFile.streamId))) setFilesSaid((n) => n + 1)
  }, [loading, playsFile?.streamId])
  useLaunched(async (s) => {
    if (showVersions && film !== null) await s.guard(c.catalog.askFiles(film, () => s.active, () => s.active && setFilesSaid((n) => n + 1)))
  }, [showVersions])

  // The chosen season may be far along the line of them.
  const chips = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const line = chips.current
    const chip = line?.children[seasons.indexOf(season)] as HTMLElement | undefined
    if (line && chip) line.scrollLeft = chip.offsetLeft - (line.clientWidth - chip.offsetWidth) / 2
  }, [season, seasons])

  const t0 = title
  if (!t0) {
    return (
      <Scroller>
        <PageBar />
        {loading ? <Loading /> : <Empty text={t('no_description')} />}
      </Scroller>
    )
  }

  const backdrop = firstPicture(backdropOf(t0), t0.poster)
  const isMovie = t0.kind === KIND_MOVIE
  const movieProgress = progress.get(ContentIds.movie(t0.key))
  const versions = c.catalog.versions(t0).slice(1)
  const filmSecs = filmLength(t0.durationSecs, t0.tRuntime, movieProgress?.durationMs ?? null)
  const plot = t0.lPlot ?? t0.dPlot ?? t0.pPlot ?? (loading ? '' : t('no_description'))
  const people = [t0.director, t0.actors != null ? t('with_cast', t0.actors) : null].filter((x): x is string => !!x)

  // Play and, under it, "From the start" when there is something to continue.
  let playLabel: string
  let onPlay: () => void
  let restart = false
  if (isMovie) {
    const pr = movieProgress && !movieProgress.finished && movieProgress.positionMs > 0 ? movieProgress : null
    const left = pr ? Math.floor((pr.durationMs - pr.positionMs) / 60_000) : 0
    playLabel = pr ? t('continue_left', duration(left * 60)) : t('play')
    onPlay = () => Playback.title(t0.key)
    restart = pr !== null
  } else {
    const r = resume
    // Nothing came back: the provider did not answer. Offer another try rather than claim there is nothing.
    playLabel =
      allSeen !== null ? t('from_start') : r === null ? (loading || episodes.length > 0 ? t('loading') : t('play')) : r[1] > 0 ? t('continue_ep', r[0].season, r[0].number) : progress.size > 0 ? t('next_ep', r[0].season, r[0].number) : t('play_ep', r[0].season, r[0].number)
    onPlay = () => {
      if (r !== null) Playback.title(t0.key, r[0].id)
      else if (!loading) setAttempt(attempt + 1)
    }
  }

  // A series' sharper listing is a choice for the whole series, as on the TV; a film's copies just play.
  const stored = chosenAll.get(t0.key)
  const picked = stored === Playback.Quality.REGULAR ? null : stored === undefined ? Playback.sharpest(c.catalog, t0)?.streamId ?? null : stored

  const toggleList = () => scope.launch(async () => setInList(await c.library.toggleList(t0.key)))
  const rate = (to: boolean) => {
    const next = liked === to ? null : to
    setLiked(next)
    scope.launch(async () => c.library.rate(t0.key, next))
  }
  const openCast = () => {
    setShowCast(true)
    if (cast === null) scope.launch(async () => setCast(await orDefault<Person[]>([], () => c.trends.cast(key))))
  }

  const shown = episodes.filter((it) => it.season === season)
  // Where the viewer is, once something of it was watched.
  const at = progress.size > 0 ? (allSeen ?? resume?.[0])?.id : undefined

  return (
    <Scroller>
      <PictureTop
        title={t0.name}
        logo={t0.tLogo}
        tint={backdrop}
        picture={
          here ? null : (
            <Picture src={backdrop} />
          )
        }
      />

      <div className={css.body + (here ? ' ' + css.bodyUnderFilm : '')}>
        {t0.tLogo ? <img className={css.logo} src={t0.tLogo} alt={t0.name} /> : <h1 className={css.name}>{t0.name}</h1>}
        <p className={css.meta} data-testid="detail-meta">
          {[
            t0.year?.toString(),
            duration(isMovie ? filmSecs : t0.durationSecs),
            playsFile !== null ? weightLine(filmWeight(c, t0, playsFile, filmSecs)) : null,
            t0.rating > 0 ? format(Texts.language, '★ %.1f', [t0.rating]) : null,
            genreLine(Genre.of(t0.genres).map((g) => g.name), 3),
          ]
            .filter((x) => !!x)
            .join(' · ')}
        </p>

        <div className={css.play}>
          {here ? <PauseButton activity={here} /> : <Button kind="main" wide icon={allSeen !== null ? 'Replay' : 'PlayArrow'} label={playLabel} onTap={onPlay} />}
          {restart ? <Button kind="plain" wide label={t('from_start')} onTap={() => Playback.title(t0.key, null, null, null, true)} /> : null}
          {!isMovie && progress.size > 0 && resume !== null && allSeen === null ? <Button kind="plain" wide label={t('from_start')} onTap={() => Playback.title(t0.key, episodes[0]?.id ?? null)} /> : null}
          <FilmDownload title={t0} />
        </div>

        <div className={css.actions}>
          <IconButton icon={inList ? 'BookmarkAdded' : 'BookmarkAdd'} label={inList ? t('in_my_list') : t('tab_my_list')} on={inList} onTap={toggleList} />
          {!isMovie ? <IconButton icon="Check" label={t('mark_watched')} on={episodes.length > 0 && episodes.every((it) => progress.get(ContentIds.of(it))?.finished === true)} onTap={() => setMarking(true)} /> : null}
          <IconButton icon="ThumbUp" label={t('like')} on={liked === true} onTap={() => rate(true)} />
          <IconButton icon="ThumbDown" label={t('dislike')} on={liked === false} onTap={() => rate(false)} />
          {trailer !== null ? <IconButton icon="Movie" label={t('trailer')} onTap={() => Playback.trailer(trailer, t0.name, backdrop ?? '')} /> : null}
          {c.trends.knowsCast(key) ? <IconButton icon="Group" label={t('cast')} onTap={openCast} /> : null}
          {versions.length > 0 ? <IconButton icon="Hd" label={t('version')} onTap={() => setShowVersions(true)} /> : null}
        </div>

        {plot ? (
          <button className={css.plotButton} onClick={() => setPlotOpen(!plotOpen)}>
            <span className={css.plot + (plotOpen ? '' : ' ' + css.plotClamped)}>{plot}</span>
          </button>
        ) : null}
        {people.length > 0 ? <p className={css.people}>{people.join(' · ')}</p> : null}
      </div>

      {episodes.length > 0 ? (
        <section className={css.seasons}>
          <div ref={chips} className={css.chips}>
            {seasons.map((n) => (
              <Chip
                key={n}
                label={t('season_n', n)}
                on={n === season}
                onTap={() => {
                  setSeason(n)
                  seasonPicked.current = true
                }}
              />
            ))}
          </div>
          <SeasonDownload title={t0} episodes={shown} />
          <ul key={season} className={css.episodes}>
            {shown.map((e) => (
              <Episode key={e.id} e={e} progress={progress.get(ContentIds.of(e))} fallback={backdrop} isNew={fresh.has(e.id) && !progress.has(ContentIds.of(e))} on={e.id === at} onTap={() => Playback.title(t0.key, e.id)} end={<EpisodeDownload title={t0} e={e} />} />
            ))}
          </ul>
        </section>
      ) : null}
      {/* The episodes did not come (the provider did not answer): say so; Play tries again. */}
      {!isMovie && episodes.length === 0 && !loading ? <p className={css.none}>{t('episodes_failed')}</p> : null}

      {series !== null ? (
        <Row title={series[0]} cards={series[1]}>
          {series[1].map((card) => (
            <Poster key={card.key} card={card} />
          ))}
        </Row>
      ) : null}
      {similar.length >= 5 ? (
        <Row title={t('more_like_this')} cards={similar}>
          {similar.map((card) => (
            <Poster key={card.key} card={card} />
          ))}
        </Row>
      ) : null}
      {showVersions ? (
        <Sheet title={t('version')} subtitle={t0.name} onClose={() => setShowVersions(false)}>
          {versions.map((v) => (
            <SheetLine
              key={v.streamId}
              icon={isMovie ? 'PlayArrow' : 'Hd'}
              label={versionLabel(v.label)}
              detail={isMovie ? weightLine(filmWeight(c, t0, v, filmSecs)) : null}
              on={picked === v.streamId}
              onTap={() => {
                if (isMovie) {
                  setShowVersions(false)
                  Playback.title(t0.key, null, v.streamId, v.container)
                } else Playback.Quality.choose(t0.key, picked === v.streamId ? Playback.Quality.REGULAR : v.streamId)
              }}
            />
          ))}
        </Sheet>
      ) : null}
      {marking ? (
        <Sheet title={t('mark_watched')} subtitle={t0.name} onClose={() => setMarking(false)}>
          <WatchedLines titleKey={t0.key} />
        </Sheet>
      ) : null}
      {showCast ? (
        <Sheet title={t('cast')} subtitle={t0.name} onClose={() => setShowCast(false)}>
          {cast === null ? <Loading /> : cast.length === 0 ? <p className={css.none}>{t('no_cast')}</p> : (
            <div className={css.cast} data-testid="cast">
              {cast.map((person) => (
                <button
                  key={person.id}
                  className={css.person}
                  onClick={() => {
                    setShowCast(false)
                    // The sheet's place in the phone's Back goes first, then the page takes its own.
                    setTimeout(() => nav.open({ kind: 'browse', args: new BrowseArgs(person.name, new TitleQuery(), person.id), photo: person.photo }), 60)
                  }}
                >
                  <span className={css.photo}>{person.photo ? <Picture src={person.photo} /> : <span className={css.initials}>{person.name.slice(0, 1)}</span>}</span>
                  <span className={css.personName}>{person.name}</span>
                  {person.role ? <span className={css.personRole}>{person.role}</span> : null}
                </button>
              ))}
            </div>
          )}
        </Sheet>
      ) : null}
    </Scroller>
  )
}

/** One episode: its still (with how far it got), "number. name", its length and two lines of plot. */
/** One episode in a season's list: its still with how far it was watched, its name and length, its plot. Also the player's episode list (PlayerPanels). */
export function Episode(p: { e: EpisodeEntity; progress: ProgressEntity | undefined; fallback: string | null; isNew: boolean; on?: boolean; onTap: () => void; /** At the end of its line. */ end?: ReactNode }): JSX.Element {
  const { e, progress: pr } = p
  const c = useContainer()
  const photos = useFlow(c.episodePhotos.instead)
  const frac = pr ? (pr.finished ? 1 : pr.durationMs > 0 ? pr.positionMs / pr.durationMs : 0) : 0
  const line = [duration(e.durationSecs) || null, pr?.finished === true ? t('watched') : p.isNew ? t('new_episodes') : null].filter((x): x is string => x != null).join(' · ')
  return (
    <li className={css.episodeItem}>
      <button className={css.episode + (p.on ? ' ' + css.episodeOn : '')} onClick={p.onTap} aria-current={p.on ? 'true' : undefined}>
        <span className={css.still}>
          <Picture src={firstPicture(photoOf(e, photos), p.fallback)} instead={p.fallback} onMissing={() => c.episodePhotos.missing(e)} />
          <Edge />
          {frac > 0 ? <Progress value={frac} edge /> : null}
        </span>
        <span className={css.episodeText}>
          <span className={css.episodeName}>{e.number + '. ' + e.name}</span>
          {line ? <span className={css.episodeLine}>{line}</span> : null}
          {e.plot ? <span className={css.episodePlot}>{e.plot}</span> : null}
        </span>
      </button>
      {p.end ?? null}
    </li>
  )
}

/** Play's place while its film plays at the top: pause it there, or play on. */
function PauseButton(p: { activity: PlayerActivity }): JSX.Element {
  const playing = useFlow(p.activity.ui.playing)
  return <Button kind="main" wide icon={playing ? 'Pause' : 'PlayArrow'} label={t(playing ? 'pause' : 'play')} onTap={() => p.activity.touch.toggle()} />
}
