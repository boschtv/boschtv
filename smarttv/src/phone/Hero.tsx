import { Children, createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Progress } from './parts'
import css from './Hero.module.css'

/** Whether the phone is held sideways (wider than high), followed as it turns. */
export function useSideways(): boolean {
  const query = '(orientation: landscape)'
  const [sideways, setSideways] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches)
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const m = matchMedia(query)
    const on = () => setSideways(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return sideways
}

/** A picture for a slide, and whether the title's name is in it already (key art): then nothing is written over it. */
export interface HeroPicture {
  readonly url: string
  readonly named: boolean
}

/** How long a slide stays before the next comes, and how long a finger keeps them still. */
const ADVANCE_MS = 7000
const TOUCH_KEEPS_MS = 15000
/** Nothing moved for this long: it stands still. */
const STILL_MS = 140
/** Past this part of a slide a finger means the next one. */
const ENOUGH = 0.2

/** Which slide a HeroSlide is, and where it tells the hero which picture it shows (for the glow behind). */
const SlideOf = createContext<{ index: number; picture: (index: number, url: string | null) => void } | null>(null)

/** A slide's place. Of its own, so that nothing in the row is drawn again while a finger moves it. */
const Place = memo(function Place(p: { index: number; picture: (index: number, url: string | null) => void; children: ReactNode }): JSX.Element {
  const { index, picture } = p
  const value = useMemo(() => ({ index, picture }), [index, picture])
  return <SlideOf.Provider value={value}>{p.children}</SlideOf.Provider>
})

/**
 * The top of Home and Live TV: a few titles side by side, one at a time, moved with a finger as the big
 * streaming services' phone apps do, and on
 * by themselves every few seconds while nobody touches them and they are on screen. Its dots say where it
 * is; the colours of the one in view tint the top of the page.
 */
export function Hero(p: { children: ReactNode; testId?: string }): JSX.Element | null {
  // The same ones for as long as the page gives the same: they are not drawn again when a dot changes.
  const slides = useMemo(() => Children.toArray(p.children), [p.children])
  const count = slides.length
  const track = useRef<HTMLDivElement | null>(null)
  const [at, setAt] = useState(0)
  // The one it stands on: the big blur behind changes then, not halfway a swipe.
  const [rest, setRest] = useState(0)
  const atRef = useRef(0)
  atRef.current = at
  const touched = useRef(0)
  const inView = useRef(true)
  const [pictures, setPictures] = useState<ReadonlyArray<string | null>>([])
  const picture = useCallback((index: number, url: string | null) => {
    setPictures((list) => {
      if (list[index] === url) return list
      const next = list.slice()
      next[index] = url
      return next
    })
  }, [])

  // The distance from one slide to the next, as the page lays them out.
  const step = (): number => {
    const el = track.current
    if (!el) return 1
    const kids = el.children
    return kids.length > 1 ? (kids[1] as HTMLElement).offsetLeft - (kids[0] as HTMLElement).offsetLeft : el.clientWidth || 1
  }
  const finger = useRef<{ down: boolean; from: number | null }>({ down: false, from: null })
  const still = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** It stands still: on a slide, or it is brought to one. The phone does that itself, but not every time. */
  const settle = () => {
    const el = track.current
    if (!el || finger.current.down) return
    const one = step()
    const place = el.scrollLeft / one
    const { from } = finger.current
    finger.current.from = null
    const by = from === null ? 0 : place - from
    const to = Math.max(0, Math.min(count - 1, from !== null && Math.abs(by) > ENOUGH && Math.abs(by) < 1 ? from + Math.sign(by) : Math.round(place)))
    if (Math.abs(el.scrollLeft - to * one) > 2) el.scrollTo({ left: to * one, behavior: 'smooth' })
    else setRest(to)
  }
  const soon = () => {
    if (still.current !== null) clearTimeout(still.current)
    still.current = setTimeout(settle, STILL_MS)
  }
  useEffect(() => () => {
    if (still.current !== null) clearTimeout(still.current)
  }, [])
  const onScroll = () => {
    const el = track.current
    if (!el) return
    setAt(Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / step()))))
    soon()
  }
  const touch = () => {
    touched.current = Date.now()
    const el = track.current
    finger.current = { down: true, from: el ? Math.round(el.scrollLeft / step()) : null }
  }
  const lift = (e: { touches: { length: number } }) => {
    if (e.touches.length > 0) return
    touched.current = Date.now()
    finger.current.down = false
    soon()
  }

  // Only while it is on screen (its tab chosen, the page not scrolled past it).
  useEffect(() => {
    const el = track.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const o = new IntersectionObserver((list) => {
      for (const e of list) inView.current = e.isIntersecting
    }, { threshold: 0.6 })
    o.observe(el)
    return () => o.disconnect()
  }, [])

  // On by itself; after the last, back to the first. Not for someone who asked for less movement.
  useEffect(() => {
    if (count < 2) return
    if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setInterval(() => {
      const el = track.current
      if (!el || !inView.current || document.hidden || Date.now() - touched.current < TOUCH_KEEPS_MS) return
      const next = (atRef.current + 1) % count
      el.scrollTo({ left: next * step(), behavior: 'smooth' })
    }, ADVANCE_MS)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count])

  if (count === 0) return null
  const glow = pictures[rest] ?? null
  return (
    <div className={css.hero} data-testid={p.testId}>
      {glow != null ? <img key={glow} className={css.glow} src={glow} alt="" aria-hidden="true" /> : null}
      <div className={css.track} ref={track} onScroll={onScroll} onTouchStart={touch} onTouchEnd={lift} onTouchCancel={lift}>
        {slides.map((slide, index) => (
          <Place key={index} index={index} picture={picture}>
            {slide}
          </Place>
        ))}
      </div>
      {count > 1 ? (
        <div className={css.dots} aria-hidden="true">
          {slides.map((_, i) => (
            <span key={i} className={css.dot + (i === at ? ' ' + css.dotOn : '')} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * One title in the hero: its wide picture (the next is tried when one does not load), and over the bottom of
 * it, at the left as on the TV, what it is ([eyebrow]: LIVE, the channel, the time), its logo or name, a line
 * about it and its buttons ([children]). A tap on the picture opens its page. Without any picture (a channel
 * the guide has none for), the channel's logo large on a plain card.
 */
export function HeroSlide(p: {
  pictures: readonly HeroPicture[]
  /** The title's logo, written instead of its name. */
  logo?: string | null
  name: string
  eyebrow?: ReactNode
  meta?: string | null
  /** How far a programme on now is. */
  progress?: number | null
  /** A channel's logo in the corner. */
  corner?: string | null
  onTap: () => void
  children?: ReactNode
}): JSX.Element {
  const slide = useContext(SlideOf)
  const urls = p.pictures.map((x) => x.url).join('\n')
  const [tried, setTried] = useState(0)
  useEffect(() => setTried(0), [urls])
  const pic = p.pictures[tried] ?? null
  const url = pic?.url ?? null
  useEffect(() => {
    slide?.picture(slide.index, url)
  }, [slide, url])
  const bare = url == null
  return (
    <section className={css.slide + (bare ? ' ' + css.bare : '')} data-testid="hero-slide">
      <button className={css.picture} onClick={p.onTap} aria-label={p.name}>
        {url != null ? <img className={css.image + (pic?.named ? ' ' + css.imageNamed : '')} src={url} alt="" draggable={false} onError={() => setTried((n) => n + 1)} /> : null}
        {p.corner ? <img className={bare ? css.mark : css.corner} src={p.corner} alt="" /> : null}
        <span className={css.shade} />
      </button>
      <div className={css.info}>
        {p.eyebrow ? <div className={css.eyebrow}>{p.eyebrow}</div> : null}
        {pic?.named ? <span className={css.hidden}>{p.name}</span> : p.logo ? <img className={css.logo} src={p.logo} alt={p.name} /> : <h2 className={css.name}>{p.name}</h2>}
        {p.meta ? <p className={css.meta}>{p.meta}</p> : null}
        {p.progress != null ? <Progress value={p.progress} className={css.progress} /> : null}
        {p.children ? <div className={css.buttons}>{p.children}</div> : null}
      </div>
    </section>
  )
}

/** A small button on a slide: Play (white) or My List, About (see-through). */
export function HeroButton(p: { label: string; icon?: ReactNode; main?: boolean; onTap: () => void; testId?: string }): JSX.Element {
  return (
    <button className={css.button + (p.main ? ' ' + css.buttonMain : '')} onClick={p.onTap} data-testid={p.testId}>
      {p.icon ?? null}
      <span>{p.label}</span>
    </button>
  )
}

