// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FocusRequester } from '../focus/engine'
import { Focusable, FocusRoot } from '../focus/react'
import { TvBringIntoViewSpec } from './layout'
import { findIndexByKey, LazyColumn, LazyRow } from './LazyList'
import { LazyListState } from './LazyListState'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
const sizes = { clientHeight: 0, clientWidth: 0 }
const real: Record<string, PropertyDescriptor | undefined> = {}

beforeEach(() => {
  // jsdom lays nothing out: every box says it is 600 high, a screenful of 100 dp (200 px) rows is three.
  for (const name of Object.keys(sizes) as Array<keyof typeof sizes>) {
    real[name] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => 600 })
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  for (const name of Object.keys(sizes)) {
    const was = real[name]
    if (was) Object.defineProperty(HTMLElement.prototype, name, was)
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
  }
})

const list = (count: number) =>
  h(FocusRoot, null, h(LazyColumn, { count, itemKey: (i: number) => i, itemSize: 100, children: (i: number) => h('div', { 'data-row': i }, 'row ' + i) }))

const built = () => host.querySelectorAll('[data-row]').length

describe('LazyColumn', () => {
  it('builds what is on screen, not the whole list', () => {
    act(() => root.render(list(500)))
    expect(built()).toBeGreaterThanOrEqual(3)
    expect(built()).toBeLessThan(60)
  })

  it('builds items that arrive after it was shown empty, without a step of the remote', () => {
    act(() => root.render(list(0)))
    expect(built()).toBe(0)
    // The results of a search come in.
    act(() => root.render(list(40)))
    expect(built()).toBeGreaterThanOrEqual(3)
  })

  it('builds the rest when a short list grows', () => {
    act(() => root.render(list(1)))
    expect(built()).toBe(1)
    act(() => root.render(list(40)))
    expect(built()).toBeGreaterThanOrEqual(3)
  })

  // The DOM has to be as long as the layout the list scrolls by: Compose counts the padding after the last
  // item, and has spacing only between items. A panel that grows with its lines takes its height from this.
  it('has its padding under the last item, and no spacing after it', () => {
    const padded = (count: number) =>
      h(FocusRoot, null, h(LazyColumn, { count, itemKey: (i: number) => i, itemSize: 34, spacing: 3, contentPadding: { start: 18, end: 18, top: 22, bottom: 22 }, children: (i: number) => h('div', { 'data-row': i }) }))
    act(() => root.render(padded(4)))
    const track = host.querySelector('[data-track]') as HTMLElement
    expect(track.style.paddingTop).toBe('44px')
    expect(track.style.paddingBottom).toBe('44px')
    expect(track.style.marginBottom).toBe('-6px')
    expect((host.querySelector('[data-row="3"]') as HTMLElement).parentElement?.style.marginBottom).toBe('6px')
    // Nothing to take back from an empty list.
    act(() => root.render(padded(0)))
    expect((host.querySelector('[data-track]') as HTMLElement).style.marginBottom).toBe('0px')
  })

  it('a row has its padding after the last item too', () => {
    act(() => root.render(h(FocusRoot, null, h(LazyRow, { count: 3, itemKey: (i: number) => i, itemSize: 100, spacing: 10, contentPadding: { start: 48, end: 48 }, children: (i: number) => h('div', { 'data-row': i }) }))))
    const track = host.querySelector('[data-track]') as HTMLElement
    expect(track.style.paddingLeft).toBe('96px')
    expect(track.style.paddingRight).toBe('96px')
    expect(track.style.marginRight).toBe('-20px')
  })
})

// Compose keeps a list on an item (firstVisibleItemIndex and its offset), and follows that item by its key.
describe('a list stays on the item it shows when the list changes', () => {
  const keyed = (keys: string[], state: LazyListState) =>
    h(FocusRoot, null, h(LazyColumn, { state, count: keys.length, itemKey: (i: number) => keys[i], itemSize: 100, children: (i: number) => h('div', { 'data-row': keys[i] }, keys[i]) }))
  /** How far the list is scrolled, in stage pixels (jsdom writes the transform its own way). */
  const at = () => Math.abs(Number(/translate3d\([^,]*,\s*(-?[\d.]+)px/.exec((host.querySelector('[data-track]') as HTMLElement).style.transform)![1]))
  const letters = 'abcdefghijklmnopqrstuvwxyz'.split('')

  it('items arrive before it: it moves with them', () => {
    const state = new LazyListState()
    act(() => root.render(keyed(letters, state)))
    act(() => void state.scrollToItem(2))
    expect(at()).toBe(400)
    expect(state.firstVisibleItemIndex).toBe(2)
    act(() => root.render(keyed(['x', 'y'].concat(letters), state)))
    expect(at()).toBe(800)
    expect(state.firstVisibleItemIndex).toBe(4)
    expect(host.querySelector('[data-row="c"]')).not.toBeNull()
  })

  it('at its top: a row that arrives above the first one is not shown, as on Android', () => {
    const state = new LazyListState()
    act(() => root.render(keyed(letters, state)))
    expect(state.firstVisibleItemIndex).toBe(0)
    act(() => root.render(keyed(['new'].concat(letters), state)))
    expect(at()).toBe(200)
    expect(state.firstVisibleItemIndex).toBe(1)
    // Until something scrolls to it.
    act(() => void state.scrollToItem(0))
    expect(at()).toBe(0)
  })

  it('items before it go away: the same', () => {
    const state = new LazyListState()
    act(() => root.render(keyed(letters, state)))
    act(() => void state.scrollToItem(3))
    act(() => root.render(keyed(letters.slice(2), state)))
    expect(at()).toBe(200)
    expect(state.firstVisibleItemIndex).toBe(1)
  })

  it('the item itself goes away: the same place in the list', () => {
    const state = new LazyListState()
    act(() => root.render(keyed(letters, state)))
    act(() => void state.scrollToItem(2))
    act(() => root.render(keyed(letters.filter((k) => k !== 'c'), state)))
    expect(at()).toBe(400)
    expect(state.firstVisibleItemIndex).toBe(2)
  })

  it('items arrive after it: nothing moves', () => {
    const state = new LazyListState()
    act(() => root.render(keyed(letters.slice(0, 10), state)))
    act(() => void state.scrollToItem(2))
    act(() => root.render(keyed(letters, state)))
    expect(at()).toBe(400)
  })
})

describe('a list without keys in Kotlin stays on its place', () => {
  const at = () => Math.abs(Number(/translate3d\([^,]*,\s*(-?[\d.]+)px/.exec((host.querySelector('[data-track]') as HTMLElement).style.transform)![1]))
  const rail = (names: string[], state: LazyListState, keyless: boolean) =>
    h(FocusRoot, null, h(LazyColumn, { state, keyless, count: names.length, itemKey: (i: number) => names[i], itemSize: 100, children: (i: number) => h('div', { 'data-row': names[i] }, names[i]) }))
  const names = 'abcdefghijklmnop'.split('')

  it('items come in before the first one in sight: the same place, another item', () => {
    const state = new LazyListState()
    act(() => root.render(rail(names, state, true)))
    act(() => void state.scrollToItem(5))
    expect(at()).toBe(1000)
    act(() => root.render(rail(['x', 'y'].concat(names), state, true)))
    expect(at()).toBe(1000)
    expect(state.firstVisibleItemIndex).toBe(5)
  })

  it('the same list with keys follows the item', () => {
    const state = new LazyListState()
    act(() => root.render(rail(names, state, false)))
    act(() => void state.scrollToItem(5))
    act(() => root.render(rail(['x', 'y'].concat(names), state, false)))
    expect(at()).toBe(1400)
    expect(state.firstVisibleItemIndex).toBe(7)
  })
})

// A grid is a list of lines; Compose follows the first ITEM in sight (LazyGridScrollPosition).
describe('a list of lines stays on the first item it shows', () => {
  const COLUMNS = 3
  /** Whole-line rows first, then posters three to a line. */
  const grid = (rows: string[], posters: string[], state: LazyListState) => {
    const lines: string[][] = rows.map((r) => [r])
    for (let i = 0; i < posters.length; i += COLUMNS) lines.push(posters.slice(i, i + COLUMNS))
    const before = rows.length
    const items = {
      count: before + posters.length,
      key: (item: number) => (item < before ? rows[item] : posters[item - before]),
      first: (line: number) => (line < before ? line : before + (line - before) * COLUMNS),
      line: (item: number) => (item < before ? item : before + Math.floor((item - before) / COLUMNS)),
    }
    return h(
      FocusRoot,
      null,
      h(LazyColumn, { state, count: lines.length, itemKey: (i: number) => 'line' + i, items, itemSize: 100, children: (i: number) => h('div', { 'data-row': lines[i].join('+') }, lines[i].join('+')) }),
    )
  }
  const at = () => Math.abs(Number(/translate3d\([^,]*,\s*(-?[\d.]+)px/.exec((host.querySelector('[data-track]') as HTMLElement).style.transform)![1]))
  const posters = 'abcdefghijklmnopqrstuvwxyz'.split('')

  it('rows arrive above the posters: the posters stay where they are, the rows lie above', () => {
    const state = new LazyListState()
    act(() => root.render(grid([], posters, state)))
    expect(state.firstVisibleItemIndex).toBe(0)
    act(() => root.render(grid(['live1', 'live2'], posters, state)))
    expect(at()).toBe(400)
    expect(state.firstVisibleItemIndex).toBe(2)
  })

  it('the first poster in sight moves to another line: that line comes first', () => {
    const state = new LazyListState()
    act(() => root.render(grid(['live1'], posters, state)))
    act(() => void state.scrollToItem(1))
    // 'a' was the first poster; four posters come in before it, so it is on the second line of posters now.
    act(() => root.render(grid(['live1'], ['w1', 'w2', 'w3', 'w4'].concat(posters), state)))
    expect(state.firstVisibleItemIndex).toBe(2)
    expect(at()).toBe(400)
  })

  it('that poster is gone: the same place among the items', () => {
    const state = new LazyListState()
    act(() => root.render(grid(['live1'], posters, state)))
    act(() => void state.scrollToItem(1))
    // Two more rows above and other posters: item 1 is a row now, and it comes first.
    act(() => root.render(grid(['live1', 'live2', 'live3'], posters.map((k) => k + k), state)))
    expect(state.firstVisibleItemIndex).toBe(1)
    expect(at()).toBe(200)
  })
})

// Items whose size is a guess until they are drawn (a list of rows of different heights).
describe('a place asked for is worked out again when the sizes are known', () => {
  let was: PropertyDescriptor | undefined
  beforeEach(() => {
    // jsdom measures nothing: an item is as high as the data-h of what it holds says.
    was = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const inner = this.querySelector('[data-h]')
      const height = inner ? Number(inner.getAttribute('data-h')) : 0
      return { x: 0, y: 0, top: 0, left: 0, right: 600, bottom: height, width: 600, height, toJSON: () => ({}) } as DOMRect
    }
  })
  afterEach(() => {
    if (was) Object.defineProperty(Element.prototype, 'getBoundingClientRect', was)
  })

  /** The rows that were drawn at some time, and so measured. */
  let drawn: Set<string>
  beforeEach(() => {
    drawn = new Set()
  })

  /** Rows guessed at 100 dp (200 px) that are 220 px when drawn, then one line of posters of 300 px (guessed right). */
  const page = (rows: string[], state: LazyListState) => {
    const lines = rows.concat(['posters'])
    return h(
      FocusRoot,
      null,
      h(LazyColumn, {
        state,
        count: lines.length,
        itemKey: (i: number) => lines[i],
        itemSize: (i: number) => (lines[i] === 'posters' ? 150 : 100),
        children: (i: number) => {
          drawn.add(lines[i])
          return h('div', { 'data-row': lines[i], 'data-h': lines[i] === 'posters' ? 300 : 220 }, lines[i])
        },
      }),
    )
  }
  const at = () => Math.abs(Number(/translate3d\([^,]*,\s*(-?[\d.]+)px/.exec((host.querySelector('[data-track]') as HTMLElement).style.transform)![1]))

  /**
   * Where the list stands when the posters end exactly at the end of its box of 600: a row that was drawn
   * counts with its real 220, a row that never was with its guess of 200.
   */
  const atTheEnd = (rows: string[]) => rows.reduce((sum, r) => sum + (drawn.has(r) ? 220 : 200), 0) + 300 - 600

  it('rows arrive above the only line: the list ends on that line, to the pixel', () => {
    const state = new LazyListState()
    act(() => root.render(page([], state)))
    act(() => root.render(page(['a', 'b', 'c'], state)))
    // The rows in sight were guessed 20 px too small each: placed by the guesses alone, the posters would
    // hang 40 px out of the box.
    expect(host.querySelector('[data-row="b"]')).not.toBeNull()
    expect(host.querySelector('[data-row="c"]')).not.toBeNull()
    expect(at()).toBe(atTheEnd(['a', 'b', 'c']))
    expect(state.firstVisibleItemIndex).toBe(1)
  })

  const many = 'abcdefghijkl'.split('')

  it('scrolling to an item near the end ends on the last item too', () => {
    const state = new LazyListState()
    act(() => root.render(page(many, state)))
    // The rows near the end have not been drawn yet: where the list ends is a guess until they are.
    expect(host.querySelector('[data-row="l"]')).toBeNull()
    act(() => void state.scrollToItem(many.length))
    expect(host.querySelector('[data-row="l"]')).not.toBeNull()
    expect(at()).toBe(atTheEnd(many))
  })

  it('a list that starts on an item near the end', () => {
    const state = new LazyListState(many.length)
    act(() => root.render(page(many, state)))
    expect(host.querySelector('[data-row="l"]')).not.toBeNull()
    expect(at()).toBe(atTheEnd(many))
  })

  it('once the sizes are known the list stays on what it shows', () => {
    const state = new LazyListState()
    act(() => root.render(page([], state)))
    act(() => root.render(page(['a', 'b', 'c'], state)))
    const before = at()
    // Two more rows above: the list stands on row 'b' (140 px into it), wherever that row is now.
    act(() => root.render(page(['y', 'z', 'a', 'b', 'c'], state)))
    expect(state.firstVisibleItemIndex).toBe(3)
    expect(at()).toBe(before + 2 * 200)
    expect(at()).toBe(atTheEnd(['y', 'z', 'a', 'b', 'c']))
  })
})

describe('the tile the remote goes to comes where the spec puts it, whatever was guessed', () => {
  let was: PropertyDescriptor | undefined
  beforeEach(() => {
    was = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const inner = this.querySelector('[data-h]')
      const height = inner ? Number(inner.getAttribute('data-h')) : 0
      return { x: 0, y: 0, top: 0, left: 0, right: 600, bottom: height, width: 600, height, toJSON: () => ({}) } as DOMRect
    }
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    if (was) Object.defineProperty(Element.prototype, 'getBoundingClientRect', was)
  })

  it('a row that slides into sight above it is 20 px bigger than guessed', () => {
    const state = new LazyListState()
    const rows = 'abcdefghijklmnopqrst'.split('')
    const drawn = new Set<string>()
    const tile: Record<string, FocusRequester> = {}
    for (const r of rows) tile[r] = new FocusRequester()
    act(() =>
      root.render(
        h(
          FocusRoot,
          null,
          h(LazyColumn, {
            state,
            pivot: TvBringIntoViewSpec,
            count: rows.length,
            itemKey: (i: number) => rows[i],
            itemSize: () => 100,
            children: (i: number) => {
              drawn.add(rows[i])
              return h(Focusable, { focus: { requester: tile[rows[i]] }, data: { 'data-row': rows[i], 'data-h': '220' } }, rows[i])
            },
          }),
        ),
      ),
    )
    const scroll = () => Math.abs(Number(/translate3d\([^,]*,\s*(-?[\d.]+)px/.exec((host.querySelector('[data-track]') as HTMLElement).style.transform)![1]))
    /** Where row [name] starts: the rows before it with their real 220 when they were ever drawn, else the guess of 200. */
    const startOf = (name: string) => rows.slice(0, rows.indexOf(name)).reduce((sum, r) => sum + (drawn.has(r) ? 220 : 200), 0)
    const rest = () =>
      act(() => {
        vi.advanceTimersByTime(1000)
      })
    // Far down by a jump, so that the rows above have never been drawn; then the remote goes to the row
    // at the top of the box, which slides down to the pivot.
    act(() => void state.scrollToItem(12))
    rest()
    expect(drawn.has('m')).toBe(true)
    expect(drawn.has('l')).toBe(false)
    let took = false
    act(() => {
      took = tile.m.requestFocus()
    })
    rest()
    expect(took).toBe(true)
    // Row l came into sight above it and was measured only then.
    expect(drawn.has('l')).toBe(true)
    // The pivot of a TV list is at 0.3 of its box of 600.
    expect(startOf('m') - scroll()).toBe(180)
  })
})

describe('findIndexByKey', () => {
  const keys = (n: number) => (i: number) => 'k' + (i < n ? i : -1)
  it('looks at the same place first, then near it, and gives the same place when the key is gone', () => {
    expect(findIndexByKey(10, keys(10), 'k3', 3)).toBe(3)
    expect(findIndexByKey(10, keys(10), 'k7', 3)).toBe(7)
    expect(findIndexByKey(10, keys(10), 'gone', 3)).toBe(3)
  })
  it('looks 100 before and 130 after the block of 30 the place is in, as Compose does', () => {
    const shifted = (by: number) => (i: number) => 'k' + (i - by)
    // 'k0' was at 0 and is at 229 now: the last place looked at (0 + 30 + 200 - 1).
    expect(findIndexByKey(1000, shifted(229), 'k0', 0)).toBe(229)
    expect(findIndexByKey(1000, shifted(230), 'k0', 0)).toBe(0)
    // From 400 the look starts at 390 - 100.
    expect(findIndexByKey(1000, shifted(-110), 'k400', 400)).toBe(290)
    expect(findIndexByKey(1000, shifted(-111), 'k400', 400)).toBe(400)
  })
})
