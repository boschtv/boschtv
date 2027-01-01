import { useMemo, useRef, useState } from 'react'
import { Genre, Mix } from '../core/Taxonomy'
import { TitleQuery, Sort, type Card } from '../data/Catalog'
import { KIND_MOVIE, KIND_SERIES } from '../data/db/Entities'
import { useFlow, useLaunched } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { BrowseArgs } from '../ui/Home'
import { genreTitle, mixTitle, plural, sortTitle, t } from '../ui/Texts'
import { useHomeCards } from './Home'
import { useNav } from './nav'
import { FilmSeriesPage } from './FilmSeries'
import { Chip, Empty, firstPicture, Grid, Loading, PageBar, Picture, Scroller, Tint } from './parts'
import css from './Browse.module.css'

/** Titles asked for at a time, as on the TV. */
const PAGE = 60

/**
 * See all, a service, a genre, or (with a person) what the catalog has with one actor. Sixty titles at a time,
 * the next sixty when the end comes on screen. [BrowseArgs.filters] adds the choices of kind and order.
 */
export function BrowsePage(p: { args: BrowseArgs; photo?: string }): JSX.Element {
  if (p.args.series != null) return <FilmSeriesPage key={p.args.series} id={p.args.series} />
  // Another set of arguments starts the page over, as on the TV.
  return <Browse key={p.args.title + '/' + (p.args.person ?? '')} args={p.args} photo={p.photo} />
}

function Browse(p: { args: BrowseArgs; photo?: string }): JSX.Element {
  const { args } = p
  const c = useContainer()
  const [query, setQuery] = useState<TitleQuery>(() => args.query.copy({ limit: PAGE, offset: 0 }))
  const [items, setItems] = useState<Card[] | null>(null)
  const [exhausted, setExhausted] = useState(false)
  const latest = useRef({ query, items })
  latest.current = { query, items }
  const [scrolled, setScrolled] = useState(false)
  // A person's page is a fixed list of titles; the others are paged from the catalog.
  const person = args.person

  useLaunched(
    async (s) => {
      if (person != null) {
        let keys: string[] = []
        try {
          keys = await s.guard(c.trends.personTitles(person))
        } catch (e) {
          s.ensureActive()
        }
        const found = await s.guard(c.catalog.byKeys(keys))
        const out: Card[] = []
        for (const k of keys) {
          const f = found.get(k)
          if (f) out.push(f)
        }
        setItems(out)
        setExhausted(true)
        return
      }
      const page = await s.guard(c.catalog.cards(query))
      const base = query.offset === 0 ? [] : (latest.current.items ?? [])
      const known = new Set(base.map((it) => it.key))
      setItems(base.concat(page.filter((it) => !known.has(it.key))))
      setExhausted(page.length < PAGE)
    },
    [query, person],
  )

  const more = () => {
    const q = latest.current.query
    if (!exhausted && latest.current.items != null) setQuery(q.copy({ offset: q.offset + PAGE }))
  }
  // A choice starts the list again from the first title.
  const choose = (change: { kind?: number | null; sort?: Sort }) => {
    setItems(null)
    setExhausted(false)
    setQuery(query.copy({ ...change, offset: 0 }))
  }

  return (
    <Scroller onScroll={(top) => setScrolled(top > 120)}>
      {p.photo ? (
        <>
          <Tint src={p.photo} />
          <PageBar clear={!scrolled} title={scrolled ? args.title : undefined} />
          <div className={css.person}>
            <span className={css.portrait}>
              <Picture src={p.photo} />
            </span>
            <h1 className={css.personName}>{args.title}</h1>
            <p className={css.personFacts}>{items === null ? '\u00a0' : plural('n_titles', items.length)}</p>
          </div>
        </>
      ) : (
        <PageBar title={args.title} />
      )}
      {args.filters ? (
        <>
          <div className={css.chips}>
            <Chip label={t('everything')} on={query.kind == null} onTap={() => choose({ kind: null })} />
            <Chip label={t('tab_movies')} on={query.kind === KIND_MOVIE} onTap={() => choose({ kind: KIND_MOVIE })} />
            <Chip label={t('tab_series')} on={query.kind === KIND_SERIES} onTap={() => choose({ kind: KIND_SERIES })} />
          </div>
          <div className={css.chips}>
            {Sort.entries.filter((s) => s !== Sort.MATCH).map((s) => (
              <Chip key={s.name} label={sortTitle(s.name)} on={query.sort === s} onTap={() => choose({ sort: s })} />
            ))}
          </div>
        </>
      ) : null}
      {items == null ? <Loading /> : items.length === 0 ? <Empty text={t('nothing_found_filter')} /> : <Grid cards={items} onEnd={exhausted ? undefined : more} />}
    </Scroller>
  )
}

/**
 * The genres, then the ready-made pairs (mixes). A tap opens that genre as a page with the kind and order
 * choices; a kids profile only ever sees children's titles, as on the TV.
 */
export function GenresPage(): JSX.Element {
  return (
    <Scroller>
      <PageBar title={t('tab_genres')} />
      <GenreTiles />
    </Scroller>
  )
}

/** Every genre, and the mixes under them: also what the Search tab offers before anything is typed. */
export function GenreTiles(): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const kids = useFlow(c.profiles.active)?.kids ?? false
  const art = useGenreArt()
  const open = (title: string, bits: number) =>
    nav.open({
      kind: 'browse',
      // services 0: every service; genresAny keeps a kids profile to children's titles.
      args: new BrowseArgs(title, new TitleQuery({ services: 0, genresAll: bits, genresAny: kids ? Genre.KIDS.bit : 0 }), true),
    })
  return (
    <>
      <div className={css.genres}>
        {Genre.entries.map((g) => (
          <button key={g.name} className={css.tile} onClick={() => open(genreTitle(g.name), g.bit)}>
            <TileArt src={art.get(g.bit)} />
            <span className={css.tileName}>{genreTitle(g.name)}</span>
          </button>
        ))}
      </div>
      <h2 className={css.heading}>{t('filter_mixes')}</h2>
      <div className={css.genres}>
        {Mix.entries.map((m) => (
          <button key={m.name} className={css.tile} onClick={() => open(mixTitle(m.name), m.bits)}>
            <TileArt src={art.get(m.bits)} />
            <span className={css.tileName}>{mixTitle(m.name)}</span>
          </button>
        ))}
      </div>
    </>
  )
}

/** The picture on a genre's tile, dark enough at the left for its name; without one the tile is plain. */
function TileArt(p: { src: string | undefined }): JSX.Element | null {
  return p.src === undefined ? null : (
    <span className={css.tileArt}>
      <Picture src={p.src} />
    </span>
  )
}

/**
 * A picture for each genre and mix ([Genre.bit], [Mix.bits]), each of another title: of what Home shows already,
 * so nothing is asked for it. The mixes choose first: fewer titles are both.
 */
function useGenreArt(): ReadonlyMap<number, string> {
  const cards = useHomeCards()
  return useMemo(() => {
    const art = new Map<number, string>()
    const used = new Set<string>()
    const pick = (bits: number) => {
      const card = cards.find((x) => maskHasAll(x.genres, bits) && !used.has(x.key) && firstPicture(x.backdrop) !== null)
      if (card === undefined) return
      used.add(card.key)
      art.set(bits, firstPicture(card.backdrop)!)
    }
    Mix.entries.forEach((m) => pick(m.bits))
    Genre.entries.forEach((g) => pick(g.bit))
    return art
  }, [cards])
}

const maskHasAll = (genres: number, bits: number): boolean => (genres & bits) === bits
