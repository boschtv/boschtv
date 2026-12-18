// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FocusRoot } from '../focus/react'
import { LazyColumn, LazyRow } from './LazyList'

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
