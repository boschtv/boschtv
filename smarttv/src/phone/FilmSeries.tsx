import { useState } from 'react'
import type { Card } from '../data/Catalog'
import { ContentIds, type ProgressEntity } from '../data/db/UserDatabase'
import { useFlow, useLaunched } from '../kit/hooks'
import { Playback } from '../player/Playback'
import { useContainer } from '../ui/Components'
import { duration } from '../ui/Format'
import { format, plural, t, Texts } from '../ui/Texts'
import { useNav } from './nav'
import { Button, Edge, Empty, firstPicture, Icon, Loading, PageBar, Picture, PictureTop, Progress, Scroller } from './parts'
import css from './FilmSeries.module.css'

/** What TMDB puts behind the name of every film series; the page says it is one already. */
const SUFFIX = /[\s:–-]+(collection|collectie|filmreihe|colección|saga|koleksiyonu|\[seri\])$/i

/**
 * A film series as a place of its own, like a series' page: the picture of the film you are at melting into the
 * page, how many films and from which years, one Play that goes on where you are, and under it every film in
 * order with how far you got.
 */
export function FilmSeriesPage(p: { id: number }): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const libraryVersion = useFlow(c.library.version)
  const [series, setSeries] = useState<{ name: string; films: readonly Card[] } | null>(null)
  const [seen, setSeen] = useState<ReadonlyMap<string, ProgressEntity>>(new Map())
  useLaunched(
    async (s) => {
      const [name, films] = await s.guard(c.recommender.seriesFilms(p.id))
      setSeries({ name: name.replace(SUFFIX, '') || name, films })
    },
    [p.id],
  )
  useLaunched(
    async (s) => {
      if (series === null) return
      const all = await Promise.all(series.films.map((f) => s.guard(c.library.progressOf(f.key))))
      setSeen(new Map(all.flat().map((it) => [it.contentId, it])))
    },
    [series, libraryVersion],
  )
  if (series === null || series.films.length === 0) {
    return (
      <Scroller>
        <PageBar title={series?.name} />
        {series === null ? <Loading /> : <Empty text={t('nothing_found_filter')} />}
      </Scroller>
    )
  }
  const { name, films } = series
  const of = (f: Card) => seen.get(ContentIds.movie(f.key))
  const started = (f: Card) => {
    const it = of(f)
    return it !== undefined && !it.finished && it.positionMs > 0 ? it : null
  }
  // The film being watched, else the first not seen yet, else the first again.
  const at = films.find((f) => started(f) !== null) ?? films.find((f) => of(f)?.finished !== true) ?? films[0]!
  const half = started(at)
  const picture = firstPicture(at.backdrop, at.altBackdrop, ...films.map((f) => f.backdrop), at.poster)
  const years = films.map((f) => f.year).filter((y): y is number => y !== null)
  const rated = films.filter((f) => f.rating > 0)
  const from = Math.min(...years)
  const to = Math.max(...years)
  const facts = [
    plural('n_films', films.length),
    years.length === 0 ? null : from === to ? String(from) : from + ' – ' + to,
    rated.length > 0 ? stars(rated.reduce((sum, f) => sum + f.rating, 0) / rated.length) : null,
  ]
  return (
    <Scroller>
      <PictureTop title={name} tint={picture} picture={<Picture src={picture} />} />
      <div className={css.body}>
        <h1 className={css.name}>{name}</h1>
        <p className={css.facts}>{facts.filter((x) => x !== null).join(' · ')}</p>
        <Button
          kind="main"
          wide
          icon="PlayArrow"
          label={half !== null ? t('continue_left', duration(Math.floor((half.durationMs - half.positionMs) / 60_000) * 60)) : t('play') + ' · ' + part(at.title, name)}
          onTap={() => Playback.title(at.key)}
        />
      </div>
      <ol className={css.films}>
        {films.map((f, i) => (
          <Film key={f.key} film={f} number={i + 1} progress={of(f)} here={f === at} onTap={() => nav.openTitle(f.key)} />
        ))}
      </ol>
    </Scroller>
  )
}

const stars = (rating: number): string => format(Texts.language, '★ %.1f', [rating])

/** "The Fellowship of the Ring" of "The Lord of the Rings: The Fellowship of the Ring": the series is above it. */
function part(title: string, series: string): string {
  const short = title.toLowerCase().startsWith(series.toLowerCase()) ? title.slice(series.length).replace(/^[\s:–-]+/, '') : title
  return short.length > 1 ? short : title
}

/** One film: its place, poster, name, year and score, two lines of plot, and whether or how far it was seen. */
function Film(p: { film: Card; number: number; progress: ProgressEntity | undefined; here: boolean; onTap: () => void }): JSX.Element {
  const { film, progress } = p
  const done = progress?.finished === true
  const way = progress !== undefined && !done && progress.durationMs > 0 ? progress.positionMs / progress.durationMs : 0
  const facts = [film.year?.toString(), film.rating > 0 ? stars(film.rating) : null, done ? t('watched') : null].filter((x): x is string => !!x)
  return (
    <li className={css.item + (p.here ? ' ' + css.here : '')}>
      <span className={css.mark + (done ? ' ' + css.markDone : '')}>{done ? <Icon sym="Check" size={16} /> : p.number}</span>
      <button className={css.film} onClick={p.onTap} data-key={film.key}>
        <span className={css.poster}>
          <Picture src={firstPicture(film.poster)} />
          <Edge />
          {way > 0 ? <Progress value={way} edge /> : null}
        </span>
        <span className={css.text}>
          <span className={css.title}>{film.title}</span>
          <span className={css.line}>{facts.join(' · ')}</span>
          {film.plot ? <span className={css.plot}>{film.plot}</span> : null}
        </span>
      </button>
    </li>
  )
}
