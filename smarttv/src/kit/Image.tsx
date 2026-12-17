/**
 * Coil's `AsyncImage` as the app uses it: the picture is fetched by the browser, fades in when it has
 * arrived (the app's ImageLoader crossfades 120 ms; a picture already in memory shows at once, as Coil
 * skips the fade for a memory hit), is cut to its box by CSS (`object-fit`, ContentScale.Crop/Fit/Inside),
 * and shows [fallback] when it cannot be loaded.
 *
 * Nothing re-renders when the picture arrives: the element gets `data-loaded` and CSS does the fade.
 * When the component goes, its picture is let go at once (old TVs keep decoded pictures of removed
 * elements around for a while; a row that builds and drops tiles must not pile them up).
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import css from './Image.module.css'

/** ContentScale: Crop fills and cuts, Fit shows all, Inside is Fit but never larger than the picture. */
export type ContentScale = 'crop' | 'fit' | 'inside' | 'fill'

export interface ImageProps {
  src: string | null | undefined
  alt?: string
  scale?: ContentScale
  /** CSS object-position, e.g. 'center top' (Alignment.TopCenter), 'left bottom' (BottomStart). */
  position?: string
  /** Fade-in in ms (the ImageLoader's 120 by default; 0 for none). */
  crossfade?: number
  className?: string
  style?: CSSProperties
  /** Drawn instead of the picture when it cannot be loaded. */
  fallback?: ReactNode
  /** For pictures whose pixels are read (a colour, a too-dark logo): asked for with CORS. */
  crossOrigin?: 'anonymous'
  onSuccess?: (img: HTMLImageElement) => void
  onError?: () => void
}

/** An empty picture: what a let-go image element is pointed at. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='

const FIT: Record<ContentScale, string> = { crop: 'cover', fit: 'contain', inside: 'scale-down', fill: 'fill' }

export function Image(props: ImageProps): JSX.Element | null {
  const { src, crossfade = 120 } = props
  const [failed, setFailed] = useState<string | null>(null)
  const el = useRef<HTMLImageElement | null>(null)
  const alive = useRef(true)
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      const img = el.current
      if (img) {
        img.onload = null
        img.onerror = null
        img.src = BLANK
      }
    }
  }, [])

  const bind = useCallback(
    (img: HTMLImageElement | null) => {
      el.current = img
      if (!img) return
      img.onload = () => {
        if (!alive.current || img.src === BLANK) return
        img.setAttribute('data-loaded', '')
        latest.current.onSuccess?.(img)
      }
      img.onerror = () => {
        if (!alive.current || img.src === BLANK) return
        latest.current.onError?.()
        setFailed(img.getAttribute('src'))
      }
      // In memory already: shown at once, without a fade.
      if (img.complete && img.naturalWidth > 0) {
        img.setAttribute('data-instant', '')
        img.setAttribute('data-loaded', '')
      }
    },
    [],
  )

  if (!src || failed === src) return props.fallback ? <>{props.fallback}</> : null
  const style: CSSProperties = {
    objectFit: FIT[props.scale ?? 'crop'] as CSSProperties['objectFit'],
    objectPosition: props.position,
    transitionDuration: crossfade + 'ms',
    ...props.style,
  }
  return (
    <img
      key={src}
      ref={bind}
      className={props.className ? css.image + ' ' + props.className : css.image}
      src={src}
      alt={props.alt ?? ''}
      decoding="async"
      draggable={false}
      crossOrigin={props.crossOrigin}
      style={style}
    />
  )
}

// ---- fetching ahead ------------------------------------------------------------------------------

/** Pictures already asked for ahead (the most recent 600, as Components.kt's Ahead): each once. */
const seen = new Map<string, true>()

/** True the first time [url] comes by. */
export function seenAhead(url: string): boolean {
  if (seen.has(url)) {
    seen.delete(url)
    seen.set(url, true)
    return false
  }
  seen.set(url, true)
  if (seen.size > 600) seen.delete(seen.keys().next().value as string)
  return true
}

/**
 * Gets [url] into the browser's cache ahead of time, without keeping a decoded copy alive: Coil's
 * `imageLoader.enqueue(request)`. [done] is told when it is there (or failed).
 */
export function preload(url: string, done?: (ok: boolean) => void): void {
  if (typeof window === 'undefined' || typeof window.Image === 'undefined') return
  const img = new window.Image()
  img.decoding = 'async'
  img.onload = () => done?.(true)
  img.onerror = () => done?.(false)
  img.src = url
}
