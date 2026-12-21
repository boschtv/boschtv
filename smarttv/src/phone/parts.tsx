import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { Card } from '../data/Catalog'
import type { SymName } from '../gen/icons'
import { useFlow, useLatest } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { DrawableIcon, SymIcon } from '../ui/Sym'
import { t } from '../ui/Texts'
import { useNav } from './nav'
import css from './parts.module.css'

/**
 * The phone's building blocks: what every phone screen is made of, so they look and behave alike. A screen
 * puts these together and adds as little styling of its own as it can (its own module.css next to it).
 */

/** An icon of the app's set (ui/Sym), [size] in CSS pixels; in the colour of the text around it. */
export function Icon(p: { sym: SymName; size?: number; filled?: boolean; style?: CSSProperties }): JSX.Element {
  // SymIcon counts in dp, two stage pixels each.
  return <SymIcon sym={p.sym} size={(p.size ?? 24) / 2} filled={p.filled} style={p.style} />
}

/**
 * Icons the app's set (ui/Sym, from the Android app) does not have and only a phone needs: Material Icons
 * (Google, Apache License 2.0), as SVG paths on a 24 x 24 grid.
 */
const PHONE_ICONS = {
  home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
  back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  chevron: 'M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z',
} as const

export function PhoneIcon(p: { name: keyof typeof PHONE_ICONS; size?: number; style?: CSSProperties }): JSX.Element {
  const size = p.size ?? 24
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false" style={{ display: 'block', flexShrink: 0, ...p.style }}>
      <path d={PHONE_ICONS[p.name]} fill="currentColor" />
    </svg>
  )
}

/** The app's logo, [size] in CSS pixels. */
export function Logo(p: { size?: number }): JSX.Element {
  return <DrawableIcon name="ic_logo" size={(p.size ?? 28) / 2} />
}

/**
 * The first of [urls] that is a picture. The catalog writes "" for "looked up, there is none" (Card.logo,
 * keyArt), so `??` is not enough.
 */
export function firstPicture(...urls: ReadonlyArray<string | null | undefined>): string | null {
  for (const u of urls) if (u) return u
  return null
}

/** A picture that loads when it comes near the screen, and leaves its place empty when it does not load. */
export function Picture(p: { src: string | null | undefined; className?: string; alt?: string }): JSX.Element | null {
  if (!p.src) return null
  return (
    <img
      className={css.picture + (p.className ? ' ' + p.className : '')}
      src={p.src}
      alt={p.alt ?? ''}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')}
    />
  )
}

/** A thin bar of how far a film or episode was watched; [value] 0..1. */
export function Progress(p: { value: number; className?: string }): JSX.Element {
  return (
    <div className={css.progress + (p.className ? ' ' + p.className : '')}>
      <div className={css.progressDone} style={{ width: Math.max(0, Math.min(1, p.value)) * 100 + '%' }} />
    </div>
  )
}

/** The poster a title has, or the one found for it since its row was built (Prefetch.needPosters). */
function usePoster(card: Card): string | null {
  const found = useFlow(useContainer().prefetch.posters)
  return firstPicture(card.poster, found.get(card.key))
}

/** A film's or series' poster; a tap opens its page. [width]: a CSS length, the row's poster width by default. */
export function Poster(p: { card: Card; width?: string; onTap?: () => void }): JSX.Element {
  const nav = useNav()
  const poster = usePoster(p.card)
  return (
    <button
      className={css.poster}
      style={p.width ? { width: p.width } : undefined}
      data-key={p.card.key}
      aria-label={p.card.title}
      onClick={p.onTap ?? (() => nav.openTitle(p.card.key))}
    >
      {poster ? <Picture src={poster} className={css.posterImage} /> : <span className={css.posterTitle}>{p.card.title}</span>}
      {p.card.progress != null && p.card.progress > 0 ? <Progress value={p.card.progress} className={css.posterProgress} /> : null}
    </button>
  )
}

/** A wide tile (Continue watching): the episode's still or the title's backdrop, how far it got, and what it is. */
export function WideTile(p: { card: Card; onTap: () => void }): JSX.Element {
  const card = p.card
  const image = firstPicture(card.wideImage, card.backdrop, card.poster)
  return (
    <button className={css.wide} data-key={card.key} onClick={p.onTap}>
      <div className={css.wideImage}>
        <Picture src={image} />
        {card.progress != null ? <Progress value={card.progress} className={css.wideProgress} /> : null}
      </div>
      <span className={css.wideTitle}>{card.title}</span>
      {card.label ? <span className={css.wideLabel}>{card.label}</span> : null}
    </button>
  )
}

/** A Top 10 place: its number beside the poster. */
export function RankedPoster(p: { card: Card; rank: number }): JSX.Element {
  return (
    <div className={css.ranked}>
      <span className={css.rank}>{p.rank}</span>
      <Poster card={p.card} />
    </div>
  )
}

/**
 * A row: its title, "See all" when it has more, and its tiles side by side, moved with a finger. Tiles
 * without a poster are looked up right away (Prefetch.needPosters), as on the TV.
 */
export function Row(p: { title: string; cards?: readonly Card[]; onMore?: (() => void) | null; children: ReactNode }): JSX.Element {
  const c = useContainer()
  const cards = p.cards
  useEffect(() => {
    if (!cards) return
    const missing = cards.filter((x) => x.poster == null).map((x) => x.key)
    if (missing.length > 0) c.prefetch.needPosters(missing)
  }, [c, cards])
  return (
    <section className={css.row}>
      <header className={css.rowHead}>
        <h2 className={css.rowTitle}>{p.title}</h2>
        {p.onMore ? (
          <button className={css.rowMore} onClick={p.onMore}>
            {t('see_all')}
            <PhoneIcon name="chevron" size={18} />
          </button>
        ) : null}
      </header>
      <div className={css.rowTrack}>{p.children}</div>
    </section>
  )
}

/** Posters in a grid that fills the width, three or more across (search results, My List, See all). */
export function Grid(p: { cards: readonly Card[]; onEnd?: () => void }): JSX.Element {
  const onEnd = p.onEnd
  const c = useContainer()
  const cards = p.cards
  useEffect(() => {
    const missing = cards.filter((x) => x.poster == null).map((x) => x.key)
    if (missing.length > 0) c.prefetch.needPosters(missing)
  }, [c, cards])
  return (
    <div className={css.grid}>
      {p.cards.map((card) => (
        <Poster key={card.key} card={card} width="100%" />
      ))}
      {onEnd ? <EndSensor onEnd={onEnd} /> : null}
    </div>
  )
}

/** Tells when the end of a list comes on screen: time to load the next page. */
function EndSensor(p: { onEnd: () => void }): JSX.Element {
  const el = useRef<HTMLDivElement | null>(null)
  const onEnd = useLatest(p.onEnd)
  useEffect(() => {
    const at = el.current
    if (!at || typeof IntersectionObserver === 'undefined') return
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) onEnd.current()
    }, { rootMargin: '600px' })
    seen.observe(at)
    return () => seen.disconnect()
  }, [onEnd])
  return <div className={css.endSensor} ref={el} />
}

/**
 * The top of a page that opens over the tabs: back, and its title. [over]: drawn over the page's picture,
 * transparent until the page scrolls.
 */
export function PageBar(p: { title?: string; over?: boolean; right?: ReactNode }): JSX.Element {
  const nav = useNav()
  return (
    <header className={css.pageBar + (p.over ? ' ' + css.pageBarOver : '')}>
      <button className={css.barButton} onClick={() => nav.back()} aria-label={t('back')}>
        <PhoneIcon name="back" />
      </button>
      {p.title ? <h1 className={css.pageTitle}>{p.title}</h1> : <span className={css.pageTitleSpace} />}
      {p.right ?? null}
    </header>
  )
}

/**
 * A page's or tab's scrolling area, with room for the phone's own edges and, on a tab, for the tab bar.
 * [toTop]: when it grows (the tab tapped again), back to the top.
 */
export function Scroller(p: { children: ReactNode; className?: string; tabs?: boolean; toTop?: number; onScroll?: (top: number) => void }): JSX.Element {
  const el = useRef<HTMLDivElement | null>(null)
  const onScroll = p.onScroll
  const toTop = p.toTop ?? 0
  useEffect(() => {
    if (toTop > 0) el.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [toTop])
  return (
    <div ref={el} className={css.scroller + (p.tabs ? ' ' + css.scrollerTabs : '') + (p.className ? ' ' + p.className : '')} onScroll={onScroll ? (e) => onScroll((e.target as HTMLElement).scrollTop) : undefined}>
      {p.children}
    </div>
  )
}

/** A big button: Play, and the like. [kind] 'main' is white, as the TV app's focused button. */
export function Button(p: { label: string; icon?: SymName; kind?: 'main' | 'plain'; onTap: () => void; wide?: boolean }): JSX.Element {
  return (
    <button className={css.button + ' ' + (p.kind === 'main' ? css.buttonMain : css.buttonPlain) + (p.wide ? ' ' + css.buttonWide : '')} onClick={p.onTap}>
      {p.icon ? <Icon sym={p.icon} size={22} /> : null}
      <span>{p.label}</span>
    </button>
  )
}

/** A round button with only an icon and a short word under it (My List, Like, Trailer). */
export function IconButton(p: { icon: SymName; label: string; on?: boolean; onTap: () => void }): JSX.Element {
  return (
    <button className={css.iconButton} onClick={p.onTap} aria-pressed={p.on}>
      <Icon sym={p.icon} size={26} filled={p.on} />
      <span className={css.iconLabel}>{p.label}</span>
    </button>
  )
}

/** A choice among a few: the chips at the top of Home, a season. */
export function Chip(p: { label: string; on?: boolean; onTap: () => void }): JSX.Element {
  return (
    <button className={css.chip + (p.on ? ' ' + css.chipOn : '')} onClick={p.onTap}>
      {p.label}
    </button>
  )
}

/** Shown while a page's data comes in. */
export function Loading(): JSX.Element {
  return <div className={css.loading} aria-label={t('loading')} />
}

/** A quiet line in the middle of an empty page ("Nothing found for …"). */
export function Empty(p: { text: string }): JSX.Element {
  return <p className={css.empty}>{p.text}</p>
}
