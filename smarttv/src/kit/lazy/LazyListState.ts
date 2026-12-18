/**
 * `LazyListState`: where a lazy list is scrolled to, readable from outside, and the calls that move it
 * (`scrollToItem`, `animateScrollToItem`). `firstVisibleItemIndex` is a flow, so a screen that only needs
 * to know "past the first row" re-renders when that changes, not on every step.
 *
 * `rememberAheadListState(ahead, behind)` of Components.kt is this with its cache window: how far beside
 * the screen items are built ahead of time, in dp.
 */
import { MutableStateFlow } from '../flow'

/** What a mounted list does for its state. */
export interface ListHost {
  scrollToItem(index: number, offset: number, animate: boolean): void
  readonly totalItemsCount: number
}

export class LazyListState {
  /** `firstVisibleItemIndex`, as a flow (`useFlow(state.firstVisible)`). */
  readonly firstVisible: MutableStateFlow<number>
  /** The present scroll, in stage pixels from the start of the content. */
  scroll = 0
  /** The list it belongs to, while that is on screen. */
  host: ListHost | null = null
  /** An index asked for before the list was there: it starts there. */
  pending: { index: number; offset: number } | null = null

  constructor(
    initialFirstVisibleItemIndex = 0,
    /** dp built ahead of the screen (LazyLayoutCacheWindow ahead). */
    readonly ahead = 0,
    /** dp kept behind it. */
    readonly behind = ahead,
  ) {
    this.firstVisible = new MutableStateFlow(initialFirstVisibleItemIndex)
    if (initialFirstVisibleItemIndex > 0) this.pending = { index: initialFirstVisibleItemIndex, offset: 0 }
  }

  get firstVisibleItemIndex(): number {
    return this.firstVisible.value
  }

  get layoutInfo(): { totalItemsCount: number } {
    return { totalItemsCount: this.host ? this.host.totalItemsCount : 0 }
  }

  /** Jumps: the item's start goes to the start of the list (after its content padding). */
  scrollToItem(index: number, scrollOffset = 0): Promise<void> {
    if (this.host) this.host.scrollToItem(index, scrollOffset, false)
    else this.pending = { index, offset: scrollOffset }
    return Promise.resolve()
  }

  /** Slides there, with the list's step animation. */
  animateScrollToItem(index: number, scrollOffset = 0): Promise<void> {
    if (this.host) this.host.scrollToItem(index, scrollOffset, true)
    else this.pending = { index, offset: scrollOffset }
    return Promise.resolve()
  }
}
