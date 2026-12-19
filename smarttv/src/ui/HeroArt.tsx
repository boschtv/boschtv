/**
 * ui/HeroArt.kt: the title as its logo, the page colour taken from a picture, and the slow drift of the
 * big picture.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Image } from '../kit/Image'
import { Lines, lineTops } from '../kit/Lines'
import { now } from '../kit/keys'
import { sized } from './components/Basics'
import { Ink } from './Theme'
import { hslToHex, paletteOf, type Palette } from './Palette'
import css from './HeroArt.module.css'

/** Height of the title logo: between one and two lines of the title in text. dp. */
export const LOGO_H = 64
/** How long a title waits for word on its logo before it shows its name in text. */
const LOGO_WAIT_MS = 900

/**
 * The title as its logo (TMDB's word mark) when there is one, else as text. A logo that turns out too dark
 * to read on the dark background, or that does not load, falls back to the text. [onLines] says how many
 * lines of text the title takes, 0 for a logo, for whoever fits the description around it.
 * [textClass] is the type style (`text-displayMedium`); [color] the text colour.
 */
export function TitleOrLogo(p: { title: string; logo: string | null | undefined; textClass?: string; color?: string; maxLines?: number; onLines?: (n: number) => void }): JSX.Element {
  const { title } = p
  const [waited, setWaited] = useState(false)
  const url = p.logo && p.logo.trim() !== '' ? p.logo : null
  const [useLogo, setUseLogo] = useState(url != null)
  const [forUrl, setForUrl] = useState(url)
  if (forUrl !== url) {
    setForUrl(url)
    setUseLogo(url != null)
  }
  const onLines = useRef(p.onLines)
  onLines.current = p.onLines
  // [logo] null: not known yet whether there is one. A moment of nothing rather than the name in text
  // that is then swapped for the logo; after that wait, the text after all.
  useEffect(() => {
    setWaited(false)
    if (p.logo != null) return
    onLines.current?.(0)
    const timer = setTimeout(() => setWaited(true), LOGO_WAIT_MS)
    return () => clearTimeout(timer)
  }, [title, p.logo])
  const text = useRef<HTMLDivElement | null>(null)
  const showText = !(p.logo == null && !waited) && !(url != null && useLogo)
  useLayoutEffect(() => {
    if (!showText) {
      if (p.logo != null) onLines.current?.(0)
      return
    }
    const el = text.current
    if (!el) return
    // Kotlin's `it.lineCount`: the lines the text is drawn on (at most maxLines), counted from where its
    // letters lie, not from a line height (a line of one is `line-height: normal`, which is no number).
    onLines.current?.(Math.max(1, Math.min(p.maxLines ?? 2, drawnLines(el))))
  })
  if (p.logo == null && !waited) return <div className={css.logoBox} />
  if (url != null && useLogo) {
    // At full size: a wide logo is shown up to 920 pixels wide, sharper than TMDB's 500-pixel copy. Never
    // scaled up beyond its own size (Inside): a small logo stays small and sharp rather than blurry.
    return (
      <div className={css.logoBox}>
        <Image
          src={sized(url, 'original')}
          alt={title}
          scale="inside"
          position="left bottom"
          crossfade={200}
          crossOrigin="anonymous"
          className={css.logo}
          onSuccess={(img) => {
            if (tooDark(img)) setUseLogo(false)
          }}
          onError={() => setUseLogo(false)}
        />
      </div>
    )
  }
  const lines = p.maxLines ?? 2
  const style: CSSProperties = { color: p.color ?? Ink.Text }
  // Text(title, style, color, maxLines, Ellipsis): kit/Lines cuts it as Android does.
  return (
    <div ref={text} className="wrap">
      <Lines max={lines} className={p.textClass ?? 'text-displayMedium'} style={style}>
        {title}
      </Lines>
    </div>
  )
}

/** How many lines the text inside [el] is drawn on. */
export function drawnLines(el: HTMLElement): number {
  if (typeof document.createRange !== 'function') return 1
  const range = document.createRange()
  range.selectNodeContents(el)
  if (typeof range.getClientRects !== 'function') return 1
  const rects = Array.prototype.filter.call(range.getClientRects(), (r: DOMRect) => r.width > 0) as DOMRect[]
  return lineTops(rects).length
}

/**
 * A canvas to read pixels back from. `willReadFrequently` keeps it in memory: a canvas on the graphics chip
 * gives every colour back a step off here and there, and the colour worked out from it then differs from
 * Google TV's. (Browsers that do not know the word keep a canvas this small in memory by themselves.)
 */
function context(c: HTMLCanvasElement): CanvasRenderingContext2D | null {
  return c.getContext('2d', { willReadFrequently: true })
}

/** The visible pixels of [img], sampled (60 across, 20 down), or null when they cannot be read. */
function samplePixels(img: HTMLImageElement, across: number, down: number): Uint8ClampedArray | null {
  try {
    const c = document.createElement('canvas')
    c.width = across
    c.height = down
    const g = context(c)
    if (!g) return null
    g.drawImage(img, 0, 0, across, down)
    return g.getImageData(0, 0, across, down).data
  } catch (e) {
    // A picture from a server that does not allow reading it: assume it is fine.
    return null
  }
}

/**
 * The sizes Coil decodes a picture at for `.size(across, down)` with no view to fill (BitmapFactoryDecoder):
 * first halved while it is at least twice too large on a side (a JPEG decoder does that while reading),
 * then made to fit inside the box exactly, smaller or larger. A picture of exactly the asked size stays
 * as it is. Returns [width and height after the halving, width and height in the end].
 */
export function coilSize(width: number, height: number, across: number, down: number): [number, number, number, number] {
  const highestOneBit = (n: number) => {
    let bit = 0
    for (let b = 1; b <= n; b *= 2) bit = b
    return bit
  }
  const sample = Math.max(1, highestOneBit(Math.floor(width / across)), highestOneBit(Math.floor(height / down)))
  const w = Math.max(1, Math.ceil(width / sample))
  const h = Math.max(1, Math.ceil(height / sample))
  const scale = Math.min(across / (width / sample), down / (height / sample))
  if (scale === 1) return [w, h, w, h]
  return [w, h, Math.max(1, Math.floor(w * scale + 0.5)), Math.max(1, Math.floor(h * scale + 0.5))]
}

export interface Pixels {
  /** Four bytes for each pixel: red, green, blue, alpha. */
  data: ArrayLike<number>
  width: number
  height: number
}

/** The pixels of [img] as Coil hands them to Palette for `.size(across, down)`; null when they cannot be read. */
export function coilPixels(img: HTMLImageElement, across: number, down: number): Pixels | null {
  const [w, h, width, height] = coilSize(img.naturalWidth || across, img.naturalHeight || down, across, down)
  try {
    const first = document.createElement('canvas')
    first.width = w
    first.height = h
    const g = context(first)
    if (!g) return null
    g.drawImage(img, 0, 0, w, h)
    if (width === w && height === h) return { data: g.getImageData(0, 0, w, h).data, width, height }
    const second = document.createElement('canvas')
    second.width = width
    second.height = height
    const g2 = context(second)
    if (!g2) return null
    g2.drawImage(first, 0, 0, width, height)
    return { data: g2.getImageData(0, 0, width, height).data, width, height }
  } catch (e) {
    return null // a picture from a server that does not allow reading it
  }
}

/**
 * The pixels of the picture at [url] for Palette, from the same file the Android app gets.
 *
 * An <img> asks for a picture saying it also takes WebP, and TMDB then sends a WebP made from its JPEG:
 * other pixels, and with them another colour than on Google TV (seen 2026-12-18: brown where Android has
 * grey). Asked for plainly, as Coil asks, the server sends the JPEG itself, and a browser decodes that to
 * the same pixels as Android. The address gets a mark of its own, so that the browser's cache can never
 * answer with the WebP that an <img> was given for the same address.
 *
 * Null when the picture does not load or its server does not let a page read it (TMDB does).
 */
export function readPixels(url: string, across: number, down: number): Promise<Pixels | null> {
  // No way to turn a file into a picture (a test without a browser): no colour, and no request either.
  if (typeof fetch !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return Promise.resolve(null)
  const plain = url.indexOf('//image.tmdb.org/') < 0 ? url : url + (url.indexOf('?') < 0 ? '?plain' : '&plain')
  return fetch(plain, { mode: 'cors', credentials: 'omit' })
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => {
      if (!blob) return null
      return new Promise<Pixels | null>((resolve) => {
        const src = URL.createObjectURL(blob)
        const img = new window.Image()
        const done = (px: Pixels | null) => {
          URL.revokeObjectURL(src)
          resolve(px)
        }
        img.onload = () => done(coilPixels(img, across, down))
        img.onerror = () => done(null)
        img.src = src
      })
    })
    .catch(() => null)
}

/** Relative luminance of an sRGB colour (ColorUtils.calculateLuminance). */
export function luminance(r: number, g: number, b: number): number {
  const lin = (v: number) => {
    const c = v / 255
    return c < 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** A logo in black or dark colours disappears on the dark background: average brightness of its visible pixels. */
export function tooDarkPixels(data: ArrayLike<number>): boolean {
  let sum = 0
  let n = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    sum += luminance(data[i], data[i + 1], data[i + 2])
    n++
  }
  return n > 0 && sum / n < 0.18
}

function tooDark(img: HTMLImageElement): boolean {
  const data = samplePixels(img, 60, 20)
  return data ? tooDarkPixels(data) : false
}

// ---- the colour of a picture -------------------------------------------------------------------

/** Colours worked out before, by picture: the most recent few hundred. */
const tints = new Map<string, string>()

function remember(url: string, colour: string): void {
  tints.delete(url)
  tints.set(url, colour)
  if (tints.size > 300) tints.delete(tints.keys().next().value as string)
}

/**
 * A dark background in the colour of [image] (its most telling colour, kept dark enough for white text).
 * [fallback] until the picture is in, or when it has none. Returns the colour to show now; draw it with
 * [TintLayer] (or [PageTint]), which fades from one colour to the next over 600 ms.
 */
export function useTint(image: string | null | undefined, fallback: string): string {
  const known = image ? tints.get(image) : undefined
  const [colour, setColour] = useState<string>(known ?? fallback)
  useEffect(() => {
    if (!image) {
      setColour(fallback)
      return
    }
    const k = tints.get(image)
    if (k) {
      setColour(k)
      return
    }
    let alive = true
    void readPixels(sized(image, 'w300') ?? image, 300, 169).then((px) => {
      if (!alive) return
      const c = px ? darkTint(paletteOf(px.data, px.width, px.height)) : null
      if (c) remember(image, c)
      setColour(c ?? fallback)
    })
    return () => {
      alive = false
    }
  }, [image, fallback])
  return colour
}

/** `rememberTint(image, fallback)`: the colour, as the Kotlin name. */
export const rememberTint = useTint

/**
 * A full-size layer in [colour] that changes smoothly (600 ms) to a new colour: the new colour fades in
 * on a second layer (opacity, which a TV's graphics chip does for free) instead of repainting a whole
 * screen of background every frame. [gradient]: the colour at the top running into Ink.Bg (PageTint).
 */
export function TintLayer(p: { colour: string; gradient?: boolean; className?: string; style?: CSSProperties }): JSX.Element {
  const a = useRef<HTMLDivElement | null>(null)
  const b = useRef<HTMLDivElement | null>(null)
  const front = useRef<'a' | 'b'>('a')
  const shown = useRef<string | null>(null)
  const paint = (el: HTMLDivElement, c: string) => {
    el.style.background = p.gradient ? 'linear-gradient(to bottom, ' + c + ', ' + Ink.Bg + ')' : c
  }
  useLayoutEffect(() => {
    const top = front.current === 'a' ? a.current! : b.current!
    const under = front.current === 'a' ? b.current! : a.current!
    if (shown.current === null) {
      paint(top, p.colour)
      top.style.opacity = '1'
      shown.current = p.colour
      return
    }
    if (shown.current === p.colour) return
    // The old colour goes underneath, the new one fades in over it.
    paint(under, shown.current)
    under.style.transition = 'none'
    under.style.opacity = '1'
    under.style.zIndex = '0'
    paint(top, p.colour)
    top.style.transition = 'none'
    top.style.opacity = '0'
    top.style.zIndex = '1'
    void top.offsetWidth
    top.style.transition = 'opacity 600ms cubic-bezier(0.4, 0, 0.2, 1)'
    top.style.opacity = '1'
    shown.current = p.colour
  }, [p.colour, p.gradient])
  return (
    <div className={css.tintLayer + (p.className ? ' ' + p.className : '')} style={p.style}>
      <div ref={a} className={css.tintFill} />
      <div ref={b} className={css.tintFill} />
    </div>
  )
}

/**
 * The background of a page of posters (search, genres, See all, My List): the colour of the poster the
 * remote is on at the top, running out into the usual night blue, so these pages belong with the home screen.
 */
export function PageTint(p: { art: string | null | undefined }): JSX.Element {
  const c = useTint(p.art, Ink.Bg)
  return <TintLayer colour={c} gradient />
}

// ---- the colour of a picture --------------------------------------------------------------------

/** The page colour of a picture: vibrant, else dark vibrant, muted or dominant; saturation at most 0.6, lightness 0.11. */
export function darkTint(p: Palette): string | null {
  const swatch = p.vibrantSwatch ?? p.darkVibrantSwatch ?? p.mutedSwatch ?? p.dominantSwatch
  if (!swatch) return null
  const [h, s] = swatch.hsl
  // Not garish; dark enough for white text on top. (0.6f and 0.11f: Kotlin's floats.)
  return hslToHex(h, Math.min(s, Math.fround(0.6)), Math.fround(0.11))
}

// ---- the drift of the big picture --------------------------------------------------------------

/** How far the big picture grows while you rest on a title, and how long that takes: slow enough to feel, not to see. */
export const DRIFT = 0.07
export const DRIFT_MS = 26_000
export const DRIFT_WAIT_MS = 700

/** When each picture started to move (on the running clock): the most recent hundred. */
const driftStart = new Map<string, number>()

/**
 * The big picture is never quite still: it grows very slowly from its top right corner while you rest on a
 * title, then stays. How far it has come is kept per picture, so the same picture on the home screen and on
 * the title's own page is at the same size and one fades into the other without a jump.
 *
 * Kotlin steps the scale every 100 ms; here one linear CSS transition does the same on the graphics chip.
 * Put the returned ref on the picture's element.
 */
export function useDrift(url: string | null | undefined): (el: HTMLElement | null) => void {
  const el = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const e = el.current
    if (!e || !url) return
    const t = now()
    let start = driftStart.get(url)
    if (start === undefined || t - start >= DRIFT_MS + 20_000) start = t + DRIFT_WAIT_MS
    driftStart.delete(url)
    driftStart.set(url, start)
    if (driftStart.size > 100) driftStart.delete(driftStart.keys().next().value as string)
    const done = Math.min(1, Math.max(0, (t - start) / DRIFT_MS))
    e.style.transformOrigin = '100% 0'
    e.style.transition = 'none'
    e.style.transform = 'scale(' + (1 + DRIFT * done) + ')'
    if (done >= 1) return
    void e.offsetWidth
    const wait = Math.max(0, start - t)
    const left = DRIFT_MS * (1 - done)
    e.style.transition = 'transform ' + left + 'ms linear ' + wait + 'ms'
    e.style.transform = 'scale(' + (1 + DRIFT) + ')'
  }, [url])
  return (e) => {
    el.current = e
  }
}

/** For tests. */
export function driftScaleAt(start: number, t: number): number {
  return 1 + DRIFT * Math.min(1, Math.max(0, (t - start) / DRIFT_MS))
}
