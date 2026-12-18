/**
 * Compose's fades: `AnimatedVisibility(visible, enter = fadeIn(tween(260)), exit = fadeOut(tween(180)))`
 * and `Crossfade(target, animationSpec = tween(180))`. Only opacity moves, which every TV does smoothly.
 *
 * Anything else that Compose animates with `animate*AsState` is a CSS transition on the element itself.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/** `tween(ms)` without an easing: FastOutSlowInEasing. */
export const FastOutSlowInEasing = 'cubic-bezier(0.4, 0, 0.2, 1)'
export const LinearEasing = 'linear'

const FILL: CSSProperties = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }

export interface AnimatedVisibilityProps {
  visible: boolean
  /** `fadeIn(tween(enter))`, milliseconds. */
  enter?: number
  /** `fadeOut(tween(exit))`, milliseconds. */
  exit?: number
  easing?: string
  /** `Modifier.fillMaxSize()`: lies over its whole parent. */
  fill?: boolean
  className?: string
  style?: CSSProperties
  /**
   * While it fades out, what it last showed stays drawn (as in Compose), also when the caller has
   * nothing to show any more.
   */
  children?: ReactNode
}

export function AnimatedVisibility(p: AnimatedVisibilityProps): JSX.Element | null {
  const enter = p.enter ?? 300
  const exit = p.exit ?? 300
  const [mounted, setMounted] = useState(p.visible)
  // Drawn at once when it is there from the start; a fade only for what appears later.
  const [shown, setShown] = useState(p.visible)
  const last = useRef<ReactNode>(p.children)
  if (p.visible) last.current = p.children

  useEffect(() => {
    if (p.visible) {
      setMounted(true)
      // Two frames: the element has to be drawn once at opacity 0 before the transition can start.
      let second = 0
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setShown(true))
      })
      return () => {
        cancelAnimationFrame(first)
        cancelAnimationFrame(second)
      }
    }
    setShown(false)
    const timer = setTimeout(() => setMounted(false), exit)
    return () => clearTimeout(timer)
  }, [p.visible, exit])

  if (!mounted && !p.visible) return null
  const style: CSSProperties = {
    ...(p.fill ? FILL : null),
    ...p.style,
    opacity: shown ? 1 : 0,
    transition: `opacity ${shown ? enter : exit}ms ${p.easing ?? FastOutSlowInEasing}`,
    // What is leaving no longer takes the pointer of a TV's motion remote.
    pointerEvents: p.visible ? undefined : 'none',
  }
  return (
    <div className={p.className} style={style} data-leaving={p.visible ? undefined : ''}>
      {last.current}
    </div>
  )
}

interface Layer<T> {
  key: string | number
  state: T
  leaving: boolean
}

export interface CrossfadeProps<T> {
  targetState: T
  /** What tells two states apart; by default the state itself (a string, a number, an enum value's name). */
  stateKey?: (state: T) => string | number
  /** `tween(ms)`. */
  ms?: number
  easing?: string
  className?: string
  style?: CSSProperties
  children: (state: T, leaving: boolean) => ReactNode
}

/** The page of the state before fades out while the new one fades in, both over the whole parent. */
export function Crossfade<T>(p: CrossfadeProps<T>): JSX.Element {
  const ms = p.ms ?? 300
  const keyOf = p.stateKey ?? ((s: T) => s as unknown as string | number)
  const key = keyOf(p.targetState)
  const [layers, setLayers] = useState<Layer<T>[]>([{ key, state: p.targetState, leaving: false }])
  const [fresh, setFresh] = useState<string | number | null>(null)

  // The newest state of the page that stays is drawn at once (it may differ in more than its key).
  const current = layers.map((l) => (l.key === key && !l.leaving ? { ...l, state: p.targetState } : l))
  const latest = useRef(p.targetState)
  latest.current = p.targetState
  const drawn = useRef(key)

  useEffect(() => {
    if (drawn.current === key) return
    drawn.current = key
    setLayers((old) => old.filter((l) => l.key !== key).map((l) => ({ ...l, leaving: true })).concat([{ key, state: latest.current, leaving: false }]))
    setFresh(key)
    // Two frames: the new page has to be drawn once at opacity 0 before the transition can start.
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setFresh(null))
    })
    const timer = setTimeout(() => setLayers((old) => old.filter((l) => !l.leaving)), ms)
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
      clearTimeout(timer)
    }
  }, [key, ms])

  const easing = p.easing ?? FastOutSlowInEasing
  return (
    <div className={p.className} style={{ ...FILL, ...p.style }}>
      {current.map((l) => (
        <div
          key={l.key}
          data-leaving={l.leaving ? '' : undefined}
          style={{ ...FILL, opacity: l.leaving || l.key === fresh ? 0 : 1, transition: `opacity ${ms}ms ${easing}`, pointerEvents: l.leaving ? 'none' : undefined }}
        >
          {p.children(l.state, l.leaving)}
        </div>
      ))}
    </div>
  )
}
