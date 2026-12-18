/**
 * `LazyRow` and `LazyColumn`, as the app uses them on a TV:
 *
 *   - only the items near the screen are built (plus the cache window of `rememberAheadListState`),
 *     keyed by item; the item with the remote and its neighbours are always there, so an arrow finds them;
 *   - the list is a focus group, as in Compose;
 *   - when the remote lands on something inside, the list scrolls by the BringIntoViewSpec in force
 *     (`WithPivot` in Components, or Compose's own TV default) with that spec's animation;
 *   - it scrolls by moving one element (the track) with `transform`, so a step re-renders nothing and the
 *     timing is the same on every TV. New items are built when the list has come to rest, or at once
 *     when the next step would need one that is missing.
 */
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { sortedWith } from '../collections'
import { focusEngine, type FocusNode, type FocusProps } from '../focus/engine'
import { useFocusGroup } from '../focus/react'
import { DP, STAGE_H, STAGE_W, stageScale } from '../stage'
import {
  bringIntoView,
  clampScroll,
  firstVisibleIndex,
  measuredLayout,
  TvBringIntoViewSpec,
  uniformLayout,
  wantRange,
  windowAction,
  type AxisLayout,
  type BringIntoViewSpec,
  type Range,
  type WindowInput,
} from './layout'
import { LazyListState } from './LazyListState'

/** `LocalBringIntoViewSpec`: what `WithPivot` sets for the lists inside it. */
export const LocalBringIntoViewSpec = createContext<BringIntoViewSpec>(TvBringIntoViewSpec)

export interface PaddingValues {
  start?: number
  end?: number
  top?: number
  bottom?: number
}

/** What a list tells whoever draws around it (a row's ring), after every step. */
export interface ListInfo {
  scroll: number
  viewport: number
  layout: AxisLayout
  /** The item with the remote, -1 when it is elsewhere. */
  focused: number
  animate: boolean
}

export interface LazyListProps {
  /** LazyRow: 'horizontal'; LazyColumn: 'vertical'. */
  orientation: 'horizontal' | 'vertical'
  state?: LazyListState
  count: number
  /** `key = { … }`: what identifies the item, so it keeps its element when the list changes. */
  itemKey: (index: number) => string | number
  /**
   * Size of an item along the list, in dp. A number: all items are that size (a row of tiles, any
   * length). A function: a first guess per item; the real size is measured once it is built.
   */
  itemSize: number | ((index: number) => number)
  /** In a row whose selected tile turns wide: its width (dp) while the remote is on it. */
  focusedItemSize?: number
  /** `Arrangement.spacedBy(…)`, dp. */
  spacing?: number
  /** `contentPadding`, dp. */
  contentPadding?: PaddingValues
  /** The scroll rule; by default the one `WithPivot` sets (or Compose's own on a TV). */
  pivot?: BringIntoViewSpec
  /** The focus part of the list's own Modifier (`focusProperties { enter = … }`). */
  focus?: FocusProps
  gate?: boolean
  className?: string
  style?: CSSProperties
  children: (index: number) => ReactNode
  /** The remote landed on [index] (or something inside it). Called during the step, before any drawing. */
  /**
   * The remote landed on item [index]. [lies] is given only when the pointer chose it: the list stayed
   * where it was, and the item lies this many stage pixels from the list's start edge.
   */
  onFocusItem?: (index: number, node: FocusNode, lies?: number) => void
  /** The remote left the list. */
  onFocusLeft?: () => void
  /** Drawn inside the moving track, over the items (a grid's sliding ring). */
  overlay?: ReactNode
  onInfo?: (info: ListInfo) => void
  'data-testid'?: string
}

/** Items built at once beyond what is needed, so a held button does not rebuild the list every step. */
const CHUNK_ROW = 4
const CHUNK_COLUMN = 1

interface Model {
  props: LazyListProps
  layout: AxisLayout
  scroll: number
  viewport: number
  focused: number
  direction: number
  built: Range
  sizes: number[] | null
  timer: ReturnType<typeof setTimeout> | null
  /** True once the track has been placed without a transition, so the next slide starts from there. */
  placed: boolean
  /** The number of items changed in the last drawing: the built window is worked out again after it. */
  recount: boolean
}

function makeLayout(p: LazyListProps, focused: number, sizes: number[] | null): AxisLayout {
  const pad = p.contentPadding ?? {}
  const horizontal = p.orientation === 'horizontal'
  const padStart = (horizontal ? pad.start : pad.top) ?? 0
  const padEnd = (horizontal ? pad.end : pad.bottom) ?? 0
  const spacing = (p.spacing ?? 0) * DP
  if (typeof p.itemSize === 'number') {
    const grown = p.focusedItemSize !== undefined ? focused : -1
    return uniformLayout(p.count, p.itemSize * DP, spacing, padStart * DP, padEnd * DP, grown, (p.focusedItemSize ?? p.itemSize) * DP)
  }
  const guess = p.itemSize
  const s: number[] = []
  for (let i = 0; i < p.count; i++) s.push(sizes && sizes[i] !== undefined ? sizes[i] : guess(i) * DP)
  return measuredLayout(s, spacing, padStart * DP, padEnd * DP)
}

/** One built item. Memoised: the list re-rendering to build more does not re-render the ones there. */
const LazyItem = memo(function LazyItem(props: { index: number; render: (i: number) => ReactNode; style: CSSProperties; className?: string }) {
  return (
    <div data-index={props.index} className={props.className} style={props.style}>
      {props.render(props.index)}
    </div>
  )
})

/** `LazyRow` / `LazyColumn`. */
export function LazyList(props: LazyListProps): JSX.Element {
  const horizontal = props.orientation === 'horizontal'
  const parentSpec = useContext(LocalBringIntoViewSpec)
  const state = useMemo(() => props.state ?? new LazyListState(), [props.state])
  const group = useFocusGroup({ focus: props.focus, gate: props.gate })
  const track = useRef<HTMLDivElement | null>(null)
  const root = useRef<HTMLDivElement | null>(null)

  const m = useRef<Model | null>(null)
  if (!m.current) {
    const viewport = horizontal ? STAGE_W : STAGE_H
    const layout = makeLayout(props, -1, null)
    let scroll = state.scroll
    if (state.pending) scroll = clampScroll(layout.offsetOf(state.pending.index) - startPad(props) + state.pending.offset * DP, layout, viewport)
    const model: Model = { props, layout, scroll, viewport, focused: -1, direction: 0, built: { from: 0, to: 0 }, sizes: null, timer: null, placed: false, recount: false }
    model.built = wantRange(windowInput(model, state, horizontal))
    m.current = model
  }
  const model = m.current
  const spec = props.pivot ?? parentSpec
  // The newest props for the handlers that run outside React (the focus engine's).
  const specRef = useRef(spec)
  specRef.current = spec
  if (model.props !== props) {
    const countChanged = model.props.count !== props.count || model.props.itemSize !== props.itemSize
    model.props = props
    if (countChanged) {
      if (model.sizes && model.sizes.length > props.count) model.sizes.length = props.count
      model.layout = makeLayout(props, model.focused, model.sizes)
      if (model.focused >= props.count) model.focused = -1
      // The layout is new already; after this drawing the built window has to follow (items that came
      // later, results of a search, are built without waiting for a step of the remote).
      model.recount = true
    }
  }

  const [built, setBuilt] = useState<Range>(model.built)
  // When the item count changes the window may point past the end: kept within it while drawing.
  const from = Math.min(built.from, props.count)
  const to = Math.min(built.to, props.count)

  const itemStyle = useMemo<CSSProperties>(() => {
    const gap = (props.spacing ?? 0) * DP + 'px'
    return horizontal
      ? { position: 'relative', flexShrink: 0, marginRight: gap }
      : { position: 'relative', flexShrink: 0, marginBottom: gap }
  }, [horizontal, props.spacing])

  // ---- moving the track --------------------------------------------------------------------------
  const api = useMemo(() => {
    const place = (target: number, animate: boolean) => {
      const md = m.current!
      const el = track.current
      const moved = Math.abs(target - md.scroll) >= 0.5
      if (moved) md.direction = target > md.scroll ? 1 : -1
      md.scroll = target
      state.scroll = target
      if (el) {
        ;(el as TrackElement).lazyScroll = target
        ;(el as TrackElement).lazyHorizontal = horizontal
      }
      if (el && (moved || !md.placed)) {
        const anim = specRef.current.scrollAnimation
        if (animate && md.placed) {
          el.style.transition = 'transform ' + anim.durationMs + 'ms ' + anim.easing
        } else {
          el.style.transition = 'none'
        }
        el.style.transform = horizontal ? 'translate3d(' + -target + 'px,0,0)' : 'translate3d(0,' + -target + 'px,0)'
        if (!animate || !md.placed) {
          // Read once so the jump is drawn before any later slide starts from it.
          void el.offsetWidth
          md.placed = true
        }
      }
      state.firstVisible.value = firstVisibleIndex(md.layout, target)
      md.props.onInfo?.({ scroll: target, viewport: md.viewport, layout: md.layout, focused: md.focused, animate })
      updateWindow()
    }
    const updateWindow = () => {
      const md = m.current!
      const input = windowInput(md, state, horizontal)
      const chunk = input.chunk
      const action = windowAction(md.built, input, chunk * 2)
      if (action === 'keep') return
      if (md.timer) clearTimeout(md.timer)
      md.timer = null
      if (action === 'now') {
        md.built = wantRange(input)
        setBuilt(md.built)
        return
      }
      // Built when the list has come to rest: building during a slide is what makes a list stutter.
      const wait = specRef.current.scrollAnimation.durationMs + 60
      md.timer = setTimeout(() => {
        md.timer = null
        md.built = wantRange(windowInput(md, state, horizontal))
        setBuilt(md.built)
      }, wait)
    }
    const relayout = () => {
      const md = m.current!
      md.layout = makeLayout(md.props, md.focused, md.sizes)
    }
    return { place, updateWindow, relayout }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [horizontal, state])

  // The remote moving: scroll to show where it landed.
  useEffect(() => {
    const groupNode = group.node
    return onListMove(root, (to) => {
      const md = m.current!
      const inside = !!to && focusEngine.contains(groupNode, to)
      if (!inside) {
        if (md.focused >= 0) {
          md.focused = -1
          md.props.onFocusLeft?.()
          if (md.props.focusedItemSize !== undefined) {
            // The selected tile is a poster again: the row is shorter; nothing slides.
            api.relayout()
            api.place(clampScroll(md.scroll, md.layout, md.viewport), false)
          }
        }
        return
      }
      const found = itemOf(to!, track.current)
      if (!found) return
      const { index, item } = found
      if (index !== md.focused) {
        md.focused = index
        if (md.props.focusedItemSize !== undefined) api.relayout()
      }
      if (focusEngine.byPointer) {
        // Pointed at, not walked to: the tile is selected where it lies. Sliding it to its usual place
        // would bring another tile under the pointer, which would take focus and slide in turn.
        const stay = clampScroll(md.scroll, md.layout, md.viewport)
        md.props.onFocusItem?.(index, to!, md.layout.offsetOf(index) - stay)
        api.place(stay, false)
        return
      }
      md.props.onFocusItem?.(index, to!)
      const el = to!.element!
      const inner = offsetWithin(el, item, horizontal)
      const size = horizontal ? el.offsetWidth : el.offsetHeight
      const target = bringIntoView(specRef.current, md.scroll, md.layout.offsetOf(index) + inner, size, md.viewport, md.layout)
      api.place(target, true)
    })
  }, [api, group.node])

  // The state's calls.
  useEffect(() => {
    state.host = {
      get totalItemsCount() {
        return m.current!.props.count
      },
      scrollToItem(index, offset, animate) {
        const md = m.current!
        const target = clampScroll(md.layout.offsetOf(index) - startPad(md.props) * DP + offset * DP, md.layout, md.viewport)
        api.place(target, animate)
      },
    }
    return () => {
      if (state.host && m.current) state.host = null
      const md = m.current
      if (md?.timer) clearTimeout(md.timer)
    }
  }, [api, state])

  // After every drawing: the real size of the screen and of measured items; the track where it belongs.
  useLayoutEffect(() => {
    const md = m.current!
    let changed = false
    const r = root.current
    if (r) {
      const v = horizontal ? r.clientWidth : r.clientHeight
      if (v > 0 && v !== md.viewport) {
        md.viewport = v
        changed = true
      }
    }
    if (typeof md.props.itemSize === 'function' && track.current) {
      if (!md.sizes) md.sizes = []
      const kids = track.current.children
      for (let k = 0; k < kids.length; k++) {
        const kid = kids[k] as HTMLElement
        const at = kid.getAttribute('data-index')
        if (at === null) continue
        // Exact to the fraction (offsetHeight rounds, and half pixels add up over a page of rows).
        const box = kid.getBoundingClientRect()
        const size = (horizontal ? box.width : box.height) / stageScale()
        const i = Number(at)
        if (md.sizes[i] !== size) {
          md.sizes[i] = size
          changed = true
        }
      }
    }
    const recount = md.recount
    md.recount = false
    if (changed || !md.placed) {
      api.relayout()
      let target = clampScroll(md.scroll, md.layout, md.viewport)
      if (state.pending) {
        target = clampScroll(md.layout.offsetOf(state.pending.index) - startPad(md.props) * DP + state.pending.offset * DP, md.layout, md.viewport)
        state.pending = null
      }
      api.place(target, false)
    } else if (recount || props.count !== md.layout.count) {
      api.relayout()
      api.place(clampScroll(md.scroll, md.layout, md.viewport), false)
    }
  })

  const pad = props.contentPadding ?? {}
  // The padding after the last item belongs to the content, as in Compose: a list that is as long as its
  // content (a panel that grows with its lines) has it under its last item. Every item carries the spacing
  // after it, the last one too: the track takes that one back, so it is as long as the layout says.
  const afterLast = props.count > 0 ? -(props.spacing ?? 0) * DP + 'px' : 0
  const trackStyle: CSSProperties = horizontal
    ? {
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingLeft: (pad.start ?? 0) * DP + 'px',
        paddingRight: (pad.end ?? 0) * DP + 'px',
        marginRight: afterLast,
        paddingTop: (pad.top ?? 0) * DP + 'px',
        paddingBottom: (pad.bottom ?? 0) * DP + 'px',
        willChange: 'transform',
        position: 'relative',
      }
    : {
        display: 'flex',
        flexDirection: 'column',
        paddingTop: (pad.top ?? 0) * DP + 'px',
        paddingBottom: (pad.bottom ?? 0) * DP + 'px',
        marginBottom: afterLast,
        paddingLeft: (pad.start ?? 0) * DP + 'px',
        paddingRight: (pad.end ?? 0) * DP + 'px',
        willChange: 'transform',
        position: 'relative',
      }
  // Everything before the first built item, as one empty block of its size.
  const before = from > 0 ? model.layout.offsetOf(from) - model.layout.offsetOf(0) : 0
  const spacer: CSSProperties = horizontal ? { flexShrink: 0, width: before + 'px', height: '1px' } : { flexShrink: 0, height: before + 'px' }

  const items: ReactNode[] = []
  for (let i = from; i < to; i++) {
    items.push(<LazyItem key={props.itemKey(i)} index={i} render={props.children} style={itemStyle} />)
  }

  const rootStyle: CSSProperties = { overflow: 'hidden', position: 'relative', ...props.style }
  const setRoot = (el: HTMLDivElement | null) => {
    root.current = el
    group.ref(el)
  }
  return (
    <group.Provider>
      <div ref={setRoot} className={props.className} style={rootStyle} data-testid={props['data-testid']} data-lazy={props.orientation}>
        <div ref={track} data-track="" style={trackStyle}>
          {before > 0 ? <div key="__before" style={spacer} /> : null}
          {items}
          {props.overlay}
        </div>
      </div>
    </group.Provider>
  )
}

function startPad(p: LazyListProps): number {
  const pad = p.contentPadding ?? {}
  return (p.orientation === 'horizontal' ? pad.start : pad.top) ?? 0
}

function windowInput(md: Model, state: LazyListState, horizontal: boolean): WindowInput {
  return {
    layout: md.layout,
    scroll: md.scroll,
    viewport: md.viewport,
    ahead: state.ahead * DP,
    behind: state.behind * DP,
    focused: md.focused,
    direction: md.direction,
    chunk: horizontal ? CHUNK_ROW : CHUNK_COLUMN,
  }
}

/**
 * The lists hear the remote move innermost first: a list inside another (a grid in a page) has scrolled
 * before the list around it measures where the focused tile now is.
 */
const listeners: Array<{ root: { current: HTMLElement | null }; fn: (to: FocusNode | null) => void }> = []
let subscribed = false

function depthOf(el: HTMLElement | null): number {
  let d = 0
  for (let at = el; at; at = at.parentElement) d++
  return d
}

function onListMove(root: { current: HTMLElement | null }, fn: (to: FocusNode | null) => void): () => void {
  if (!subscribed) {
    subscribed = true
    focusEngine.onMove((to) => {
      const order = sortedWith(
        listeners.map((l) => ({ l, depth: depthOf(l.root.current) })),
        (a, b) => b.depth - a.depth,
      )
      order.forEach((o) => o.l.fn(to))
    })
  }
  const entry = { root, fn }
  listeners.push(entry)
  return () => {
    const i = listeners.indexOf(entry)
    if (i >= 0) listeners.splice(i, 1)
  }
}

/** A list's track remembers where it is scrolled to, for a list around it to measure through. */
type TrackElement = HTMLElement & { lazyScroll?: number; lazyHorizontal?: boolean }

/** The built item [node] is in, and its index. */
function itemOf(node: FocusNode, track: HTMLElement | null): { index: number; item: HTMLElement } | null {
  let el: HTMLElement | null = node.element
  while (el && el.parentElement !== track) el = el.parentElement
  if (!el || !track) return null
  const at = el.getAttribute('data-index')
  return at === null ? null : { index: Number(at), item: el }
}

/** How far [el] sits from the start of [item] along the axis, by layout (transforms do not count). */
function offsetWithin(el: HTMLElement, item: HTMLElement, horizontal: boolean): number {
  let d = 0
  let at: HTMLElement | null = el
  while (at && at !== item) {
    d += horizontal ? at.offsetLeft : at.offsetTop
    const parent = at.offsetParent as HTMLElement | null
    if (parent === item || !parent) break
    if (!item.contains(parent)) break
    // A list inside this item (a row in a column, a grid in a page): where it is scrolled to counts.
    const inner = (parent as TrackElement).lazyScroll
    if (inner && (parent as TrackElement).lazyHorizontal === horizontal) d -= inner
    at = parent
  }
  return d
}

/** `LazyRow`. */
export function LazyRow(props: Omit<LazyListProps, 'orientation'>): JSX.Element {
  return <LazyList {...props} orientation="horizontal" />
}

/** `LazyColumn`. */
export function LazyColumn(props: Omit<LazyListProps, 'orientation'>): JSX.Element {
  return <LazyList {...props} orientation="vertical" />
}
