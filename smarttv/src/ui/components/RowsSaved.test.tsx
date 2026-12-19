// @vitest-environment jsdom
// A row that goes round keeps the tile the remote was on while it is out of the list (Compose: RingRowState.Saver).
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Card } from '../../data/Catalog'
import { HomeRow, RowStyle } from '../../data/Recommender'
import { focusEngine, FocusRequester } from '../../kit/focus/engine'
import { FocusRoot } from '../../kit/focus/react'
import { LazyListState } from '../../kit/lazy/LazyListState'
import { CardRow, SavedRowLists, savedRingPos } from './Rows'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  focusEngine.clearFocus()
})

const card = (i: number) => new Card(`m:t${i}`, 0, `T${i}`, 2020, null, null, 7, 0, 0, 0, 0, 0, null, null, null, null, null, null, null)
const row = new HomeRow('r', 'R', Array.from({ length: 12 }, (_, i) => card(i)), RowStyle.POSTER)

/** jsdom has no layout: every tile gets a place in one line, by its index. */
const realRect = HTMLElement.prototype.getBoundingClientRect
beforeEach(() => {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const i = this.closest('[data-index]')?.getAttribute('data-index') ?? null
    const left = i === null ? 0 : Number(i) * 130
    return { left, top: 0, right: left + 118, bottom: 177, width: i === null ? 1920 : 118, height: 177, x: left, y: 0, toJSON() {} } as DOMRect
  }
})
afterEach(() => {
  HTMLElement.prototype.getBoundingClientRect = realRect
})

describe('CardRow keeps its position with its scroll', () => {
  it('saves the tile the remote moved to under the list the row keeps, and a row that comes back starts there', () => {
    const lists = new Map<string, LazyListState>()
    const first = new FocusRequester()
    const draw = (shown: boolean) =>
      h(FocusRoot, null, shown ? h(SavedRowLists.Provider, { value: lists }, h(CardRow, { row, onFocus: () => {}, onClick: () => {}, firstFocus: first })) : null)
    act(() => root.render(draw(true)))
    const list = Array.from(lists.values())[0]
    expect(savedRingPos(list)).toBe(0)
    act(() => void first.requestFocus())
    act(() => void focusEngine.moveFocus('right'))
    act(() => void focusEngine.moveFocus('right'))
    expect(savedRingPos(list)).toBe(2)
    // The list lets go of the row (it is far off screen) and takes it up again: the position is where it was.
    act(() => root.render(draw(false)))
    act(() => root.render(draw(true)))
    expect(Array.from(lists.values())[0]).toBe(list)
    expect(savedRingPos(list)).toBe(2)
  })
})
