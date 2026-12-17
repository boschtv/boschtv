// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FocusRoot } from '../focus/react'
import { LazyColumn } from './LazyList'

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
})
