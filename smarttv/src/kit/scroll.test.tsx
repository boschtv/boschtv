// @vitest-environment jsdom
import { act, createElement as h, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { focusEngine, FocusRequester } from './focus/engine'
import { FocusGroup, FocusRoot, Focusable } from './focus/react'
import { VerticalScroll } from './scroll'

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
  focusEngine.resetKeys()
  focusEngine.resetPointer()
})

/** jsdom has no layout: this gives an element a rectangle. */
function place(el: Element | null, left: number, top: number, w: number, h2: number): void {
  if (el) (el as HTMLElement).getBoundingClientRect = () => ({ left, top, right: left + w, bottom: top + h2, width: w, height: h2, x: left, y: top, toJSON() {} }) as DOMRect
}
const at = (left: number, top: number, w: number, h2: number) => (el: HTMLElement | null) => place(el, left, top, w, h2)
const focused = () => host.querySelector('[data-focused]')?.getAttribute('data-testid') ?? null

/**
 * Settings on Android 2.32.3, as measured on the reference emulator: the Settings tab in the bar, the
 * list of subjects at the left (a focus group that sends the remote to the open subject), and at the
 * right the column with "Add a subscription", drawn by [pane].
 */
function settings(tab: FocusRequester, pane: (button: ReactNode) => ReactNode): void {
  const open = new FocusRequester()
  act(() =>
    root.render(
      h(
        FocusRoot,
        null,
        h(FocusGroup, { elementRef: at(96, 40, 1728, 96) }, h(Focusable, { 'data-testid': 'tab', focus: { requester: tab }, elementRef: at(1646, 52, 81, 72) })),
        h(
          FocusGroup,
          { focus: { enter: () => open }, elementRef: at(96, 168, 460, 685) },
          h(Focusable, { 'data-testid': 'subscription', focus: { requester: open }, elementRef: at(96, 273, 460, 76) }),
          h(Focusable, { 'data-testid': 'catalog', elementRef: at(96, 357, 460, 76) }),
        ),
        pane(h(Focusable, { 'data-testid': 'add', elementRef: at(631, 499, 368, 66) })),
      ),
    ),
  )
  place(host.querySelector('.pane'), 636, 168, 1188, 912)
}

describe('VerticalScroll', () => {
  it('is a focus group: Down from the tab above it lands inside it, not on the subjects at the far left', () => {
    const tab = new FocusRequester()
    settings(tab, (button) => h(VerticalScroll, { className: 'pane' }, button))
    act(() => void tab.requestFocus())
    expect(focused()).toBe('tab')
    act(() => void focusEngine.moveFocus('down'))
    expect(focused()).toBe('add')
    // Left from there goes to the subjects, whose group sends the remote to the open one.
    act(() => void focusEngine.moveFocus('left'))
    expect(focused()).toBe('subscription')
    // Right comes back into the column, and Up from there goes back to the bar.
    act(() => void focusEngine.moveFocus('right'))
    expect(focused()).toBe('add')
    act(() => void focusEngine.moveFocus('up'))
    expect(focused()).toBe('tab')
  })

  it('a plain box in its place would let the subjects win: they are nearer to the top', () => {
    const tab = new FocusRequester()
    settings(tab, (button) => h('div', { className: 'pane' }, button))
    act(() => void tab.requestFocus())
    act(() => void focusEngine.moveFocus('down'))
    expect(focused()).toBe('subscription')
  })
})
