import { describe, it, expect, vi } from 'vitest'
import { MutableStateFlow, SharedFlow, combineFlows, mapFlow } from './flow'

describe('MutableStateFlow', () => {
  it('holds the initial value and tells listeners about changes only', () => {
    const f = new MutableStateFlow(1)
    const seen: number[] = []
    f.subscribe((v) => seen.push(v))
    expect(f.value).toBe(1)
    f.value = 2
    f.value = 3
    expect(seen).toEqual([2, 3])
  })

  it('does not tell anybody when the same value is set again', () => {
    const f = new MutableStateFlow('a')
    const fn = vi.fn()
    f.subscribe(fn)
    f.value = 'a'
    expect(fn).not.toHaveBeenCalled()
  })

  it('compares objects by identity, like Kotlin without a data class equals', () => {
    const f = new MutableStateFlow({ n: 1 })
    const fn = vi.fn()
    f.subscribe(fn)
    f.value = { n: 1 }
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('update() reads the current value', () => {
    const f = new MutableStateFlow(5)
    f.update((n) => n + 1)
    expect(f.value).toBe(6)
  })

  it('unsubscribe stops the listener', () => {
    const f = new MutableStateFlow(0)
    const fn = vi.fn()
    const stop = f.subscribe(fn)
    stop()
    f.value = 1
    expect(fn).not.toHaveBeenCalled()
  })

  it('collect gives the current value first, then changes', () => {
    const f = new MutableStateFlow(1)
    const seen: number[] = []
    const stop = f.collect((v) => seen.push(v))
    f.value = 2
    stop()
    f.value = 3
    expect(seen).toEqual([1, 2])
  })

  it('a listener may unsubscribe itself or add another while being told', () => {
    const f = new MutableStateFlow(0)
    const late = vi.fn()
    const stop = f.subscribe(() => {
      stop()
      f.subscribe(late)
    })
    f.value = 1
    expect(late).not.toHaveBeenCalled()
    f.value = 2
    expect(late).toHaveBeenCalledWith(2)
  })
})

describe('mapFlow', () => {
  it('maps the value and follows the source', () => {
    const src = new MutableStateFlow(2)
    const m = mapFlow(src, (n) => n * 10)
    expect(m.value).toBe(20)
    src.value = 3
    expect(m.value).toBe(30)
  })

  it('computes once per source value', () => {
    const src = new MutableStateFlow(1)
    const fn = vi.fn((n: number) => n + 1)
    const m = mapFlow(src, fn)
    m.value
    m.value
    expect(fn).toHaveBeenCalledTimes(1)
    src.value = 2
    m.value
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('tells listeners only when the mapped value changes', () => {
    const src = new MutableStateFlow(1)
    const m = mapFlow(src, (n) => n % 2)
    const seen: number[] = []
    m.subscribe((v) => seen.push(v))
    src.value = 3 // still odd
    src.value = 4
    expect(seen).toEqual([0])
  })
})

describe('combineFlows', () => {
  it('combines two flows and follows both', () => {
    const a = new MutableStateFlow(1)
    const b = new MutableStateFlow(10)
    const c = combineFlows(a, b, (x, y) => x + y)
    const seen: number[] = []
    const stop = c.subscribe((v) => seen.push(v))
    expect(c.value).toBe(11)
    a.value = 2
    b.value = 20
    expect(seen).toEqual([12, 22])
    stop()
    a.value = 5
    expect(seen).toEqual([12, 22])
  })

  it('stays quiet when the combined value is unchanged', () => {
    const a = new MutableStateFlow(1)
    const b = new MutableStateFlow(1)
    const c = combineFlows(a, b, (x, y) => x > 0 && y > 0)
    const fn = vi.fn()
    c.subscribe(fn)
    a.value = 2
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('SharedFlow', () => {
  it('has no replay: a late listener misses earlier events', () => {
    const f = new SharedFlow<number>()
    f.emit(1)
    const seen: number[] = []
    const stop = f.collect((v) => seen.push(v))
    f.emit(2)
    stop()
    f.emit(3)
    expect(seen).toEqual([2])
  })

  it('tells every listener, also with equal values in a row', () => {
    const f = new SharedFlow<string>()
    const a = vi.fn()
    const b = vi.fn()
    f.collect(a)
    f.collect(b)
    f.emit('x')
    f.emit('x')
    expect(a).toHaveBeenCalledTimes(2)
    expect(b).toHaveBeenCalledTimes(2)
  })
})
