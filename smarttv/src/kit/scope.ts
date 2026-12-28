/**
 * The web counterpart of a Kotlin CoroutineScope. A `suspend fun` becomes an `async` function; work that
 * must stop when its screen goes away runs in a [Scope] and checks it at every wait, the way a coroutine
 * is cancelled at its suspension points:
 *
 *     scope.launch(async (s) => {
 *       await s.delay(300)                         // delay(300)
 *       const cards = await s.guard(load())        // a suspend call: stops here when cancelled meanwhile
 *       if (!s.active) return                      // isActive
 *     })
 */
import { remoteBusy } from './keys'

/** Thrown inside cancelled work (Kotlin's CancellationException). [Scope.launch] swallows it. */
export class Cancelled extends Error {
  constructor() {
    super('cancelled')
    this.name = 'Cancelled'
  }
}

export class Scope {
  private cancelled = false
  private readonly onCancel = new Set<() => void>()
  private controller: AbortController | null = null

  get active(): boolean {
    return !this.cancelled
  }

  /** For `fetch(url, { signal })`: the request is dropped when the scope is cancelled. */
  get signal(): AbortSignal | undefined {
    if (typeof AbortController === 'undefined') return undefined
    if (!this.controller) {
      this.controller = new AbortController()
      if (this.cancelled) this.controller.abort()
    }
    return this.controller.signal
  }

  cancel(): void {
    if (this.cancelled) return
    this.cancelled = true
    this.controller?.abort()
    const fns = Array.from(this.onCancel)
    this.onCancel.clear()
    fns.forEach((fn) => fn())
  }

  /** Runs [fn] when the scope is cancelled (at once when it already is). Returns the function that withdraws it. */
  invokeOnCancel(fn: () => void): () => void {
    if (this.cancelled) {
      fn()
      return () => {}
    }
    this.onCancel.add(fn)
    return () => {
      this.onCancel.delete(fn)
    }
  }

  ensureActive(): void {
    if (this.cancelled) throw new Cancelled()
  }

  /** Kotlin's `delay`: waits, and throws [Cancelled] when the scope is cancelled meanwhile. */
  delay(ms: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.cancelled) return reject(new Cancelled())
      let withdraw = () => {}
      const timer = setTimeout(() => {
        withdraw()
        resolve()
      }, ms)
      withdraw = this.invokeOnCancel(() => {
        clearTimeout(timer)
        reject(new Cancelled())
      })
    })
  }

  /** Awaits [promise] like a suspend call: when the scope was cancelled meanwhile, throws instead of going on. */
  async guard<T>(promise: Promise<T> | T): Promise<T> {
    this.ensureActive()
    const value = await promise
    this.ensureActive()
    return value
  }

  /** A child scope: cancelled with this one, or on its own. */
  child(): Scope {
    const c = new Scope()
    if (this.cancelled) c.cancel()
    else {
      const withdraw = this.invokeOnCancel(() => c.cancel())
      c.invokeOnCancel(withdraw)
    }
    return c
  }

  /**
   * Kotlin's `launch { }`: starts [block] in a child scope and returns that scope (its `cancel()` is
   * `job.cancel()`). A [Cancelled] ends it quietly; any other error is reported and does not stop siblings
   * (a SupervisorJob).
   */
  launch(block: (scope: Scope) => Promise<void> | void): Scope {
    const c = this.child()
    Promise.resolve()
      .then(() => (c.active ? block(c) : undefined))
      .catch((e) => {
        if (!(e instanceof Cancelled)) reportError(e)
      })
    return c
  }
}

/** Where errors of launched work go: the console by default; the app replaces it with its error log. */
let reporter: (e: unknown) => void = (e) => {
  // eslint-disable-next-line no-console
  console.error(e)
}
export function setErrorReporter(fn: (e: unknown) => void): void {
  reporter = fn
}
export function reportError(e: unknown): void {
  reporter(e)
}

/** A plain wait, outside any scope. */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Kotlin's `runCatching { }.getOrNull()` for async work. */
export async function orNull<T>(fn: () => Promise<T> | T): Promise<T | null> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof Cancelled) throw e
    return null
  }
}

/** Kotlin's `runCatching { }.getOrDefault(x)` for async work. */
export async function orDefault<T>(fallback: T, fn: () => Promise<T> | T): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof Cancelled) throw e
    return fallback
  }
}

/**
 * One at a time: Kotlin's `Mutex.withLock { }`. Later callers wait for earlier ones.
 */
export class Mutex {
  private tail: Promise<unknown> = Promise.resolve()

  withLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const run = this.tail.then(fn, fn)
    this.tail = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }
}

/** The longest turn of such work while someone presses buttons, milliseconds. */
const REMOTE_BUDGET_MS = 8

/**
 * For long work on the one thread a web app has (reading a provider's list of a hundred thousand
 * titles): lets the screen draw and the remote answer in between.
 *
 *     const slice = new TimeSlicer()
 *     for (const item of items) {
 *       if (slice.due()) await slice.rest()
 *       …
 *     }
 *
 * Kotlin does such work on Dispatchers.IO or Default; this is what stands in for it.
 */
export class TimeSlicer {
  private started = Date.now()

  /** [budget]: milliseconds of work before the screen gets a turn; a function when that changes along the way. */
  constructor(private readonly budget: number | (() => number) = 12) {}

  due(): boolean {
    const budget = typeof this.budget === 'number' ? this.budget : this.budget()
    // Someone is using the remote: shorter turns, so a button never waits long.
    return Date.now() - this.started >= (remoteBusy() ? Math.min(budget, REMOTE_BUDGET_MS) : budget)
  }

  /** Waits until the browser has handled keys and drawn, then starts a new slice. */
  rest(): Promise<void> {
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        this.started = Date.now()
        resolve()
      }, 0)
    })
  }

  /** `list.filter(test)`, in short turns. */
  async filter<T>(list: readonly T[], test: (it: T) => boolean): Promise<T[]> {
    const out: T[] = []
    for (let i = 0; i < list.length; i++) {
      // Not at every one: asking the time costs as much as many a test.
      if (i % 64 === 0 && this.due()) await this.rest()
      if (test(list[i]!)) out.push(list[i]!)
    }
    return out
  }

  /** `list.map(to)`, in short turns. */
  async map<T, R>(list: readonly T[], to: (it: T) => R): Promise<R[]> {
    const out: R[] = []
    for (let i = 0; i < list.length; i++) {
      if (i % 64 === 0 && this.due()) await this.rest()
      out.push(to(list[i]!))
    }
    return out
  }
}
