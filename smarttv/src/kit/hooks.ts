/**
 * The Compose idioms the Android screens are written in, as React hooks, so a screen ports line by line:
 *
 *   val x by flow.collectAsState()                → const x = useFlow(flow)
 *   LaunchedEffect(key) { delay(60); … }          → useLaunched(async (s) => { await s.delay(60); … }, [key])
 *   val v by produceState(initial, key) { value = load() }   → const v = useProduce(initial, (s) => load(), [key])
 *   val scope = rememberCoroutineScope()          → const scope = useScope()
 *   remember { X() }                              → useConst(() => new X())
 *   DisposableEffect(key) { …; onDispose { … } }  → useEffect(() => { …; return () => { … } }, [key])
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type DependencyList } from 'react'
import { afterStep, dropStep } from './afterStep'
import type { StateFlow } from './flow'
import { Cancelled, Scope, reportError } from './scope'

/** `collectAsState()`: the flow's value, re-rendering when it changes. */
export function useFlow<T>(flow: StateFlow<T>): T {
  const subscribe = useCallback((fn: () => void) => flow.subscribe(fn), [flow])
  return useSyncExternalStore(subscribe, () => flow.value)
}

/**
 * [useFlow] for what follows the remote: the component draws again right after the step is on screen, not
 * before it (see afterStep.ts).
 */
export function useFlowAfterStep<T>(flow: StateFlow<T>): T {
  // What was last let through: a drawing for another reason meanwhile does not bring the new value in early.
  const shown = useRef<{ flow: StateFlow<T>; value: T } | null>(null)
  if (!shown.current || shown.current.flow !== flow) shown.current = { flow, value: flow.value }
  const subscribe = useCallback(
    (fn: () => void) => {
      const owner = {}
      const show = () => {
        shown.current = { flow, value: flow.value }
        fn()
      }
      // Changed between the drawing and now.
      if (!shown.current || !Object.is(shown.current.value, flow.value)) afterStep(owner, show)
      const stop = flow.subscribe(() => afterStep(owner, show))
      return () => {
        stop()
        dropStep(owner)
      }
    },
    [flow],
  )
  return useSyncExternalStore(subscribe, () => shown.current!.value)
}

/** One entry of a flow of a map: draws again only when that entry changes, not for every other one. */
export function useFlowEntry<K, V>(flow: StateFlow<ReadonlyMap<K, V>>, key: K): V | undefined {
  const subscribe = useCallback((fn: () => void) => flow.subscribe(fn), [flow])
  return useSyncExternalStore(subscribe, () => flow.value.get(key))
}

/**
 * `LaunchedEffect(deps) { … }`: runs [block] when the component appears and again when [deps] change; the
 * run before is cancelled first, and the last one when the component goes. Wait with `s.delay(ms)` and
 * wrap other awaits in `s.guard(…)`, so cancelled work stops there instead of going on with stale state.
 */
export function useLaunched(block: (scope: Scope) => Promise<void> | void, deps: DependencyList): void {
  const latest = useRef(block)
  latest.current = block
  useEffect(() => {
    const scope = new Scope()
    Promise.resolve()
      .then(() => (scope.active ? latest.current(scope) : undefined))
      .catch((e) => {
        if (!(e instanceof Cancelled)) reportError(e)
      })
    return () => scope.cancel()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

/**
 * `produceState(initial, deps) { value = … }`: starts at [initial], then takes what [producer] returns
 * (or sets through `set` along the way). The value of an earlier run is kept until the new one arrives.
 */
export function useProduce<T>(initial: T, producer: (scope: Scope, set: (value: T) => void) => Promise<T | void> | T | void, deps: DependencyList): T {
  const [value, setValue] = useState<T>(initial)
  useLaunched(async (scope) => {
    const result = await producer(scope, (v) => {
      if (scope.active) setValue(v)
    })
    if (result !== undefined && scope.active) setValue(result as T)
  }, deps)
  return value
}

/** `rememberCoroutineScope()`: a scope that is cancelled when the component goes. */
export function useScope(): Scope {
  const ref = useRef<Scope | null>(null)
  if (!ref.current) ref.current = new Scope()
  useEffect(() => {
    // Strict mode mounts twice: a scope cancelled by the first unmount is replaced.
    if (ref.current && !ref.current.active) ref.current = new Scope()
    return () => ref.current?.cancel()
  }, [])
  return ref.current
}

/** `remember { … }` without keys: made once, kept for the life of the component. */
export function useConst<T>(make: () => T): T {
  const ref = useRef<{ value: T } | null>(null)
  if (!ref.current) ref.current = { value: make() }
  return ref.current.value
}

/** A function that always calls the newest [fn] but never changes identity (for handlers given to children). */
export function useEvent<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn)
  latest.current = fn
  return useCallback((...args: A) => latest.current(...args), [])
}

/** `rememberUpdatedState(x)`: a box that always holds the newest value, readable from effects and timers. */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value)
  ref.current = value
  return ref
}

/** Re-renders the component; for state that lives outside React and has no flow. */
export function useRerender(): () => void {
  const [, set] = useState(0)
  return useCallback(() => set((n) => n + 1), [])
}
