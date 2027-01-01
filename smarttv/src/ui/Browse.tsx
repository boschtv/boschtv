/**
 * ui/Browse.kt: a full grid of titles: "See all" and My List. The grid pages through the catalog as the remote nears its end.
 */
import { useCallback, useRef, useState, type ReactNode } from 'react'
import type { Card, TitleQuery } from '../data/Catalog'
import type { FocusNode, FocusRequester } from '../kit/focus/engine'
import { useFocusRequester } from '../kit/focus/react'
import { useConst, useLaunched } from '../kit/hooks'
import { LazyListState } from '../kit/lazy/LazyListState'
import { LazyVerticalGrid } from '../kit/lazy/LazyVerticalGrid'
import { EDGE, POSTER_H, POSTER_W, PosterCard, useContainer, useRingHost } from './Components'
import type { BrowseArgs, Nav } from './Home'
import { useArtTint } from './Search'
import { plural, t } from './Texts'
import css from './Browse.module.css'

export const PAGE = 60

let argsIds = 0
const ids = new WeakMap<BrowseArgs, number>()
const idOf = (a: BrowseArgs): number => {
  let id = ids.get(a)
  if (id === undefined) ids.set(a, (id = ++argsIds))
  return id
}

/** [back]: for a page over another one, put on the title that was opened from here, so Back lands on it again. */
export function BrowseScreen(p: { args: BrowseArgs; nav: Nav; focus: FocusRequester; fixed?: Card[] | null; back?: FocusRequester | null }): JSX.Element {
  // Kotlin's remember(args): another set of arguments starts the page over.
  return <Browse key={idOf(p.args)} {...p} />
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
  // The remote goes to the first card, which only exists once the titles have loaded and the grid has laid them out. Asking earlier fails silently, and the remote would stay
  // behind on the screen underneath: nothing here could be chosen or scrolled, only Back worked.
  const hasItems = items.length > 0
  const landed = useRef(false)
  useLaunched(async (s) => {
    if (landed.current || !hasItems) return
    for (let n = 0; n < 40; n++) {
      if (firstCard.requestFocus()) {
        landed.current = true
        return
      }
      await s.delay(50)
    }
  }, [args, hasItems])

  // The page takes on the colour of the poster the remote is on, as the home screen does with its picture.
  const { tint, setArt } = useArtTint()
  const ring = useRingHost()
  const grid = useConst(() => new LazyListState())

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
      <div className={css.main}>
        <div className={css.headingRow}>
          <span className={'text-headlineLarge ' + css.heading}>{args.title}</span>
          {total >= 0 ? <span className={'text-titleMedium ' + css.count}>{'   ' + plural('n_titles', total)}</span> : null}
        </div>
        {total === 0 ? (
          <div className={'text-titleLarge ' + css.none}>{t('nothing_found_filter')}</div>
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
            contentPadding={{ start: EDGE, end: EDGE, top: 22, bottom: 64 }}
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
