import { useEffect, useState, type ReactNode } from 'react'
import { Progress } from './parts'
import css from './Featured.module.css'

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

/**
 * A picture of the featured title, best first (the next one is tried when one does not load), and whether
 * its name is in the picture already (key art, a poster): then neither its logo nor its name goes over it.
 */
export interface FeaturedPicture {
  readonly urls: readonly string[]
  readonly named: boolean
}

/**
 * The one title at the top of Home and Live TV, as on the TV before the remote moves, drawn as Netflix's
 * phone app does: a big picture that stands upright while the phone does (wide while it is held sideways),
 * a glow of its colours behind the top of the page, and over the bottom of the picture its name or logo,
 * a line of what it is and its buttons ([children]). A tap on the picture opens its page.
 */
export function Featured(p: {
  tall: FeaturedPicture
  wide: FeaturedPicture
  /** The title's logo, written instead of its name. */
  logo?: string | null
  name: string
  /** Above the name: LIVE, the channel, the time. */
  eyebrow?: ReactNode
  meta?: string | null
  /** How far a programme on now is. */
  progress?: number | null
  /** A channel's logo in the corner. */
  corner?: string | null
  onTap: () => void
  children: ReactNode
  testId?: string
}): JSX.Element {
  const sideways = useSideways()
  const pic = sideways ? p.wide : p.tall
  const urls = pic.urls.join('\n')
  const [at, setAt] = useState(0)
  useEffect(() => setAt(0), [urls])
  const url = pic.urls[at] ?? null
  // Fell back to a picture without the name in it: the name goes over it after all.
  const named = pic.named && at === 0 && url != null
  // No picture at all (a channel the guide has none for): a short card with the channel's logo large on it.
  const bare = url == null
  return (
    <>
      {url != null ? <img className={css.glow} src={url} alt="" aria-hidden="true" /> : null}
      <section className={css.featured + (bare ? ' ' + css.featuredBare : '')} data-testid={p.testId}>
        <button className={css.picture + (bare ? ' ' + css.bare : '')} onClick={p.onTap} aria-label={p.name}>
          {url != null ? <img className={css.image} src={url} alt="" draggable={false} onError={() => setAt((n) => n + 1)} /> : null}
          {p.corner ? <img className={bare ? css.mark : css.corner} src={p.corner} alt="" /> : null}
          <div className={css.shade} />
        </button>
        <div className={css.info}>
          {p.eyebrow ? <div className={css.eyebrow}>{p.eyebrow}</div> : null}
          {named ? null : p.logo ? <img className={css.logo} src={p.logo} alt={p.name} /> : <h2 className={css.name}>{p.name}</h2>}
          {p.meta ? <p className={css.meta}>{p.meta}</p> : null}
          {p.progress != null ? <Progress value={p.progress} className={css.progress} /> : null}
          <div className={css.buttons}>{p.children}</div>
        </div>
      </section>
    </>
  )
}
