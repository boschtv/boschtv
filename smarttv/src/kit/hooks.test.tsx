// @vitest-environment jsdom
import { act, createElement as h, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MutableStateFlow, mapFlow } from './flow'
import { useConst, useEvent, useFlow, useLatest, useLaunched, useProduce, useRerender, useScope } from './hooks'
import { Scope, setErrorReporter } from './scope'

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
})

const mount = (node: ReactNode) => act(() => root.render(node))
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

describe('useFlow', () => {
  it('shows the value and draws again on each change', () => {
    const flow = new MutableStateFlow(1)
    let renders = 0
    function C() {
      renders++
      return h('span', null, String(useFlow(flow)))
    }
    mount(h(C))
    expect(host.textContent).toBe('1')
    act(() => void (flow.value = 2))
    expect(host.textContent).toBe('2')
    const before = renders
    act(() => void (flow.value = 2))
    expect(renders).toBe(before)
  })

  it('works with a mapped flow and stops listening when removed', () => {
    const src = new MutableStateFlow(2)
    const doubled = mapFlow(src, (n) => n * 2)
    const subscribe = vi.spyOn(doubled, 'subscribe')
    function C() {
      return h('span', null, String(useFlow(doubled)))
    }
    mount(h(C))
    expect(host.textContent).toBe('4')
    act(() => void (src.value = 5))
    expect(host.textContent).toBe('10')
    expect(subscribe).toHaveBeenCalled()
    mount(h('div'))
    act(() => void (src.value = 6)) // must not throw or draw
  })
})

describe('useLaunched', () => {
  it('runs once when it appears', async () => {
    const block = vi.fn()
    function C() {
      useLaunched(block, [])
      return null
    }
    mount(h(C))
    await flush()
    expect(block).toHaveBeenCalledTimes(1)
  })

  it('cancels its scope when the component goes', async () => {
    let scope: Scope | undefined
    function C() {
      useLaunched((s) => void (scope = s), [])
      return null
    }
    mount(h(C))
    await flush()
    expect(scope!.active).toBe(true)
    mount(h('div'))
    expect(scope!.active).toBe(false)
  })

  it('cancels the old run and starts a new one when the deps change, but not when they do not', async () => {
    const scopes: Scope[] = []
    function C(props: { key2: number; other: number }) {
      useLaunched((s) => void scopes.push(s), [props.key2])
      return h('i', null, props.other)
    }
    mount(h(C, { key2: 1, other: 1 }))
    await flush()
    mount(h(C, { key2: 1, other: 2 }))
    await flush()
    expect(scopes.length).toBe(1)
    mount(h(C, { key2: 2, other: 2 }))
    await flush()
    expect(scopes.length).toBe(2)
    expect(scopes[0]!.active).toBe(false)
    expect(scopes[1]!.active).toBe(true)
  })

  it('a delay of the old run is cut short by the change', async () => {
    vi.useFakeTimers()
    const done: number[] = []
    function C(props: { k: number }) {
      useLaunched(async (s) => {
        await s.delay(100)
        done.push(props.k)
      }, [props.k])
      return null
    }
    mount(h(C, { k: 1 }))
    await act(async () => void (await vi.advanceTimersByTimeAsync(50)))
    mount(h(C, { k: 2 }))
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)))
    expect(done).toEqual([2])
    vi.useRealTimers()
  })

  it('uses the newest closure of the block', async () => {
    const seen: number[] = []
    function C(props: { n: number }) {
      useLaunched(async () => void seen.push(props.n), [])
      return null
    }
    mount(h(C, { n: 1 }))
    await flush()
    expect(seen).toEqual([1])
  })

  it('errors reach the reporter, a cancellation does not', async () => {
    const reporter = vi.fn()
    setErrorReporter(reporter)
    function Bad() {
      useLaunched(async () => {
        throw new Error('bad')
      }, [])
      return null
    }
    mount(h(Bad))
    await flush()
    expect(reporter).toHaveBeenCalledTimes(1)
    reporter.mockClear()
    function Waits() {
      useLaunched(async (s) => {
        await s.delay(1000)
      }, [])
      return null
    }
    mount(h(Waits))
    await flush()
    mount(h('div'))
    await flush()
    expect(reporter).not.toHaveBeenCalled()
  })
})

describe('useProduce', () => {
  it('starts at the initial value, then takes what the producer returns', async () => {
    function C() {
      return h('span', null, useProduce('...', async () => 'done', []))
    }
    mount(h(C))
    expect(host.textContent).toBe('...')
    await flush()
    expect(host.textContent).toBe('done')
  })

  it('can set along the way, and keeps the old value while the new run is busy', async () => {
    vi.useFakeTimers()
    function C(props: { k: number }) {
      const v = useProduce('init', async (s, set) => {
        set('step' + props.k)
        await s.delay(100)
        return 'final' + props.k
      }, [props.k])
      return h('span', null, v)
    }
    mount(h(C, { k: 1 }))
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)))
    expect(host.textContent).toBe('step1')
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)))
    expect(host.textContent).toBe('final1')
    mount(h(C, { k: 2 }))
    expect(host.textContent).toBe('final1')
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)))
    expect(host.textContent).toBe('final2')
    vi.useRealTimers()
  })

  it('a slow older run cannot overwrite a newer value', async () => {
    vi.useFakeTimers()
    function C(props: { k: number }) {
      return h('span', null, useProduce('x', async (s) => {
        await s.delay(props.k === 1 ? 500 : 10)
        return 'run' + props.k
      }, [props.k]))
    }
    mount(h(C, { k: 1 }))
    mount(h(C, { k: 2 }))
    await act(async () => void (await vi.advanceTimersByTimeAsync(1000)))
    expect(host.textContent).toBe('run2')
    vi.useRealTimers()
  })

  it('a producer without a value leaves the initial value', async () => {
    function C() {
      return h('span', null, useProduce('keep', () => undefined, []))
    }
    mount(h(C))
    await flush()
    expect(host.textContent).toBe('keep')
  })
})

describe('useScope', () => {
  it('stays the same scope across drawings and is cancelled on unmount', () => {
    const seen: Scope[] = []
    function C() {
      seen.push(useScope())
      const rerender = useRerender()
      return h('button', { onClick: rerender })
    }
    mount(h(C))
    act(() => host.querySelector('button')!.click())
    expect(new Set(seen).size).toBe(1)
    expect(seen[0]!.active).toBe(true)
    mount(h('div'))
    expect(seen[0]!.active).toBe(false)
  })

  it('launches work that stops when the component goes', async () => {
    vi.useFakeTimers()
    const done = vi.fn()
    function C() {
      const scope = useScope()
      return h('button', { onClick: () => void scope.launch(async (s) => { await s.delay(100); done() }) })
    }
    mount(h(C))
    act(() => host.querySelector('button')!.click())
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)))
    mount(h('div'))
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)))
    expect(done).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})

describe('small helpers', () => {
  it('useConst makes the value once', () => {
    const make = vi.fn(() => ({}))
    const seen: object[] = []
    function C() {
      seen.push(useConst(make))
      const rerender = useRerender()
      return h('button', { onClick: rerender })
    }
    mount(h(C))
    act(() => host.querySelector('button')!.click())
    expect(make).toHaveBeenCalledTimes(1)
    expect(seen[0]).toBe(seen[1])
  })

  it('useEvent keeps its identity and calls the newest function', () => {
    const fns: Array<() => number> = []
    function C(props: { n: number }) {
      fns.push(useEvent(() => props.n))
      return null
    }
    mount(h(C, { n: 1 }))
    mount(h(C, { n: 2 }))
    expect(fns[0]).toBe(fns[fns.length - 1])
    expect(fns[0]!()).toBe(2)
  })

  it('useLatest holds the newest value', () => {
    let latest: { readonly current: number } | undefined
    function C(props: { n: number }) {
      latest = useLatest(props.n)
      return null
    }
    mount(h(C, { n: 1 }))
    const first = latest
    mount(h(C, { n: 7 }))
    expect(latest).toBe(first)
    expect(latest!.current).toBe(7)
  })

  it('useRerender draws again', () => {
    let renders = 0
    function C() {
      renders++
      const [n, set] = useState(0)
      void n
      void set
      const again = useRerender()
      return h('button', { onClick: again })
    }
    mount(h(C))
    act(() => host.querySelector('button')!.click())
    expect(renders).toBe(2)
  })
})
