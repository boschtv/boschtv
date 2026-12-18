/**
 * The arithmetic of Compose's lazy lists, without any drawing: where each item sits, how far a list
 * scrolls to bring the focused item into view (BringIntoViewSpec), which item is the first visible one,
 * and which items are built. Everything is in stage pixels (dp × 2), along the list's own axis.
 *
 * Kept free of the DOM so the rules can be tested one by one against the Kotlin numbers.
 */
import { DP } from '../stage'

// ---- how a step scrolls ------------------------------------------------------------------------------

/** How a list scrolls to show the item the remote lands on: Compose's BringIntoViewSpec. */
export interface BringIntoViewSpec {
  /**
   * How far to scroll (positive: further along) for an item at [offset] (from the start of the visible
   * area) of [size], in a visible area of [containerSize]. The list then keeps the result inside its range.
   */
  calculateScrollDistance(offset: number, size: number, containerSize: number): number
  /** The CSS transition of one step: duration in ms and timing function. */
  readonly scrollAnimation: ScrollAnimation
}

export interface ScrollAnimation {
  durationMs: number
  easing: string
}

/** Compose's LinearOutSlowInEasing (`tween(…, easing = LinearOutSlowInEasing)`). */
export const LinearOutSlowInEasing = 'cubic-bezier(0, 0, 0.2, 1)'
/** Compose's FastOutSlowInEasing, also the easing of a plain `tween(ms)`. */
export const FastOutSlowInEasing = 'cubic-bezier(0.4, 0, 0.2, 1)'
/** A plain `tween(ms)` in Compose eases with FastOutSlowIn. */
export const DefaultTweenEasing = FastOutSlowInEasing

/**
 * Compose's own scroll for a focused item when an app sets none, on a TV (a device with the leanback
 * feature): `PivotBringIntoViewSpec` in foundation's BringIntoViewSpec.android.kt (read from the 1.13 build
 * the app uses): the item's leading edge goes to 30 % of the list, unless it would then not fit.
 * Its animation is Compose's default `spring()` (critically damped, stiffness 1500): it settles within
 * about 220 ms; the curve below follows it within 2.5 % of the distance.
 */
export const TvBringIntoViewSpec: BringIntoViewSpec = {
  calculateScrollDistance(offset, size, containerSize) {
    const parentFraction = 0.3
    const childFraction = 0
    const leading = offset
    const trailing = offset + size
    const sizeOfItem = Math.abs(trailing - leading)
    const childSmallerThanParent = sizeOfItem <= containerSize
    const initialTarget = parentFraction * containerSize - childFraction * sizeOfItem
    const spaceAvailable = containerSize - initialTarget
    const target = childSmallerThanParent && spaceAvailable < sizeOfItem ? containerSize - sizeOfItem : initialTarget
    return leading - target
  },
  scrollAnimation: { durationMs: 220, easing: 'cubic-bezier(0.25, 0.4, 0.1, 1)' },
}

// ---- items along the axis ----------------------------------------------------------------------------

/**
 * Where items sit along a list. [sizeOf] is in stage pixels; [spacing] is Arrangement.spacedBy; the
 * paddings are the list's contentPadding along its axis. [grown]: one item (the one with the remote, in a
 * row whose selected tile turns wide) that is [grownSize] instead of its usual size.
 */
export interface AxisLayout {
  readonly count: number
  offsetOf(index: number): number
  sizeOf(index: number): number
  /** The whole content, paddings included. */
  readonly contentSize: number
  /** The index of the item at [position] (or the nearest one), for finding what is on screen. */
  indexAt(position: number): number
}

/** Items that are all the same size (a row of tiles): works for any count, an endless row's too. */
export function uniformLayout(
  count: number,
  size: number,
  spacing: number,
  padStart: number,
  padEnd: number,
  grown: number = -1,
  grownSize: number = size,
): AxisLayout {
  const step = size + spacing
  const extra = grown >= 0 && grown < count ? grownSize - size : 0
  const offsetOf = (i: number) => padStart + i * step + (extra !== 0 && i > grown ? extra : 0)
  const sizeOf = (i: number) => (i === grown && extra !== 0 ? grownSize : size)
  const contentSize = count === 0 ? padStart + padEnd : padStart + count * size + (count - 1) * spacing + extra + padEnd
  return {
    count,
    offsetOf,
    sizeOf,
    contentSize,
    indexAt(position) {
      if (count === 0) return 0
      let i = Math.floor((position - padStart) / step)
      if (extra !== 0 && i > grown) i = Math.max(grown, Math.floor((position - padStart - extra) / step))
      return Math.max(0, Math.min(count - 1, i))
    },
  }
}

/** Items of their own sizes (rows of a page: a row of wide tiles is taller than a row of posters). */
export function measuredLayout(sizes: readonly number[], spacing: number, padStart: number, padEnd: number): AxisLayout {
  const count = sizes.length
  const offsets: number[] = new Array(count)
  let at = padStart
  for (let i = 0; i < count; i++) {
    offsets[i] = at
    at += sizes[i] + (i < count - 1 ? spacing : 0)
  }
  const contentSize = at + padEnd
  return {
    count,
    offsetOf: (i) => (i < count ? offsets[i] : contentSize - padEnd),
    sizeOf: (i) => sizes[i] ?? 0,
    contentSize,
    indexAt(position) {
      if (count === 0) return 0
      let lo = 0
      let hi = count - 1
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (offsets[mid] <= position) lo = mid
        else hi = mid - 1
      }
      return lo
    },
  }
}

// ---- scrolling -------------------------------------------------------------------------------------

/** How far the list can scroll: 0 when everything fits. */
export function maxScroll(layout: AxisLayout, viewport: number): number {
  return Math.max(0, layout.contentSize - viewport)
}

export function clampScroll(scroll: number, layout: AxisLayout, viewport: number): number {
  return Math.max(0, Math.min(maxScroll(layout, viewport), scroll))
}

/**
 * Where the list scrolls to when the remote lands on something at [offset] (in content coordinates) of
 * [size]: the spec's distance from the present scroll, kept within the list's range, as Compose's
 * ContentInViewNode does. [offset] and [size] are of the focused tile itself, which may sit inside the item.
 */
export function bringIntoView(spec: BringIntoViewSpec, scroll: number, offset: number, size: number, viewport: number, layout: AxisLayout): number {
  return clampScroll(wantedScroll(spec, scroll, offset, size, viewport), layout, viewport)
}

/**
 * The same before the list's range is applied: where the spec would have the list if it were long enough.
 * A list whose sizes are partly guesses keeps this, so that it ends up right once they are measured.
 */
export function wantedScroll(spec: BringIntoViewSpec, scroll: number, offset: number, size: number, viewport: number): number {
  return scroll + spec.calculateScrollDistance(offset - scroll, size, viewport)
}

/**
 * `LazyListState.firstVisibleItemIndex`: the first item any part of which is past the start of the list.
 * (Compose counts an item as visible while its end is still past the list's start.)
 */
export function firstVisibleIndex(layout: AxisLayout, scroll: number): number {
  if (layout.count === 0) return 0
  let i = layout.indexAt(scroll)
  while (i < layout.count - 1 && layout.offsetOf(i) + layout.sizeOf(i) <= scroll) i++
  return i
}

/** The items from [from] (inclusive) to [to] (exclusive) any part of which lies between [start] and [end]. */
export function rangeOver(layout: AxisLayout, start: number, end: number): Range {
  if (layout.count === 0) return { from: 0, to: 0 }
  let from = layout.indexAt(start)
  while (from > 0 && layout.offsetOf(from - 1) + layout.sizeOf(from - 1) > start) from--
  while (from < layout.count - 1 && layout.offsetOf(from) + layout.sizeOf(from) <= start) from++
  let to = layout.indexAt(end)
  while (to < layout.count - 1 && layout.offsetOf(to + 1) < end) to++
  if (layout.offsetOf(to) >= end && to > from) to--
  return { from, to: to + 1 }
}

// ---- which items are built --------------------------------------------------------------------------

export interface Range {
  from: number
  to: number
}

export const contains = (outer: Range, inner: Range): boolean => inner.from >= outer.from && inner.to <= outer.to

export function union(a: Range, b: Range): Range {
  if (a.to <= a.from) return b
  if (b.to <= b.from) return a
  return { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) }
}

export interface WindowInput {
  layout: AxisLayout
  /** Where the list is going to (the end of the slide that has just started). */
  scroll: number
  viewport: number
  /** Built ahead of the screen and kept behind it (rememberAheadListState's cache window), in pixels. */
  ahead: number
  behind: number
  /** The item with the remote, or -1: it and its neighbours are always built, so an arrow finds them. */
  focused: number
  /** Which way the list last moved: +1 further, -1 back, 0 not known. Extra items are built that way. */
  direction: number
  /** How many extra items are built at once, so a held button does not rebuild the list on every step. */
  chunk: number
}

/**
 * Which items must be built right now: what is on screen at the end of the slide, and the focused item
 * with one on each side (focus search only finds what exists). When the built items do not cover this,
 * the list is rebuilt at once.
 */
export function mustRange(w: WindowInput): Range {
  const screen = rangeOver(w.layout, w.scroll, w.scroll + w.viewport)
  if (w.focused < 0) return screen
  return union(screen, { from: Math.max(0, w.focused - 1), to: Math.min(w.layout.count, w.focused + 2) })
}

/**
 * Which items should be built when the list is at rest: the screen plus the cache window either side
 * (Compose's LazyLayoutCacheWindow), plus [chunk] items more in the direction of travel.
 */
export function wantRange(w: WindowInput): Range {
  const r = union(rangeOver(w.layout, w.scroll - w.behind, w.scroll + w.viewport + w.ahead), mustRange(w))
  const from = w.direction < 0 ? r.from - w.chunk : r.from
  const to = w.direction > 0 ? r.to + w.chunk : r.to
  return { from: Math.max(0, from), to: Math.min(w.layout.count, to) }
}

/**
 * What to do with the built items [built] after a step: 'now' when something needed is missing,
 * 'later' when the window is out of date but nothing needed is missing (rebuilt once the list rests),
 * 'keep' when nothing needs to change. [slack] items too many on a side are tolerated before trimming.
 */
export function windowAction(built: Range, w: WindowInput, slack: number): 'now' | 'later' | 'keep' {
  if (!contains(built, mustRange(w))) return 'now'
  const want = wantRange({ ...w, direction: 0, chunk: 0 })
  if (!contains(built, want)) return 'later'
  if (want.from - built.from > slack || built.to - want.to > slack) return 'later'
  return 'keep'
}

/** dp to stage pixels, for numbers that come in dp. */
export const dpx = (n: number): number => n * DP
