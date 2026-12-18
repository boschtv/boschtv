// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Lines } from './Lines'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// jsdom lays nothing out. Here every line holds ten characters and lines are 44 px apart; an element is
// [whole] px wide while it shows its whole text and [cut] px once its last line is cut (a box that takes
// its width from its text), or what `data-width` says.
let whole = 300
let cut = 300
const proto = HTMLElement.prototype as unknown as Record<string, unknown>
const rangeProto = Range.prototype as unknown as Record<string, unknown>
let oldWidth: PropertyDescriptor | undefined

let root: Root
let host: HTMLElement

beforeEach(() => {
  whole = 300
  cut = 300
  oldWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')
  Object.defineProperty(proto, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      const own = this.getAttribute('data-width')
      if (own !== null) return Number(own)
      return this.querySelector('span') ? cut : whole
    },
  })
  rangeProto.getClientRects = function (this: Range) {
    const rects: Array<{ top: number; width: number }> = []
    for (let line = Math.floor(this.startOffset / 10); line * 10 < this.endOffset; line++) rects.push({ top: line * 44, width: 100 })
    return rects
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete proto.clientWidth
  if (oldWidth) Object.defineProperty(Element.prototype, 'clientWidth', oldWidth)
  delete rangeProto.getClientRects
})

const TEXT = 'aaaaaaaaa bbbbbbbbb ccccccccc ddddddddd eeeee' // five lines of ten
const shownText = (): string => host.firstElementChild?.textContent ?? ''
const lastLine = (): string | null => host.querySelector('span')?.textContent ?? null

describe('Lines', () => {
  it('draws the last line that fits as one line holding all that is left', () => {
    act(() => root.render(h(Lines, { max: 2, className: 'text-bodyLarge' }, TEXT)))
    expect(lastLine()).toBe('bbbbbbbbb ccccccccc ddddddddd eeeee')
    expect(shownText()).toBe(TEXT)
    expect(host.firstElementChild?.className).toBe('text-bodyLarge lines')
  })

  it('leaves a text that fits alone', () => {
    act(() => root.render(h(Lines, { max: 5 }, TEXT)))
    expect(lastLine()).toBeNull()
    expect(shownText()).toBe(TEXT)
  })

  it('does not measure for ever in a box that takes its width from its text', () => {
    // Cut, the box is another width than with the whole text in it: that must not start the measuring again.
    cut = 400
    act(() => root.render(h(Lines, { max: 2 }, TEXT + ' in a box that shrinks')))
    expect(lastLine()).toBe('bbbbbbbbb ccccccccc ddddddddd eeeee in a box that shrinks')
  })

  it('measures again when the width changes later', () => {
    act(() => root.render(h(Lines, { max: 2 }, TEXT + ' wider')))
    expect(lastLine()).not.toBeNull()
    // The box becomes too narrow to be laid out as before: with no width nothing is measured, the whole text shows.
    whole = 0
    cut = 0
    act(() => root.render(h(Lines, { max: 2, title: 'again' }, TEXT + ' wider')))
    expect(lastLine()).toBeNull()
    whole = 300
    cut = 300
    act(() => root.render(h(Lines, { max: 2, title: 'once more' }, TEXT + ' wider')))
    expect(lastLine()).toBe('bbbbbbbbb ccccccccc ddddddddd eeeee wider')
  })

  it('one line is the browser\'s own cut', () => {
    act(() => root.render(h(Lines, { max: 1 }, TEXT)))
    expect(lastLine()).toBeNull()
    expect(host.firstElementChild?.className).not.toContain('lines')
  })
})
