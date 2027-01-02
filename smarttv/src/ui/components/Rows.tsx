/**
 * ui/Components.kt, the rows: RingRow (one fixed selection ring per row, tiles sliding under it), CardRow
 * (a home row of any style, looping when long), FetchAhead, and RingHost/RingHostBox (one sliding ring for
 * a whole grid).
 *
 * A step of the remote changes no React state here. The row's list scrolls its track (kit/lazy), and the
 * ring, the fade beside it and the pictures ahead are set from the focus engine's callbacks, directly on
 * their elements; the CSS transitions carry the Kotlin animations.
 */
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { focusEngine, FocusRequester, type FocusNode, type FocusProps } from '../../kit/focus/engine'
import { pressForPointer } from '../../kit/focus/react'
import { Key } from '../../kit/keys'
import { afterStep, dropStep } from '../../kit/afterStep'
import { useConst, useLatest } from '../../kit/hooks'
import { LazyRow, type ListInfo } from '../../kit/lazy/LazyList'
import { LazyListState } from '../../kit/lazy/LazyListState'
import { DP, px } from '../../kit/stage'
import { CALENDAR_ROW } from '../../data/Recommender'
import { Ahead } from '../../kit/pictureQueue'
import { SymIcon } from '../Sym'
import { t } from '../Texts'
import css from '../Components.module.css'
import { Art, CALENDAR_LOOK, EDGE, EndTile, Fan, fanFaces, railEdge, rememberAheadListState, sized, Tile, TileEdge, useContainer, WithPivot } from './Basics'
import type { AppContainer } from '../../App'
import {
  FOCUS_WIDE_W,
  POSTER_H,
  POSTER_W,
  PosterCard,
  RANK_INSET,
  RANK_W,
  RankNumeral,
  ServiceCard,
  Warm,
  warmWide,
  wideArtUrls,
  WideCard,
  WideWarm,
  WIDE_H,
  WIDE_W,
} from './Cards'
import { RowStyle, type Card, type HomeRow, type Service } from './types'

export const ROW_TITLE_H = 26
/** Row names a little smaller than other titles: they label the row, the pictures are what counts. */
export const ROW_TITLE_SP = 15
/** Room above and below the tiles of a row: just enough for the selection ring around the tile. */
export const ROW_PAD_TOP = 8
export const ROW_PAD_BOTTOM = 10
/** The selection ring sits outside the tile, with a little gap, so the picture itself keeps its full size. */
export const RING_GAP = 1.5
export const RING_W = 3

/** How long the ring takes to move to another tile, where a row cannot scroll under it. */
export const RING_MOVE_MS = 160

/** How many times an endless row repeats its cards: far more than anyone scrolls right in one go. */
export const LOOP_ROUNDS = 2000

/** How many tiles ahead of the selection a row fetches pictures for. */
export const AHEAD = 12
/** And how many behind it, for going back left. */
export const BEHIND = 5
/** Space between the tiles of a row. */
export const TILE_GAP = 12

/** Where the remote is in a row with one fixed ring ([RingRow]). */
export class RingRowState {
  focused = false
  /** Position of the selected tile in the row (in an endless row: among all its repeats). */
  pos = 0
  /** dp. */
  viewport = 0
  /** The tile to land on when the remote comes into this row from above or below: where it was. */
  readonly enter = new FocusRequester()
  /** Width of the selected tile, in a row where it can turn wide (null: as wide as the others). dp. */
  selW: number | null = null
  /**
   * Where the selected tile lies (dp from the row's left) when the pointer chose it: the row did not
   * slide it to the ring, so the ring goes to the tile. Null with the remote: the ring's own place.
   * Not in the Kotlin app, which has no pointer.
   */
  at: number | null = null
  private readonly requesters = new Map<number, FocusRequester>()

  /**
   * The requester of the tile at [pos]: Compose's `ringEntry` moves `s.enter` from tile to tile, which
   * would rebuild two tiles a step; here each tile keeps one requester for life and the row asks for the
   * one at [pos].
   */
  requesterFor(pos: number): FocusRequester {
    let r = this.requesters.get(pos)
    if (!r) {
      r = new FocusRequester()
      this.requesters.set(pos, r)
      if (this.requesters.size > 400) this.prune(pos)
    }
    return r
  }

  /** Whether the tile at [pos] is built (Kotlin's enterHeld > 0). */
  get enterHeld(): boolean {
    const r = this.requesters.get(this.pos)
    return !!r && r.nodes.some((n) => n.attached)
  }

  /**
   * Whether the tile at [pos] is built and on screen inside [box] (the row). Compose builds only the tiles
   * on screen when a row comes back into the list (its cache window fills only as the row scrolls), so a
   * row that comes back slid along (its scroll and its position are both saved) may not have that tile built
   * yet, and the remote goes to the nearest tile instead. Once the remote has been in the row, its tile is
   * the one under the ring, always on screen.
   */
  entryShown(box: { left: number; right: number } | null): boolean {
    const r = this.requesters.get(this.pos)
    if (!r) return false
    return r.nodes.some((n) => {
      if (!n.attached) return false
      if (!box) return true
      const at = n.rect()
      return at != null && at.right > box.left + 1 && at.left < box.right - 1
    })
  }

  private prune(keep: number): void {
    this.requesters.forEach((r, k) => {
      if (Math.abs(k - keep) > 100 && !r.nodes.some((n) => n.attached)) this.requesters.delete(k)
    })
  }
}

/**
 * Where the ring of a [RingRow] stands (dp from the row's left), and how far the row has slid under it:
 * an endless row keeps it at the left edge; otherwise it stays at the edge while the row can scroll, and
 * moves along to the tile where it cannot (its end, a short row).
 */
export function ringTarget(loops: boolean, pos: number, count: number, tileW: number, rw: number, viewport: number): { x: number; slid: number } {
  if (loops) return { x: EDGE, slid: pos > 0 ? 1 : 0 }
  const step = tileW + 12
  const needed = step * pos
  const total = EDGE * 2 + tileW * count + 12 * Math.max(0, count - 1) + (rw - tileW)
  const maxScroll = Math.max(0, total - viewport)
  const slid = Math.max(0, Math.min(maxScroll, needed))
  return { x: EDGE + needed - slid, slid }
}

/**
 * The saved scroll of each row of a list of rows (Compose's SaveableStateHolder in a LazyColumn: what a
 * row's `rememberSaveable` state was when it left the list). Given by the screen, one per page.
 */
export const SavedRowLists = createContext<Map<string, LazyListState> | null>(null)

/**
 * Where the remote was in a row, kept with the row's saved scroll (Kotlin: RingRowState.Saver, rememberSaveable).
 * A row that comes back lands on that tile, not on whichever tile is nearest under the restored scroll.
 */
const savedPos = new WeakMap<LazyListState, number>()

/** The position saved for a row's list: 0 for a row that was never on. Exported for tests. */
export const savedRingPos = (list: LazyListState): number => savedPos.get(list) ?? 0

export interface RingRowProps {
  count: number
  loops: boolean
  tileW: number
  tileH: number
  top: number
  framed?: boolean
  /** Part of the tile left of what the ring goes round (a Top 10 numeral). */
  inset?: number
  /** Width of the selected tile when it is wider than the rest ([FOCUS_WIDE_W]). */
  ringW?: number
  state: RingRowState
  children: ReactNode
}

/**
 * A row with one fixed selection ring, as on Prime: the ring stays at the left while the tiles slide under
 * it; only where the row cannot scroll further (its end, a short row) does it move along to the tile. The
 * tile left of the ring fades into the page. Coming into the row from above or below lands on the tile it
 * was on before (the first one the first time), so the ring is where it was.
 *
 * The ring and the fade are moved by [RingRow.update], called by the row on every step.
 */
export function RingRow(p: RingRowProps): JSX.Element {
  const s = p.state
  const ring = useRef<HTMLDivElement | null>(null)
  const fade = useRef<HTMLDivElement | null>(null)
  const box = useRef<HTMLDivElement | null>(null)
  const latest = useLatest(p)
  const framed = p.framed !== false
  const inset = p.inset ?? 0

  const update = useCallback(() => {
    const q = latest.current
    const rw = q.ringW !== undefined && q.ringW !== q.tileW ? s.selW ?? q.tileW : q.tileW
    const target = ringTarget(q.loops, s.pos, q.count, q.tileW, rw, s.viewport)
    const x = s.at ?? target.x
    const out = RING_GAP + RING_W
    const r = ring.current
    if (r) {
      r.style.transform = 'translate3d(' + (x + (q.inset ?? 0) - out) * DP + 'px,0,0)'
      r.style.width = (rw - (q.inset ?? 0) + out * 2) * DP + 'px'
    }
    const b = box.current
    if (b) {
      if (s.focused) b.setAttribute('data-on', '')
      else b.removeAttribute('data-on')
    }
    const f = fade.current
    // With the pointer the row stays where it is, and so does the fade at its left edge.
    if (f && s.at === null) {
      if (target.slid > 0) f.setAttribute('data-slid', '')
      else f.removeAttribute('data-slid')
    }
  }, [latest, s])
  rowUpdaters.set(s, update)

  useLayoutEffect(() => {
    if (box.current) s.viewport = box.current.clientWidth / DP
    // Placed without sliding the first time.
    const r = ring.current
    if (r) r.style.transition = 'none'
    update()
    if (r) {
      void r.offsetWidth
      r.style.transition = ''
    }
  }, [s, update, p.count, p.loops])

  const out = RING_GAP + RING_W
  const ringStyle: CSSProperties = {
    top: (p.top - out) * DP + 'px',
    height: (p.tileH + out * 2) * DP + 'px',
  }
  const fadeStyle: CSSProperties = { top: p.top * DP + 'px', height: p.tileH * DP + 'px' }
  return (
    <div className={css.ringRow} ref={box} data-ring-row="">
      {p.children}
      {framed ? <div ref={fade} className={css.rowFade} style={fadeStyle} /> : null}
      {framed ? <div ref={ring} className={css.rowRing} style={ringStyle} data-ring="" data-inset={inset} /> : null}
    </div>
  )
}

/** The update function of each row's ring, so the row's list can call it on a step. */
const rowUpdaters = new WeakMap<RingRowState, () => void>()

/**
 * Moves the ring and the fade of the [RingRow] drawn for [s] to where [s] says (its position and whether the
 * remote is in the row). For a screen that draws the row's list itself and so gets the focus callbacks itself.
 */
export function updateRing(s: RingRowState): void {
  rowUpdaters.get(s)?.()
}

export interface CardRowProps {
  row: HomeRow
  onFocus: (card: Card | null) => void
  onClick: (card: Card) => void
  firstFocus?: FocusRequester | null
  onService?: (service: Service) => void
  onMore?: (() => void) | null
  onLongClick?: ((card: Card) => void) | null
  /** Set on the row the remote was last in: the tile it was on there answers to it. */
  restore?: FocusRequester | null
  onFocusId?: ((id: string) => void) | null
  /** `serviceLogo(service)`: the logo of a service, when one is known. */
  serviceLogo?: (service: Service) => string | null
  /** The wide look: in a plain poster row the selected tile turns wide (Look.wideFocus, on by default). */
  wideFocus?: boolean
  /** The tile [firstFocus] is on, and the row starts at: where you are in a film series. */
  start?: number
  /** Keeps its two ends however long it is: an order with a first and a last (a film series). */
  ends?: boolean
  testId?: string
}

/** Everything a tile of the row needs that may change, read when it is used (so tiles need not re-render). */
interface RowContext {
  props: CardRowProps
  ring: RingRowState
}

export const CardRow = memo(function CardRow(p: CardRowProps): JSX.Element {
  const row = p.row
  const style = row.style ?? RowStyle.POSTER
  // A row that is already called "new" does not need a NIEUW label on every tile.
  const showNew = !(row.id.startsWith('new') || row.id.startsWith('svc'))
  // Rows longer than the screen go round one way, as on the big streaming services: they start on the
  // first card with nothing to its left, and past the last card comes the first again; once round, left
  // goes back across that seam. Ranked rows and short rows keep their ends, so a card never shows twice.
  const loops = !p.ends && style !== RowStyle.SERVICES && style !== RowStyle.TOP && row.cards.length >= (style === RowStyle.WIDE ? 5 : 8)
  // The row of new episodes ends in the calendar however short it is: there is no other way in.
  const more = !!p.onMore && (row.cards.length >= 12 || row.id === CALENDAR_ROW)
  const n = style === RowStyle.SERVICES ? (row.services ?? []).length : row.cards.length + (more ? 1 : 0)
  const cycle = n
  const framed = style !== RowStyle.SERVICES
  const wide = style === RowStyle.WIDE
  const top = style === RowStyle.TOP
  const widen = (p.wideFocus ?? true) && style === RowStyle.POSTER
  const tileW = wide ? WIDE_W : top ? RANK_W : style === RowStyle.SERVICES ? 104 : POSTER_W
  const tileH = wide ? WIDE_H : style === RowStyle.SERVICES ? 104 : POSTER_H

  // The gallery and component tests draw rows without an app behind them.
  const prefetch = (useContainer() as AppContainer | undefined)?.prefetch ?? null
  // Compose's rememberLazyListState is saveable: a row that leaves the list and comes back (Home's
  // LazyColumn keeps each item's saved state by its key) is slid along as far as before. So is the ring's
  // position (RingRowState.Saver): the remote then lands on the tile it was on, not on whichever tile is
  // nearest under the restored scroll.
  const own = rememberAheadListState(wide ? 520 : 400, 270, p.start)
  const saved = useContext(SavedRowLists)
  const savedKey = row.id + '/' + loops + '/' + cycle + '/' + (p.start ?? 0)
  const list = useMemo(() => {
    if (!saved) return own
    let s = saved.get(savedKey)
    if (!s) {
      s = new LazyListState(p.start ?? 0, own.ahead, own.behind)
      saved.set(savedKey, s)
    }
    return s
  }, [saved, savedKey, own])
  // A fresh ring for a row that changes shape (Kotlin: key(loops, cycle)); one that comes back has its position.
  const ring = useMemo(() => {
    const r = new RingRowState()
    r.pos = savedPos.get(list) ?? p.start ?? 0
    return r
  }, [loops, cycle]) // eslint-disable-line react-hooks/exhaustive-deps
  const ctx = useLatest<RowContext>({ props: p, ring })

  // The restore requester follows the selected tile without rebuilding it.
  useEffect(() => {
    if (p.restore) pointAt(p.restore, ring.requesterFor(ring.pos))
  }, [p.restore, ring])

  const count = loops ? n * LOOP_ROUNDS : n
  const onFocusItem = useCallback(
    (pos: number, _node?: FocusNode, lies?: number) => {
      const c = ctx.current
      const s = c.ring
      s.pos = pos
      savedPos.set(list, pos)
      s.focused = true
      s.at = lies === undefined ? null : lies / DP
      const i = pos % n
      const isMore = style !== RowStyle.SERVICES && i === row.cards.length
      s.selW = widen && !isMore ? FOCUS_WIDE_W : tileW
      if (c.props.restore) pointAt(c.props.restore, s.requesterFor(pos))
      pointAt(s.enter, s.requesterFor(pos))
      rowUpdaters.get(s)?.()
      if (style === RowStyle.SERVICES) {
        const sv = (row.services ?? [])[i]
        c.props.onFocus(null)
        if (sv) c.props.onFocusId?.(row.id + '/' + sv.name)
      } else if (isMore) {
        c.props.onFocus(null)
      } else {
        const card = row.cards[i]
        c.props.onFocus(card)
        c.props.onFocusId?.(row.id + '/' + card.key)
      }
    },
    [ctx, list, n, row, style, widen, tileW],
  )
  const onInfo = useCallback(
    (info: ListInfo) => {
      const s = ctx.current.ring
      s.viewport = info.viewport / DP
      if (info.focused < 0) s.focused = false
      afterStep(s, () => fetchAhead(s, row, wide, widen, loops, listEl.current, prefetch))
    },
    [ctx, row, wide, widen, loops, prefetch],
  )
  // The wide look: which wide picture each tile of the row has is looked up as soon as the row is there, so
  // it is known long before the ring gets to it.
  useEffect(() => {
    if (widen && prefetch) row.cards.forEach((it) => { if (it.keyArt == null) prefetch.needArt(it.key) })
  }, [widen, prefetch, row.cards])
  // Kotlin's LaunchedEffect(ring.pos, ring.focused, filled): run again when TMDB filled a title in.
  useEffect(() => {
    if (!widen || !prefetch) return
    return prefetch.filled.subscribe(() => afterStep(ring, () => fetchAhead(ring, row, wide, widen, loops, listEl.current, prefetch)))
  }, [widen, prefetch, ring, row, wide, loops])
  // Kotlin's DisposableEffect(ring) { onDispose { WideWarm.release(ring) } }.
  useEffect(() => () => {
    dropStep(ring)
    if (widen) WideWarm.release(ring)
  }, [widen, ring])
  const listEl = useRef<HTMLDivElement | null>(null)
  const onFocusLeft = useCallback(() => {
    const s = ctx.current.ring
    s.focused = false
    rowUpdaters.get(s)?.()
  }, [ctx])

  // Coming into the row from above or below lands on the tile it was last on.
  const focus = useMemo<FocusProps>(() => ({
    enter: () => {
      const el = listEl.current
      const box = el ? el.getBoundingClientRect() : null
      return ring.entryShown(box) ? ring.requesterFor(ring.pos) : undefined
    },
  }), [ring])

  const renderItem = useCallback(
    // [row]: rows built again (a title put on My List moves the ones seen above to the back) draw their new
    // cards in place; an endless row keeps the remote on its place (Kotlin keys those tiles by position).
    (idx: number) => <Slot idx={idx} n={n} ctx={ctx} row={row} loops={loops} showNew={showNew} widen={widen} more={more} />,
    [ctx, n, row, loops, showNew, widen, more],
  )

  return (
    <div className={css.cardRow} data-testid={p.testId} data-row={row.id}>
      <div className={css.rowTitle}>
        <span className={'text-titleLarge ' + css.rowTitleText}>{row.title}</span>
      </div>
      <RingRow count={cycle} loops={loops} tileW={tileW} tileH={tileH} top={ROW_PAD_TOP} framed={framed} inset={top ? RANK_INSET : 0} ringW={widen ? FOCUS_WIDE_W : tileW} state={ring}>
        {/* The poster of a Top 10 tile stops at the ring; its numeral stands left of it. */}
        <WithPivot pivot={top ? EDGE + RANK_INSET : EDGE}>
          <div ref={listEl}>
            <LazyRow
              key={String(loops) + '/' + cycle}
              state={list}
              count={count}
              itemKey={loops ? (i) => i : (i) => (style === RowStyle.SERVICES ? row.services![i].name : i === row.cards.length ? 'more' : row.cards[i].key)}
              itemSize={tileW}
              focusedItemSize={widen ? FOCUS_WIDE_W : undefined}
              spacing={TILE_GAP}
              contentPadding={{ start: EDGE, end: EDGE, top: ROW_PAD_TOP, bottom: ROW_PAD_BOTTOM }}
              focus={focus}
              onFocusItem={onFocusItem}
              onFocusLeft={onFocusLeft}
              onInfo={onInfo}
            >
              {renderItem}
            </LazyRow>
          </div>
        </WithPivot>
        <RowArrows ring={ring} count={count} top={ROW_PAD_TOP} tileH={tileH} />
      </RingRow>
    </div>
  )
})

/**
 * With a mouse (the desktop app, LG's pointer remote): the row under the pointer has an arrow at each end. A
 * click is one press of the remote's left or right button on that row: the selection goes one tile along and
 * the row moves exactly as with the arrow keys. Only where the selection can go that way, and only while the
 * pointer is in use (put away with it, global.css).
 */
export function RowArrows(p: { ring: RingRowState; count: number; top: number; tileH: number }): JSX.Element {
  const anchor = useRef<HTMLSpanElement | null>(null)
  const [sides, setSides] = useState({ left: false, right: false })
  const latest = useLatest(p)
  const read = useCallback(() => {
    const q = latest.current
    const left = q.ring.pos > 0
    const right = q.ring.pos < q.count - 1
    setSides((s) => (s.left === left && s.right === right ? s : { left, right }))
  }, [latest])
  // Read when the pointer comes over the row: the row may have moved with the remote meanwhile.
  useEffect(() => {
    const box = anchor.current?.parentElement
    if (!box) return
    box.addEventListener('mouseenter', read)
    box.addEventListener('mousemove', read)
    return () => {
      box.removeEventListener('mouseenter', read)
      box.removeEventListener('mousemove', read)
    }
  }, [read])
  const step = (forward: boolean) => {
    const s = latest.current.ring
    // The page around the row holds still, so the row stays under the pointer.
    const box = anchor.current?.parentElement ?? null
    // From another row: first onto this row's tile, as the up and down buttons would land.
    if (!s.focused) {
      focusEngine.scrollsOnlyIn = box
      try {
        s.requesterFor(s.pos).requestFocus()
      } finally {
        focusEngine.scrollsOnlyIn = null
      }
    }
    if (s.focused) pressForPointer(forward ? Key.DPAD_RIGHT : Key.DPAD_LEFT, box)
    requestAnimationFrame(read)
  }
  const mid = { top: (p.top + p.tileH / 2) * DP + 'px' }
  return (
    <span ref={anchor}>
      {sides.left && (
        <div className={css.rowArrow + ' ' + css.arrowBack} style={mid} data-arrow="back" onClick={() => step(false)}>
          <SymIcon sym="ExpandMore" size={30} style={{ transform: 'rotate(90deg)' }} />
        </div>
      )}
      {sides.right && (
        <div className={css.rowArrow + ' ' + css.arrowOn} style={mid} data-arrow="on" onClick={() => step(true)}>
          <SymIcon sym="ExpandMore" size={30} style={{ transform: 'rotate(-90deg)' }} />
        </div>
      )}
    </span>
  )
}

/** One place in a row. Memoised on its position: a step of the remote does not render it again. */
const Slot = memo(function Slot(p: { idx: number; n: number; ctx: { current: RowContext }; row: HomeRow; loops: boolean; showNew: boolean; widen: boolean; more: boolean }): JSX.Element {
  const { props, ring } = p.ctx.current
  const row = p.row
  const style = row.style ?? RowStyle.POSTER
  const i = p.idx % p.n
  const pos = p.idx
  const requester = ring.requesterFor(pos)
  const first = p.idx === (props.start ?? 0) && props.firstFocus ? props.firstFocus : null
  // Left from the very first tile does nothing; in a row that does not loop, right from the last neither.
  const edge = p.loops ? (pos === 0 ? railEdge(0, 2) : {}) : railEdge(i, p.n)
  const focus = useMemo<FocusProps>(() => ({ ...edge, requester: first ? [requester, first] : requester }), [requester, first, edge.left, edge.right]) // eslint-disable-line react-hooks/exhaustive-deps
  const ctx = p.ctx

  if (style === RowStyle.SERVICES) {
    const s = row.services![i]
    return <ServiceCard service={s} logo={props.serviceLogo?.(s) ?? null} onClick={() => ctx.current.props.onService?.(s)} focus={focus} />
  }
  if (i === row.cards.length) {
    const more = { onClick: () => ctx.current.props.onMore?.(), focus, className: css.seeAll, style: style === RowStyle.WIDE ? { width: px(WIDE_W), height: px(WIDE_H) } : undefined }
    if (row.id !== CALENDAR_ROW) return <EndTile icon="ExpandMore" turn={-90} name={t('see_all')} {...more} />
    return (
      <Tile {...more} scale={1} ring={false}>
        <Fan name={t('episode_calendar')} line={row.note} look={CALENDAR_LOOK} cards={fanFaces(row.cards).map((c) => <Art key={c.key} url={c.poster} title={c.title} className={css.posterArt} />)} />
        <TileEdge />
      </Tile>
    )
  }
  const c = row.cards[i]
  const onClick = () => ctx.current.props.onClick(c)
  const hold = ctx.current.props.onLongClick ? () => ctx.current.props.onLongClick!(c) : undefined
  if (style === RowStyle.WIDE) return <WideCard card={c} onClick={onClick} onLongClick={hold} framed focus={focus} menuRow={row.id} />
  if (style === RowStyle.TOP) {
    return (
      <div className={css.rankTile}>
        <RankNumeral rank={i + 1} />
        <div className={css.rankPoster}>
          <PosterCard card={c} onClick={onClick} framed onLongClick={hold} menuRow={row.id} focus={focus} />
        </div>
      </div>
    )
  }
  return <PosterCard card={c} onClick={onClick} badge={p.showNew} framed wideOnFocus={p.widen} onLongClick={hold} menuRow={row.id} focus={focus} />
})

/** Points [target] at the tile [source] is on (a requester has the nodes it is attached to). */
function pointAt(target: FocusRequester, source: FocusRequester): void {
  const nodes = target.nodes as FocusNode[]
  nodes.length = 0
  for (const node of source.nodes) nodes.push(node)
}

/**
 * The posters of the next tiles are fetched ahead, so a held button does not run past blank tiles whose
 * pictures are only asked for when they come on screen. The wide look: the wide pictures around the ring
 * are decoded too, so a tile is wide with its picture the moment the ring reaches it.
 * (Kotlin also readies the glow's colour here when `Look.glow` is on; it is off (Prefs.kt's Look default)
 * and has no setting, so that line is left out.)
 */
export function fetchAhead(
  ring: RingRowState, row: HomeRow, wide: boolean, widen: boolean, loops: boolean, el: HTMLElement | null,
  prefetch: { readonly filled: { readonly value: ReadonlyMap<string, Card> }; needArt(key: string, soon?: boolean): void } | null = null,
): void {
  const cards = row.cards
  if (cards.length === 0) return
  const n = cards.length
  const filled = widen && prefetch ? prefetch.filled.value : null
  const cardAt = (step: number): Card => {
    const c0 = cards[floorMod(ring.pos + step, n)]
    const f = filled ? filled.get(c0.key) : undefined
    if (!f) return c0
    return f.poster == null || f.poster.trim() === '' ? f.copy({ poster: c0.poster }) : f
  }
  // The wide look: the wide pictures around the ring decoded in memory, so a tile is wide with its
  // picture the moment the ring reaches it. In the rows above and below too, where the ring would land.
  if (widen) {
    const need: string[] = []
    const soon: string[] = []
    // Behind the ring too: going back left, those tiles turn wide again.
    const from = ring.focused ? -BEHIND : 0
    const to = ring.focused ? 8 : 1
    for (let step = from; step <= to; step++) {
      const c = cardAt(step)
      if (c.keyArt == null && prefetch) prefetch.needArt(c.key, true)
      const urls = wideArtUrls(c)
      if (!urls) continue
      const list = step === 0 || step === 1 ? soon : need
      list.push(urls[0])
      if (urls[1]) list.push(urls[1])
      // A built tile gets its wide pictures in place (Kotlin's rememberWideArt reads them from memory).
      const tile = el ? el.querySelector('[data-index="' + (ring.pos + step) + '"]') : null
      if (tile) warmWide(tile)
    }
    // Held by the row, so they are still there when the ring gets to them (see WideWarm).
    WideWarm.hold(ring, soon.concat(need), ring.focused ? soon.length : 0)
  }
  if (!ring.focused) return
  // Left of the ring as well as right of it: memory lets go of the tiles you passed a while ago, and
  // going back left they came on screen empty.
  for (let step = -BEHIND; step <= AHEAD; step++) {
    if (step === 0) continue
    // A row with ends does not go round: nothing past its first or last tile.
    if (!loops && (ring.pos + step < 0 || ring.pos + step >= n)) continue
    const c = cardAt(step)
    const url = wide ? c.wideImage ?? c.backdrop ?? c.poster : c.poster
    Warm.picture(sized(url, wide ? 'w500' : 'w342'))
  }
}

/** Kotlin's `Math.floorMod`. */
function floorMod(a: number, n: number): number {
  return ((a % n) + n) % n
}

/**
 * The pictures of a row that is about to come on screen, into memory before it does: as many as fit across
 * the screen from the tile the row stands on ([from]: where you left it, the first one in a row not been to),
 * and ([widen]) the wide picture of that tile, which the ring lands on.
 */
export function warmRow(row: HomeRow, widen: boolean, from: number = 0, ahead: Ahead = Ahead.Near): void {
  const n = row.cards.length
  if (n === 0) return
  const wide = row.style === RowStyle.WIDE
  // One before it too: the tile left of the ring is still half in view.
  for (let step = -1; step < Math.min(n - 1, wide ? 5 : 8); step++) {
    const c = row.cards[floorMod(from + step, n)]
    Warm.picture(sized(wide ? c.wideImage ?? c.backdrop ?? c.poster : c.poster, wide ? 'w500' : 'w342'), null, ahead)
  }
  if (widen && row.style === RowStyle.POSTER) {
    const urls = wideArtUrls(row.cards[floorMod(from, n)])
    if (urls) {
      WideWarm.warm(urls[0], ahead)
      if (urls[1]) WideWarm.warm(urls[1], ahead)
    }
  }
}

// ---- one ring for a grid -------------------------------------------------------------------------

/**
 * One selection ring for a whole grid: it slides from the tile you leave to the tile you land on
 * (RING_MOVE_MS, fast-out-slow-in), and stays on that tile while the grid scrolls (it lives inside the
 * grid's moving track), instead of one ring going out and another coming on. The first time it snaps.
 */
export class RingHost {
  el: HTMLElement | null = null
  owner: FocusNode | null = null
  visible = false

  /** The remote landed on [node], whose element is at [x],[y] of [w] × [h] in the host's coordinates. */
  report(node: FocusNode, x: number, y: number, w: number, h: number): void {
    const el = this.el
    if (!el) return
    const first = !this.visible
    this.owner = node
    this.visible = true
    const out = RING_GAP + RING_W
    if (first) el.style.transition = 'opacity 120ms ' + EASE_DEFAULT + ', transform 0s'
    else el.style.transition = ''
    el.style.transform = 'translate3d(' + (x - out * DP) + 'px,' + (y - out * DP) + 'px,0)'
    el.style.width = w + out * 2 * DP + 'px'
    el.style.height = h + out * 2 * DP + 'px'
    el.setAttribute('data-visible', '')
  }

  left(node: FocusNode | null): void {
    if (node && this.owner !== node) return
    this.visible = false
    this.el?.removeAttribute('data-visible')
  }
}

const EASE_DEFAULT = 'cubic-bezier(0.4, 0, 0.2, 1)'

/**
 * A grid (or any area) whose tiles share one sliding selection ring. The grid puts [ring] inside its
 * track (see LazyVerticalGrid's `overlay`), and reports where the remote lands.
 */
export function useRingHost(): { host: RingHost; ring: ReactNode; onFocusTile: (node: FocusNode, tile: HTMLElement, origin: HTMLElement) => void } {
  const host = useConst(() => new RingHost())
  const ref = useCallback((el: HTMLDivElement | null) => (host.el = el), [host])
  useEffect(() => {
    return focusEngine.onMove((to) => {
      if (!to && host.visible) host.left(null)
    })
  }, [host])
  const onFocusTile = useCallback(
    (node: FocusNode, tile: HTMLElement, origin: HTMLElement) => {
      let x = 0
      let y = 0
      let at: HTMLElement | null = tile
      while (at && at !== origin) {
        x += at.offsetLeft
        y += at.offsetTop
        at = at.offsetParent as HTMLElement | null
      }
      host.report(node, x, y, tile.offsetWidth, tile.offsetHeight)
    },
    [host],
  )
  return { host, ring: <div ref={ref} className={css.hostRing} />, onFocusTile }
}
