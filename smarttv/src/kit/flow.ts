/**
 * The web counterparts of Kotlin's StateFlow and SharedFlow, so data classes port one to one:
 * `MutableStateFlow(x)` stays `new MutableStateFlow(x)`, `.value` stays `.value`, `collectAsState()`
 * becomes `useFlow(flow)` (see hooks.ts).
 */

export interface StateFlow<T> {
  readonly value: T
  /** Calls [fn] on every change (not with the current value). Returns the function that stops it. */
  subscribe(fn: (value: T) => void): () => void
}

export class MutableStateFlow<T> implements StateFlow<T> {
  private current: T
  private readonly listeners = new Set<(value: T) => void>()

  constructor(initial: T) {
    this.current = initial
  }

  get value(): T {
    return this.current
  }

  /** Like Kotlin, setting the same value again tells nobody. Objects compare by identity, not by content. */
  set value(next: T) {
    if (Object.is(next, this.current)) return
    this.current = next
    // A copy: a listener may subscribe or unsubscribe while being told.
    Array.from(this.listeners).forEach((fn) => fn(next))
  }

  update(fn: (value: T) => T): void {
    this.value = fn(this.current)
  }

  subscribe(fn: (value: T) => void): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  /** Kotlin's `collect`: [fn] gets the current value first, then every change. */
  collect(fn: (value: T) => void): () => void {
    fn(this.current)
    return this.subscribe(fn)
  }
}

/** Kotlin's `flow.map { }` on a StateFlow: follows [source] while anyone listens. */
export function mapFlow<A, B>(source: StateFlow<A>, fn: (value: A) => B): StateFlow<B> {
  let cached: { from: A; to: B } | null = null
  const read = (): B => {
    const from = source.value
    if (!cached || !Object.is(cached.from, from)) cached = { from, to: fn(from) }
    return cached.to
  }
  return {
    get value() {
      return read()
    },
    subscribe(listener) {
      let last = read()
      return source.subscribe(() => {
        const next = read()
        if (!Object.is(next, last)) {
          last = next
          listener(next)
        }
      })
    },
  }
}

/** Kotlin's `combine(a, b) { }` for two StateFlows. */
export function combineFlows<A, B, R>(a: StateFlow<A>, b: StateFlow<B>, fn: (a: A, b: B) => R): StateFlow<R> {
  let cached: { a: A; b: B; r: R } | null = null
  const read = (): R => {
    const av = a.value
    const bv = b.value
    if (!cached || !Object.is(cached.a, av) || !Object.is(cached.b, bv)) cached = { a: av, b: bv, r: fn(av, bv) }
    return cached.r
  }
  return {
    get value() {
      return read()
    },
    subscribe(listener) {
      let last = read()
      const tell = () => {
        const next = read()
        if (!Object.is(next, last)) {
          last = next
          listener(next)
        }
      }
      const stopA = a.subscribe(tell)
      const stopB = b.subscribe(tell)
      return () => {
        stopA()
        stopB()
      }
    },
  }
}

/** Kotlin's MutableSharedFlow without replay: events for whoever listens at that moment. */
export class SharedFlow<T> {
  private readonly listeners = new Set<(value: T) => void>()

  emit(value: T): void {
    Array.from(this.listeners).forEach((fn) => fn(value))
  }

  collect(fn: (value: T) => void): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
}
