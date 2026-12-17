/**
 * Compose's `BackHandler(enabled) { … }`. As on Android, the handler that came on screen last gets Back
 * first: a panel over a page, a page over its tab. Within one component, the one declared last wins, so
 * a fallback is declared first.
 */
import { createContext, useContext, useLayoutEffect, useRef } from 'react'
import { focusEngine } from './engine'

/**
 * The screen a Back handler belongs to (Android: its Activity). Only the screen in front gets Back:
 * a page under a player keeps its handlers, but they are passed over until it is in front again.
 */
export interface BackScope {
  readonly active: boolean
}

/** Set by kit/activity.tsx around each activity. Without one a handler always counts. */
export const BackScopeContext = createContext<BackScope | null>(null)

interface Entry {
  order: number
  enabled: boolean
  run: () => void
  scope: BackScope | null
}

let sequence = 0
const entries: Entry[] = []

/** Runs the newest enabled Back handler. False when there is none: the platform shell decides (leave the app). */
export function dispatchBack(): boolean {
  let best: Entry | null = null
  for (const e of entries) {
    if (e.enabled && (!e.scope || e.scope.active) && (!best || e.order > best.order)) best = e
  }
  if (!best) return false
  best.run()
  return true
}

/** What happens when no handler takes Back: set by the platform shell (usually: leave the app). */
let fallback: () => void = () => {}
export function setBackFallback(fn: () => void): void {
  fallback = fn
}

focusEngine.onBack = () => {
  if (!dispatchBack()) fallback()
  return true
}

export function useBackHandler(enabled: boolean, onBack: () => void): void {
  const scope = useContext(BackScopeContext)
  const ref = useRef<Entry | null>(null)
  // Numbered when first drawn: parents before children, earlier lines before later ones, old before new.
  if (!ref.current) ref.current = { order: ++sequence, enabled, run: onBack, scope }
  ref.current.enabled = enabled
  ref.current.run = onBack
  ref.current.scope = scope
  useLayoutEffect(() => {
    const entry = ref.current!
    entries.push(entry)
    return () => {
      const i = entries.indexOf(entry)
      if (i >= 0) entries.splice(i, 1)
    }
  }, [])
}

/** For tests. */
export function resetBackHandlers(): void {
  entries.length = 0
}
