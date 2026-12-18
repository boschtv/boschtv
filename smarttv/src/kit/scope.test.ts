import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Cancelled, Mutex, Scope, TimeSlicer, delay, orDefault, orNull, setErrorReporter } from './scope'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('Scope', () => {
  it('starts active and is not active after cancel', () => {
    const s = new Scope()
    expect(s.active).toBe(true)
    s.cancel()
    expect(s.active).toBe(false)
    expect(() => s.ensureActive()).toThrow(Cancelled)
  })

  it('delay waits the time', async () => {
    const s = new Scope()
    let done = false
    const p = s.delay(300).then(() => (done = true))
    await vi.advanceTimersByTimeAsync(299)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await p
    expect(done).toBe(true)
  })

  it('a cancelled scope stops at the next delay', async () => {
    const s = new Scope()
    s.cancel()
    await expect(s.delay(10)).rejects.toBeInstanceOf(Cancelled)
  })

  it('cancel during a delay rejects it at once and clears the timer', async () => {
    const s = new Scope()
    const p = s.delay(1000)
    const caught = p.catch((e) => e)
    s.cancel()
    expect(await caught).toBeInstanceOf(Cancelled)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a finished delay withdraws its cancel hook', async () => {
    const s = new Scope()
    const p = s.delay(10)
    await vi.advanceTimersByTimeAsync(10)
    await p
    s.cancel() // must not reject an already resolved promise or throw
  })

  it('guard returns the value while active', async () => {
    const s = new Scope()
    expect(await s.guard(Promise.resolve(7))).toBe(7)
    expect(await s.guard(8)).toBe(8)
  })

  it('guard throws when the scope was cancelled meanwhile, and before', async () => {
    const s = new Scope()
    let resolve!: (n: number) => void
    const p = s.guard(new Promise<number>((r) => (resolve = r)))
    s.cancel()
    resolve(1)
    await expect(p).rejects.toBeInstanceOf(Cancelled)
    await expect(s.guard(1)).rejects.toBeInstanceOf(Cancelled)
  })

  it('invokeOnCancel runs at cancel, at once when already cancelled, and can be withdrawn', () => {
    const s = new Scope()
    const a = vi.fn()
    const b = vi.fn()
    s.invokeOnCancel(a)
    s.invokeOnCancel(b)()
    s.cancel()
    s.cancel()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).not.toHaveBeenCalled()
    const c = vi.fn()
    s.invokeOnCancel(c)
    expect(c).toHaveBeenCalledTimes(1)
  })

  it('signal is aborted by cancel, also when asked for after', () => {
    const s = new Scope()
    const sig = s.signal!
    expect(sig.aborted).toBe(false)
    s.cancel()
    expect(sig.aborted).toBe(true)
    const late = new Scope()
    late.cancel()
    expect(late.signal!.aborted).toBe(true)
  })

  describe('children and launch', () => {
    it('cancelling the parent cancels the children', () => {
      const p = new Scope()
      const c = p.child()
      const g = c.child()
      p.cancel()
      expect(c.active).toBe(false)
      expect(g.active).toBe(false)
    })

    it('cancelling a child leaves the parent and siblings alone', () => {
      const p = new Scope()
      const a = p.child()
      const b = p.child()
      a.cancel()
      expect(p.active).toBe(true)
      expect(b.active).toBe(true)
    })

    it('a child of a cancelled scope starts cancelled', () => {
      const p = new Scope()
      p.cancel()
      expect(p.child().active).toBe(false)
    })

    it('a cancelled child does not leave a hook on the parent', () => {
      const p = new Scope()
      const c = p.child()
      c.cancel()
      // Cancelling the parent must not touch the child again (no double cancel callbacks).
      const fn = vi.fn()
      c.invokeOnCancel(fn)
      p.cancel()
      expect(fn).toHaveBeenCalledTimes(1) // only from the immediate run
    })

    it('launch runs the block later, in a child scope', async () => {
      const p = new Scope()
      const order: string[] = []
      const c = p.launch(async (s) => {
        order.push('block')
        expect(s).toBe(c)
      })
      order.push('after launch')
      await vi.advanceTimersByTimeAsync(0)
      expect(order).toEqual(['after launch', 'block'])
    })

    it('cancelling the launched scope stops it at the next delay, quietly', async () => {
      const reporter = vi.fn()
      setErrorReporter(reporter)
      const p = new Scope()
      const steps: number[] = []
      const job = p.launch(async (s) => {
        steps.push(1)
        await s.delay(100)
        steps.push(2)
      })
      await vi.advanceTimersByTimeAsync(50)
      job.cancel()
      await vi.advanceTimersByTimeAsync(200)
      expect(steps).toEqual([1])
      expect(reporter).not.toHaveBeenCalled()
    })

    it('a block cancelled before it starts never runs', async () => {
      const fn = vi.fn()
      const p = new Scope()
      p.launch(fn).cancel()
      await vi.advanceTimersByTimeAsync(0)
      expect(fn).not.toHaveBeenCalled()
    })

    it('errors from launch reach the reporter and do not stop siblings', async () => {
      const reporter = vi.fn()
      setErrorReporter(reporter)
      const p = new Scope()
      const boom = new Error('boom')
      const sibling = vi.fn()
      p.launch(async () => {
        throw boom
      })
      p.launch(sibling)
      await vi.advanceTimersByTimeAsync(0)
      expect(reporter).toHaveBeenCalledWith(boom)
      expect(sibling).toHaveBeenCalled()
      expect(p.active).toBe(true)
    })

    it('a synchronous throw in the block is reported too', async () => {
      const reporter = vi.fn()
      setErrorReporter(reporter)
      new Scope().launch(() => {
        throw new Error('sync')
      })
      await vi.advanceTimersByTimeAsync(0)
      expect(reporter).toHaveBeenCalledTimes(1)
    })
  })
})

describe('orNull / orDefault', () => {
  it('give the value, null or the default on a failure', async () => {
    expect(await orNull(() => 1)).toBe(1)
    expect(await orNull(async () => 2)).toBe(2)
    expect(
      await orNull(() => {
        throw new Error('x')
      }),
    ).toBeNull()
    expect(await orDefault(5, async () => Promise.reject(new Error('x')))).toBe(5)
    expect(await orDefault(5, () => 6)).toBe(6)
  })

  it('never swallow a cancellation, like runCatching in a coroutine should not', async () => {
    const s = new Scope()
    s.cancel()
    await expect(orNull(() => s.delay(1))).rejects.toBeInstanceOf(Cancelled)
    await expect(orDefault(1, () => s.delay(1) as Promise<never>)).rejects.toBeInstanceOf(Cancelled)
  })
})

describe('delay', () => {
  it('waits without a scope', async () => {
    let done = false
    const p = delay(50).then(() => (done = true))
    await vi.advanceTimersByTimeAsync(49)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await p
    expect(done).toBe(true)
  })
})

describe('Mutex', () => {
  it('runs one at a time, in the order asked', async () => {
    const m = new Mutex()
    const log: string[] = []
    const job = (name: string, ms: number) =>
      m.withLock(async () => {
        log.push('start ' + name)
        await delay(ms)
        log.push('end ' + name)
        return name
      })
    const all = Promise.all([job('a', 30), job('b', 10), job('c', 20)])
    await vi.advanceTimersByTimeAsync(100)
    expect(await all).toEqual(['a', 'b', 'c'])
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c'])
  })

  it('a failing job rejects its own promise and lets the next run', async () => {
    const m = new Mutex()
    const a = m.withLock(async () => {
      throw new Error('no')
    })
    const b = m.withLock(() => 'ok')
    await expect(a).rejects.toThrow('no')
    await expect(b).resolves.toBe('ok')
  })

  it('takes plain functions too', async () => {
    expect(await new Mutex().withLock(() => 3)).toBe(3)
  })
})

describe('TimeSlicer', () => {
  it('is not due at the start, due after the budget, and rest starts a new slice', async () => {
    const slice = new TimeSlicer(12)
    expect(slice.due()).toBe(false)
    vi.advanceTimersByTime(11)
    expect(slice.due()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(slice.due()).toBe(true)
    const rested = slice.rest()
    await vi.advanceTimersByTimeAsync(0)
    await rested
    expect(slice.due()).toBe(false)
  })

  it('rest gives other timers a turn first', async () => {
    const slice = new TimeSlicer(0)
    const order: string[] = []
    setTimeout(() => order.push('other'), 0)
    const r = slice.rest().then(() => order.push('rested'))
    await vi.advanceTimersByTimeAsync(0)
    await r
    expect(order).toEqual(['other', 'rested'])
  })

  it('a long loop is cut into slices', async () => {
    const slice = new TimeSlicer(10)
    let rests = 0
    const run = (async () => {
      for (let i = 0; i < 5; i++) {
        vi.advanceTimersByTime(6) // work
        if (slice.due()) {
          rests++
          await slice.rest()
        }
      }
    })()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
    await run
    expect(rests).toBeGreaterThan(0)
  })
})
