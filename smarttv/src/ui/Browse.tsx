/**
 * ui/Browse.kt: a full grid of titles: "See all", Genres, My List. With [BrowseArgs.filters] it has a filter
 * rail on the left. The grid pages through the catalog as the remote nears its end.
 */
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { maskHas, maskOr } from '../core/Kt'
import { Genre, Mix, Service } from '../core/Taxonomy'
import type { Card, TitleQuery } from '../data/Catalog'
import { Sort } from '../data/Catalog'
import { KIND_MOVIE, KIND_SERIES } from '../data/db/Entities'
import { firstOrNull } from '../kit/collections'
import type { FocusNode, FocusRequester } from '../kit/focus/engine'
import { Focusable, useFocusRequester } from '../kit/focus/react'
import { useConst, useLaunched } from '../kit/hooks'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { LazyVerticalGrid } from '../kit/lazy/LazyVerticalGrid'
import { EDGE, Pill, POSTER_H, POSTER_W, PosterCard, useContainer, useRingHost } from './Components'
import type { BrowseArgs, Nav } from './Home'
import { useArtTint } from './Search'
import { SymIcon } from './Sym'
import { genreTitle, mixTitle, plural, sortTitle, t, type StringKey } from './Texts'
import css from './Browse.module.css'

export const PAGE = 60

/** What a year choice shows: a string key, a single year stored as its negative, or 0 for "2020 – <three years ago>". */
export type YearLabel = StringKey | number

export const thisYear = new Date().getFullYear()

/** Label, first year, last year. Combines with kind, sort and genres. */
export const yearChoices: ReadonlyArray<readonly [YearLabel, number | null, number | null]> = [
  ['all_years', null, null],
  [-thisYear, thisYear, thisYear],
  [-(thisYear - 1), thisYear - 1, thisYear - 1],
  [-(thisYear - 2), thisYear - 2, thisYear - 2],
  [0, 2020, thisYear - 3],
  ['years_2010s', 2010, 2019],
  ['years_2000s', 2000, 2009],
  ['years_1990s', 1990, 1999],
  ['older', null, 1989],
]

/** Year choice label: a string resource, a single year stored as its negative, or 0 for "2020 – <three years ago>". */
export function yearText(label: YearLabel): string {
  if (typeof label === 'string') return t(label)
  if (label < 0) return String(-label)
  return '2020 – ' + (thisYear - 3)
}

/** `Genre.xor`: the genre's bit flipped in the mask. */
const toggled = (mask: number, bit: number): number => (maskHas(mask, bit) ? mask - bit : maskOr(mask, bit))

let argsIds = 0
const ids = new WeakMap<BrowseArgs, number>()
const idOf = (a: BrowseArgs): number => {
  let id = ids.get(a)
  if (id === undefined) ids.set(a, (id = ++argsIds))
  return id
}

/** A full grid of titles: "See all", Genres, My List. With [BrowseArgs.filters] it has a filter rail. */
/** [back]: for a page over another one, put on the title that was opened from here, so Back lands on it again. */
export function BrowseScreen(p: { args: BrowseArgs; nav: Nav; focus: FocusRequester; fixed?: Card[] | null; back?: FocusRequester | null }): JSX.Element {
  // Kotlin's remember(args): another set of arguments starts the page over.
  return <Browse key={idOf(p.args)} {...p} />
}

interface Head {
  id: string
  name: string
  value: string
}

function Browse(p: { args: BrowseArgs; nav: Nav; focus: FocusRequester; fixed?: Card[] | null; back?: FocusRequester | null }): JSX.Element {
  const { args, nav, focus } = p
  const fixed = p.fixed ?? null
  const c = useContainer()
  const [query, setQuery] = useState<TitleQuery>(() => args.query.copy({ limit: PAGE, offset: 0 }))
  const [items, setItems] = useState<Card[]>([])
  const [total, setTotal] = useState(-1)
  const [exhausted, setExhausted] = useState(false)
  const firstCard = useFocusRequester()
  const firstFilter = useFocusRequester()
  const [opened, setOpened] = useState<string | null>(null)
  const latest = useRef({ query, items })
  latest.current = { query, items }

  useLaunched(async (s) => {
    if (fixed != null) {
      setItems(fixed.slice())
      setTotal(fixed.length)
      setExhausted(true)
      return
    }
    const page = await s.guard(c.catalog.cards(query))
    let base = latest.current.items
    if (query.offset === 0) {
      base = []
      setTotal(await s.guard(c.catalog.count(query)))
    }
    const known = new Set(base.map((it) => it.key))
    setItems(base.concat(page.filter((it) => !known.has(it.key))))
    setExhausted(page.length < PAGE)
  }, [query, fixed])
  useLaunched(async (s) => {
    if (args.filters) {
      await s.delay(150)
      firstFilter.requestFocus()
    }
  }, [args])
  // Without a filter rail the remote goes to the first card, which only exists once the titles have
  // loaded and the grid has laid them out. Asking earlier fails silently, and the remote would stay
  // behind on the screen underneath: nothing here could be chosen or scrolled, only Back worked.
  const hasItems = items.length > 0
  const landed = useRef(false)
  useLaunched(async (s) => {
    if (args.filters || landed.current || !hasItems) return
    for (let n = 0; n < 40; n++) {
      if (firstCard.requestFocus()) {
        landed.current = true
        return
      }
      await s.delay(50)
    }
  }, [args, hasItems])

  const [open, setOpen] = useState<string | null>('genres')
  const heads: Record<string, FocusRequester> = {
    kind: useFocusRequester(),
    sort: useFocusRequester(),
    year: useFocusRequester(),
    genres: useFocusRequester(),
    mixes: useFocusRequester(),
  }
  const toggle = (id: string) => setOpen(open === id ? null : id)
  // Choosing a value closes the section again; focus goes to its header first, so it is never lost.
  const pick = (id: string, change: (q: TitleQuery) => TitleQuery) => {
    heads[id].requestFocus()
    setQuery(change(query).copy({ offset: 0 }))
    setOpen(null)
  }
  const kindLabel = t(query.kind === KIND_MOVIE ? 'tab_movies' : query.kind === KIND_SERIES ? 'tab_series' : 'everything')
  const yearLabel = yearText(firstOrNull(yearChoices, (it) => it[1] === query.minYear && it[2] === query.maxYear)?.[0] ?? 'all_years')

  // The page takes on the colour of the poster the remote is on, as the home screen does with its picture.
  const { tint, setArt } = useArtTint()
  const ring = useRingHost()
  const grid = useConst(() => new LazyListState())

  const rail: Array<{ key: string; size: number; node: ReactNode }> = []
  if (args.filters) {
    const header = (h: Head) => ({ key: 'head-' + h.id, size: 54, node: <FilterHeader name={h.name} value={h.value} open={open === h.id} requester={heads[h.id]} onClick={() => toggle(h.id)} /> })
    const pill = (key: string, text: string, selected: boolean, onClick: () => void, requester?: FocusRequester) => ({
      key,
      size: 32,
      node: <Pill text={text} onClick={onClick} selected={selected} className={css.full} focus={requester ? { requester } : undefined} />,
    })
    // Each filter is one line showing its current choice; OK opens it. Genres start open,
    // because that is what this page is for, and the remote starts on the first genre.
    rail.push(header({ id: 'kind', name: t('filter_kind'), value: kindLabel }))
    if (open === 'kind') {
      rail.push(pill('kind-all', t('everything'), query.kind === null, () => pick('kind', (q) => q.copy({ kind: null }))))
      rail.push(pill('kind-movie', t('tab_movies'), query.kind === KIND_MOVIE, () => pick('kind', (q) => q.copy({ kind: KIND_MOVIE }))))
      rail.push(pill('kind-series', t('tab_series'), query.kind === KIND_SERIES, () => pick('kind', (q) => q.copy({ kind: KIND_SERIES }))))
    }
    rail.push(header({ id: 'sort', name: t('filter_sort'), value: sortTitle(query.sort.name) }))
    if (open === 'sort') {
      for (const o of [Sort.NEW, Sort.RATING, Sort.YEAR, Sort.AZ]) {
        rail.push(pill('sort-' + o.name, sortTitle(o.name), query.sort === o, () => pick('sort', (q) => q.copy({ sort: o, dutchFirst: o === Sort.NEW }))))
      }
    }
    rail.push(header({ id: 'year', name: t('filter_year'), value: yearLabel }))
    if (open === 'year') {
      for (const [label, from, to] of yearChoices) {
        rail.push(pill('year-' + String(label), yearText(label), query.minYear === from && query.maxYear === to, () => pick('year', (q) => q.copy({ minYear: from, maxYear: to }))))
      }
    }
    const n = Genre.of(query.genresAll).length
    rail.push(header({ id: 'genres', name: t('filter_genres'), value: n === 0 ? t('everything') : t('n_chosen', n) }))
    if (open === 'genres') {
      Genre.entries.forEach((g, i) => {
        const on = maskHas(query.genresAll, g.bit)
        rail.push(pill('genre-' + g.name, genreTitle(g.name), on, () => setQuery((q) => q.copy({ genresAll: toggled(q.genresAll, g.bit), offset: 0 })), i === 0 ? firstFilter : undefined))
      })
    }
    // Ready-made pairs of genres: one choice instead of two (the genres above combine the same way).
    const mix = Mix.of(query.genresAll)
    rail.push(header({ id: 'mixes', name: t('filter_mixes'), value: mix ? mixTitle(mix.name) : '–' }))
    if (open === 'mixes') {
      for (const m of Mix.entries) {
        rail.push(pill('mix-' + m.name, mixTitle(m.name), query.genresAll === m.bits, () => pick('mixes', (q) => q.copy({ genresAll: q.genresAll === m.bits ? 0 : m.bits }))))
      }
    }
  }

  const genres = Mix.of(query.genresAll) ? mixTitle(Mix.of(query.genresAll)!.name) : Genre.of(query.genresAll).map((g) => genreTitle(g.name)).join(' + ')
  const service = Service.of(query.services)[0]?.label
  const yearPart = firstOrNull(yearChoices, (it) => it[1] === query.minYear && it[2] === query.maxYear && (it[1] != null || it[2] != null))
  const years = yearPart ? yearText(yearPart[0]) : null
  const heading = args.filters ? [genres.trim() === '' ? t('all_genres') : genres, years, service].filter((x): x is string => x != null).join(' · ') : args.title

  const near = useCallback(
    (size: number) => {
      const q = latest.current.query
      if (q.offset + PAGE <= size) setQuery(q.copy({ offset: q.offset + PAGE }))
    },
    [],
  )
  const cell = (i: number): ReactNode => {
    const card = items[i]
    return (
      <>
        {!exhausted && i >= items.length - 14 ? <Pager size={items.length} near={near} /> : null}
        <PosterCard
          card={card}
          onClick={() => {
            setOpened(card.key)
            nav.openTitle(card.key)
          }}
          focus={{ requester: [i === 0 ? firstCard : null, p.back != null && card.key === opened ? p.back : null] }}
          onFocus={() => setArt(card.poster)}
          hostedRing
        />
      </>
    )
  }
  const onFocusItem = (_i: number, node: FocusNode) => {
    const track = node.element ? (node.element.closest('[data-track]') as HTMLElement | null) : null
    if (node.element && track) ring.onFocusTile(node, node.element, track)
  }
  return (
    <div className={css.page}>
      {tint}
      {args.filters ? (
        <LazyColumn
          className={css.rail}
          count={rail.length}
          itemKey={(i) => rail[i].key}
          keyless
          itemSize={(i) => rail[i].size}
          spacing={4}
          contentPadding={{ start: EDGE, end: 12, bottom: 32 }}
        >
          {(i) => rail[i].node}
        </LazyColumn>
      ) : null}
      <div className={css.main}>
        <div className={css.headingRow + (args.filters ? ' ' + css.beside : '')}>
          <span className={'text-headlineLarge ' + css.heading}>{heading}</span>
          {total >= 0 ? <span className={'text-titleMedium ' + css.count}>{'   ' + plural('n_titles', total)}</span> : null}
        </div>
        {total === 0 ? (
          <div className={'text-titleLarge ' + css.none + (args.filters ? ' ' + css.beside : '')}>
            {t('nothing_found_filter')}
          </div>
        ) : null}
        <div className={css.gridBox}>
          <LazyVerticalGrid
            className={css.grid}
            state={grid}
            count={items.length}
            itemKey={(i) => items[i].key}
            minSize={POSTER_W}
            cellHeight={POSTER_H}
            horizontalSpacing={12}
            verticalSpacing={16}
            contentPadding={{ start: args.filters ? 16 : EDGE, end: EDGE, top: 22, bottom: 64 }}
            focus={{ requester: focus }}
            onFocusItem={onFocusItem}
            onFocusLeft={() => ring.host.left(null)}
            overlay={ring.ring}
          >
            {cell}
          </LazyVerticalGrid>
        </div>
      </div>
    </div>
  )
}

/** Built by the tiles near the end of what is loaded: asks for the next page once per count of titles. */
function Pager(p: { size: number; near: (size: number) => void }): null {
  useLaunched(() => p.near(p.size), [p.size])
  return null
}

/** A collapsible filter: its name, the current choice, and an arrow showing whether it is open. */
function FilterHeader(p: { name: string; value: string; open: boolean; requester: FocusRequester; onClick: () => void }): JSX.Element {
  return (
    <div className={css.headerWrap}>
      <Focusable className={css.filterHeader} focus={{ requester: p.requester }} onClick={p.onClick}>
        <div className={css.headerRow}>
          <div className={css.headerText}>
            <div className={'text-labelSmall ' + css.headerName}>{p.name.toUpperCase()}</div>
            <div className={'text-titleSmall ' + css.headerValue}>{p.value}</div>
          </div>
          <SymIcon sym={p.open ? 'ExpandLess' : 'ExpandMore'} size={20} />
        </div>
      </Focusable>
    </div>
  )
}
