// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement as h, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { focusEngine } from './engine'
import { dispatchBack, resetBackHandlers, setBackFallback, useBackHandler } from './back'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

function mount(node: ReactNode) {
  act(() => root.render(node))
}

function Handler(props: { name: string; enabled?: boolean; log: string[]; children?: ReactNode }) {
  useBackHandler(props.enabled ?? true, () => props.log.push(props.name))
  return h('div', null, props.children)
}

beforeEach(() => {
  resetBackHandlers()
  setBackFallback(() => {})
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  resetBackHandlers()
})

describe('Back handlers', () => {
  it('with no handler dispatchBack says so', () => {
    expect(dispatchBack()).toBe(false)
  })

  it('the one that came on screen last wins: a child over its parent', () => {
    const log: string[] = []
    mount(h(Handler, { name: 'page', log }, h(Handler, { name: 'panel', log })))
    expect(dispatchBack()).toBe(true)
    expect(log).toEqual(['panel'])
  })

  it('a handler added later wins over an older sibling', () => {
    const log: string[] = []
    mount(h('div', null, h(Handler, { name: 'first', log })))
    mount(h('div', null, h(Handler, { name: 'first', log }), h(Handler, { name: 'second', log })))
    dispatchBack()
    expect(log).toEqual(['second'])
  })

  it('a disabled handler is skipped, and the next newest takes Back', () => {
    const log: string[] = []
    mount(h(Handler, { name: 'page', log }, h(Handler, { name: 'panel', enabled: false, log })))
    dispatchBack()
    expect(log).toEqual(['page'])
  })

  it('enabling and disabling follows the props on every drawing', () => {
    const log: string[] = []
    const tree = (open: boolean) => h(Handler, { name: 'page', log }, h(Handler, { name: 'panel', enabled: open, log }))
    mount(tree(false))
    dispatchBack()
    mount(tree(true))
    dispatchBack()
    mount(tree(false))
    dispatchBack()
    expect(log).toEqual(['page', 'panel', 'page'])
  })

  it('calls the newest function given, not the one of the first drawing', () => {
    const calls: number[] = []
    function Counter(props: { n: number }) {
      useBackHandler(true, () => calls.push(props.n))
      return null
    }
    mount(h(Counter, { n: 1 }))
    mount(h(Counter, { n: 2 }))
    dispatchBack()
    expect(calls).toEqual([2])
  })

  it('removes the handler when the component goes', () => {
    const log: string[] = []
    mount(h(Handler, { name: 'page', log }, h(Handler, { name: 'panel', log })))
    mount(h(Handler, { name: 'page', log }))
    dispatchBack()
    expect(log).toEqual(['page'])
    mount(h('div'))
    expect(dispatchBack()).toBe(false)
  })

  it('the engine sends Back to the newest handler, and to the fallback when there is none', () => {
    const log: string[] = []
    const fallback = vi.fn()
    setBackFallback(fallback)
    mount(h(Handler, { name: 'page', log }))
    expect(focusEngine.onBack()).toBe(true)
    expect(log).toEqual(['page'])
    expect(fallback).not.toHaveBeenCalled()
    mount(h('div'))
    expect(focusEngine.onBack()).toBe(true)
    expect(fallback).toHaveBeenCalledTimes(1)
  })
})
