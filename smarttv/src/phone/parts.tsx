import { Children, memo, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { soonWord, today } from '../data/EpisodeDates'
import type { Card } from '../data/Catalog'
import type { SymName } from '../gen/icons'
import { useFlow, useFlowEntry, useLatest } from '../kit/hooks'
import type { Team } from '../data/sport/Model'
import { SportTile } from '../data/sport/SportTile'
import { ClubsHeader } from '../ui/AlertCard'
import { useContainer } from '../ui/Components'
import { Ink } from '../ui/Theme'
import { useTint } from '../ui/HeroArt'
import { Avatar } from '../ui/Profiles'
import { DrawableIcon, SymIcon } from '../ui/Sym'
import { Texts, t } from '../ui/Texts'
import { haptic } from '../platform/phone'
import { dragArea } from './gestures'
import { NavContext, useNav } from './nav'
import { useRowSwipe } from './rowSwipe'
import { episodeSheet, titleMenu } from './heldTitle'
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
  play: 'M8 5v14l11-7z',
  pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
  rewind: 'M11 18V6l-8.5 6 8.5 6zm.5-6 8.5 6V6l-8.5 6z',
  forward: 'M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z',
  fullscreen: 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
  fullscreenExit: 'M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z',
  smallWindow: 'M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z',
  logout: 'M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z',
  devices: 'M4 6h18V4H4c-1.1 0-2 .9-2 2v11H0v3h14v-3H4V6zm19 2h-6c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h6c.55 0 1-.45 1-1V9c0-.55-.45-1-1-1zm-1 9h-4v-7h4v7z',
  globe: 'M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zm6.93 6h-2.95c-.32-1.25-.78-2.45-1.38-3.56 1.84.63 3.37 1.91 4.33 3.56zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2s.06 1.34.14 2H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56-1.84-.63-3.37-1.9-4.33-3.56zm2.95-8H5.08c.96-1.66 2.49-2.93 4.33-3.56C8.81 5.55 8.35 6.75 8.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66c-.09-.66-.16-1.32-.16-2s.07-1.35.16-2h4.68c.09.65.16 1.32.16 2s-.07 1.34-.16 2zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95c-.96 1.65-2.49 2.93-4.33 3.56zM16.36 14c.08-.66.14-1.32.14-2s-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38z',
  download: 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',
  downloaded: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z',
  warning: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z',
  offline: 'M19.35 10.04C18.67 6.59 15.64 4 12 4c-1.48 0-2.85.43-4.01 1.17l1.46 1.46C10.21 6.23 11.08 6 12 6c3.04 0 5.5 2.46 5.5 5.5v.5H19c1.66 0 3 1.34 3 3 0 1.13-.64 2.11-1.56 2.62l1.45 1.45C23.16 18.16 24 16.68 24 15c0-2.64-2.05-4.78-4.65-4.96zM3 5.27l2.75 2.74C2.56 8.15 0 10.77 0 14c0 3.31 2.69 6 6 6h11.73l2 2L21 20.73 4.27 4 3 5.27zM7.73 10l8 8H6c-2.21 0-4-1.79-4-4s1.79-4 4-4h1.73z',
  more: 'M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
  grip: 'M20 9H4v2h16V9zM4 15h16v-2H4v2z',
  down: 'M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z',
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

/** One that is not here yet fades in when it is; one that is, is there at once. */
const fadesIn = (img: HTMLImageElement | null) => {
  if (img !== null && !img.complete) img.setAttribute('data-loads', '')
}

/**
 * A picture that loads when it comes near the screen. When it does not load: [instead], or else its place stays
 * empty.
 */
export function Picture(p: { src: string | null | undefined; className?: string; alt?: string; instead?: string | null; onMissing?: () => void }): JSX.Element | null {
  const [missing, setMissing] = useState<string | null>(null)
  const src = missing !== null && missing === p.src && p.instead ? p.instead : p.src
  if (!src) return null
  return (
    <img
      key={src}
      className={css.picture + (p.className ? ' ' + p.className : '')}
      src={src}
      alt={p.alt ?? ''}
      loading="lazy"
      decoding="async"
      draggable={false}
      ref={fadesIn}
      onLoad={(e) => (e.target as HTMLImageElement).removeAttribute('data-loads')}
      onError={(e) => {
        ;(e.target as HTMLImageElement).style.visibility = 'hidden'
        if (src !== p.src) return
        setMissing(src)
        p.onMissing?.()
      }}
    />
  )
}

/** A thin bar of how far a film or episode was watched; [value] 0..1. */
export function Progress(p: { value: number; className?: string; /** Along the bottom edge of a picture. */ edge?: boolean }): JSX.Element {
  return (
    <div className={css.progress + (p.edge ? ' ' + css.progressEdge : '') + (p.className ? ' ' + p.className : '')}>
      <div className={css.progressDone + (p.value > 0 ? ' ' + css.progressBegun : '')} style={{ width: Math.max(0, Math.min(1, p.value)) * 100 + '%' }} />
    </div>
  )
}

/** A hairline of see-through white just inside a picture, so a dark one stands out from the page (the TV's TileEdge). */
export function Edge(): JSX.Element {
  return <span className={css.edge} />
}

/** The poster a title has, or the one found for it since its row was built (Prefetch.needPosters). */
function usePoster(card: Card): string | null {
  // Only its own: a poster found for another title draws nothing here again.
  const found = useFlowEntry(useContainer().prefetch.posters, card.key)
  return firstPicture(card.poster, found)
}

/** A film's or series' poster; a tap opens its page, holding it its menu. [width]: a CSS length, the row's poster width by default. */
export const Poster = memo(function Poster(p: { card: Card; width?: string; word?: string | null; onTap?: () => void }): JSX.Element {
  const nav = useNav()
  const poster = usePoster(p.card)
  const hold = useHold(() => titleMenu.open(p.card))
  return (
    <button
      className={css.poster}
      style={p.width ? { width: p.width } : undefined}
      data-key={p.card.key}
      aria-label={p.card.title}
      {...hold}
      onClick={p.onTap ?? ((e) => nav.openTitle(p.card.key, e.currentTarget))}
    >
      {poster ? <Picture src={poster} className={css.posterImage} /> : <span className={css.posterTitle}>{p.card.title}</span>}
      <Edge />
      {p.word ? <span className={css.posterWord}>{p.word}</span> : null}
      {p.card.progress != null && p.card.progress > 0 ? <Progress value={p.card.progress} edge /> : null}
    </button>
  )
})

/**
 * A wide tile (Continue watching): the episode's still or the title's backdrop, how far it got, and what it is.
 * Holding it opens its menu; [row] 'continue' shows that there is one. An episode still to come tells when, first.
 */
export function WideTile(p: { card: Card; onTap: (tile: HTMLElement) => void; row?: string }): JSX.Element {
  const card = p.card
  const menu = () => titleMenu.open(card, p.row)
  const hold = useHold(menu)
  const soon = card.soon
  const image = firstPicture(card.wideImage, card.backdrop, card.poster)
  return (
    <div className={css.wideBox} data-tile={card.key}>
      <button className={css.wide + (p.row ? ' ' + css.wideMenu : '')} data-key={card.key} {...hold} onClick={(e) => (soon ? episodeSheet.open(card, soon) : p.onTap(e.currentTarget))}>
        <div className={css.wideImage}>
          <Picture src={image} instead={firstPicture(card.backdrop, card.poster)} />
          {/* Not to be watched yet: the picture steps back, as on the TV. */}
          {soon ? <span className={css.wideShade} /> : null}
          {soon ? <span className={css.wideSoon}>{soonWord(soon, today())}</span> : null}
          <Edge />
          {card.progress != null ? <Progress value={card.progress} edge /> : null}
        </div>
        <span className={css.wideTitle}>{card.title}</span>
        {card.label ? <span className={css.wideLabel}>{card.label}</span> : null}
      </button>
      {p.row ? (
        <button className={css.wideMore} onClick={menu} aria-label={t('more_info') + ' · ' + card.title} data-testid="tile-more">
          <PhoneIcon name="more" size={20} />
        </button>
      ) : null}
    </div>
  )
}

/** A Top 10 place: its number beside the poster. */
export function RankedPoster(p: { card: Card; rank: number }): JSX.Element {
  return (
    <div className={css.ranked}>
      <span className={css.rank + (p.rank >= 10 ? ' ' + css.rankTwo : '')}>{p.rank}</span>
      <Poster card={p.card} />
    </div>
  )
}

/** So many tiles fill a row on any phone, also sideways; the rest are made once a finger is on it. */
const FIRST_TILES = 12

/**
 * A row: its title, "See all" when it has more, and its tiles side by side, moved with a finger (rowSwipe.ts). Tiles
 * without a poster are looked up right away (Prefetch.needPosters), as on the TV.
 */
export function Row(p: { title: string; cards?: readonly Card[]; onMore?: (() => void) | null; /** The way to the rest says this instead of "See all": the episode calendar. */ calendar?: boolean; /** The tile the row lies at first. */ start?: number; children: ReactNode }): JSX.Element {
  const c = useContainer()
  const cards = p.cards
  useEffect(() => {
    if (!cards) return
    const missing = cards.filter((x) => x.poster == null).map((x) => x.key)
    if (missing.length > 0) c.prefetch.needPosters(missing)
  }, [c, cards])
  const [touched, setTouched] = useState(false)
  const view = useRef<HTMLDivElement>(null)
  useRowSwipe(view, () => setTouched(true), p.start)
  const tiles = Children.toArray(p.children)
  return (
    <section className={css.row + (cards ? ' ' + css.rowFar : '')}>
      <header className={css.rowHead}>
        <h2 className={css.rowTitle}>{p.title}</h2>
        {p.onMore ? (
          <button className={css.rowMore} onClick={p.onMore} aria-label={p.calendar ? t('episode_calendar') : undefined}>
            {p.calendar ? <Icon sym="Calendar" size={22} /> : t('see_all')}
            <PhoneIcon name="chevron" size={18} />
          </button>
        ) : null}
      </header>
      <div ref={view} className={css.rowView} data-row>
        <div className={css.rowTrack}>{touched ? tiles : tiles.slice(0, FIRST_TILES + (p.start ?? 0))}</div>
      </div>
    </section>
  )
}

/** Posters in a grid that fills the width, three or more across (search results, My List, See all). [words]: said on each. */
export function Grid(p: { cards: readonly Card[]; words?: ReadonlyArray<string | null>; onEnd?: () => void }): JSX.Element {
  const onEnd = p.onEnd
  const c = useContainer()
  const cards = p.cards
  useEffect(() => {
    const missing = cards.filter((x) => x.poster == null).map((x) => x.key)
    if (missing.length > 0) c.prefetch.needPosters(missing)
  }, [c, cards])
  return (
    <div className={css.grid}>
      {p.cards.map((card, i) => (
        <Poster key={card.key} card={card} width="100%" word={p.words?.[i]} />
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
 * The whole page [el] is on takes the colour of [picture], kept dark: as the TV's pages and by the same rule
 * (ui/HeroArt.tsx, useTint). [under]: its film plays small at the top and runs into the page, so that has it too.
 */
function usePageColour(el: { readonly current: HTMLElement | null }, picture: string | null, under: boolean): void {
  const colour = useTint(picture, Ink.Bg)
  useLayoutEffect(() => {
    el.current?.closest<HTMLElement>('[data-page]')?.style.setProperty('--phone-page', colour)
  }, [el, colour, under])
  useLayoutEffect(() => {
    if (!under) return
    const root = document.documentElement.style
    root.setProperty('--phone-under', colour)
    return () => void root.removeProperty('--phone-under')
  }, [colour, under])
}

/** [colour] (a league's, a club's) as the colour of a whole page or sheet: dark enough to read on. */
export const toneOf = (colour: string): string => `color-mix(in srgb, ${colour} 40%, ${Ink.Bg})`

/** The page it is on takes [colour]; [glow]: brighter at the top, running out into it. For a page without a picture to take it from. */
export function PageTone(p: { colour: string; glow?: string }): JSX.Element {
  const el = useRef<HTMLSpanElement | null>(null)
  useLayoutEffect(() => {
    el.current?.closest<HTMLElement>('[data-page]')?.style.setProperty('--phone-page', p.colour)
  }, [p.colour])
  return <span ref={el} className={css.pageGlow} style={p.glow ? { background: `linear-gradient(${p.glow}, color-mix(in srgb, ${p.glow} 0%, transparent))` } : undefined} aria-hidden />
}

/** A picture's own colours behind the top of a page. */
export function Tint(p: { src: string }): JSX.Element {
  return <img className={css.pictureTint} src={p.src} alt="" aria-hidden />
}

/** The top of a page that opens over the tabs: back, [icon] and its title. [clear]: over the page's own picture, nothing behind it yet. */
export function PageBar(p: { title?: string; icon?: ReactNode; clear?: boolean; right?: ReactNode }): JSX.Element {
  const nav = useNav()
  return (
    <header className={css.pageBar + (p.clear ? ' ' + css.pageBarClear : '')}>
      <button className={css.barButton} onClick={() => nav.back()} aria-label={t('back')} data-back>
        <PhoneIcon name="back" />
      </button>
      {p.icon ?? null}
      {p.title ? <h1 className={css.pageTitle}>{p.title}</h1> : <span className={css.pageTitleSpace} />}
      {p.right ?? null}
    </header>
  )
}

/**
 * The top of a page that starts with a picture (a title, a programme), up to the phone's own edge, the way out
 * over it. The page goes over the picture, which moves slower, fades and is gone; then the bar takes over the
 * name (its logo when there is one). [tint]: the picture whose colours lie behind the page. [picture]: null
 * leaves it out: its film plays small at the top, with a way out of its own.
 */
export function PictureTop(p: { title: string; logo?: string | null; picture: ReactNode | null; tint?: string | null; testId?: string }): JSX.Element {
  const nav = useNav()
  const bar = useRef<HTMLElement | null>(null)
  const pic = useRef<HTMLDivElement | null>(null)
  const moves = useRef<HTMLDivElement | null>(null)
  const [solid, setSolid] = useState(false)
  const shown = p.picture != null
  usePageColour(bar, p.tint ?? null, !shown)
  useEffect(() => {
    const scroller = bar.current?.closest<HTMLElement>('[data-scroller]')
    if (!scroller) return
    const check = () => {
      const h = pic.current?.offsetHeight ?? 0
      const b = bar.current?.offsetHeight ?? 0
      const at = scroller.scrollTop
      // The name lies over the lower part of the picture: the bar takes it over as it goes under.
      setSolid(!shown || at > h - b - 24)
      const el = moves.current
      if (el === null || h === 0 || at > h * 1.2) return
      // Pulled down past the top, it grows with the finger.
      el.style.transform = at < 0 ? `translateY(${at}px) scale(${1 - at / h})` : `translateY(${at * 0.35}px)`
      el.style.opacity = String(Math.max(0, Math.min(1, 1.15 - at / (h * 0.75))))
    }
    check()
    scroller.addEventListener('scroll', check, { passive: true })
    return () => scroller.removeEventListener('scroll', check)
  }, [shown])
  if (!shown) return <span ref={bar as never} className={css.pictureTopNone} />
  return (
    <>
      <header ref={bar} className={css.pageBar + ' ' + css.pageBarOver + (solid ? ' ' + css.pageBarSolid : '')}>
        <button className={css.barButton} onClick={() => nav.back()} aria-label={t('back')} data-back>
          <PhoneIcon name="back" />
        </button>
        {/* The title's logo when it has one, as on its page; its name otherwise. */}
        <h1 className={css.pageTitle + ' ' + css.pageTitleFade} aria-hidden={!solid}>
          {p.logo ? <img className={css.pageLogo} src={p.logo} alt={p.title} /> : p.title}
        </h1>
      </header>
      <div ref={pic} className={css.pictureTop} data-testid={p.testId}>
        {p.tint ? <img className={css.pictureTint} src={p.tint} alt="" aria-hidden /> : null}
        <div ref={moves} className={css.pictureMoves}>{p.picture}</div>
      </div>
    </>
  )
}

/** What PictureTop shows of a title, standing still: under the small player (Player.tsx). */
export function TopPicture(p: { src: string }): JSX.Element {
  return (
    <div className={css.pictureTop}>
      <Tint src={p.src} />
      <div className={css.pictureMoves}>
        <img className={css.picture} src={p.src} alt="" draggable={false} />
      </div>
    </div>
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
    <div ref={el} data-scroller className={css.scroller + (p.tabs ? ' ' + css.scrollerTabs : '') + (p.className ? ' ' + p.className : '')} onScroll={onScroll ? (e) => onScroll((e.target as HTMLElement).scrollTop) : undefined}>
      {p.children}
    </div>
  )
}

/** A big button: Play, and the like. [kind] 'main' is white, as the TV app's focused button; 'accent' closes a sheet. */
export function Button(p: { label: string; icon?: SymName; kind?: 'main' | 'plain' | 'accent'; onTap: () => void; wide?: boolean }): JSX.Element {
  return (
    <button className={css.button + ' ' + (p.kind === 'main' ? css.buttonMain : p.kind === 'accent' ? css.buttonAccent : css.buttonPlain) + (p.wide ? ' ' + css.buttonWide : '')} onClick={p.onTap}>
      {p.icon ? <Icon sym={p.icon} size={22} /> : null}
      <span>{p.label}</span>
    </button>
  )
}

/** A round button with only an icon and a short word under it (My List, Like, Trailer). */
export function IconButton(p: { icon: SymName; label: string; on?: boolean; onTap: () => void }): JSX.Element {
  return (
    <button
      className={css.iconButton}
      onClick={(e) => {
        if (p.on !== undefined) {
          haptic('tick')
          // Its sign jumps, only when tapped: not when the page opens with it on.
          e.currentTarget.setAttribute('data-tapped', '')
        }
        p.onTap()
      }}
      aria-pressed={p.on}
    >
      <Icon sym={p.icon} size={26} filled={p.on} />
      <span className={css.iconLabel}>{p.label}</span>
    </button>
  )
}

/** A word in the top line of a tab (Movies, Series): brighter, on a soft pill, when chosen. */
export function TopTab(p: { label: string; on?: boolean; onTap: () => void }): JSX.Element {
  return (
    <button className={css.topTab + (p.on ? ' ' + css.topTabOn : '')} onClick={p.onTap} aria-pressed={p.on ?? false}>
      {p.label}
    </button>
  )
}

/** A choice among a few: a season, a filter. [opens]: it has a sheet with choices of its own. */
export function Chip(p: { label: string; on?: boolean; opens?: boolean; onTap: () => void; testId?: string }): JSX.Element {
  return (
    <button
      className={css.chip + (p.on ? ' ' + css.chipOn : '') + (p.opens ? ' ' + css.chipOpens : '')}
      aria-pressed={p.opens ? undefined : (p.on ?? false)}
      aria-haspopup={p.opens ? 'dialog' : undefined}
      onClick={p.onTap}
      data-testid={p.testId}
    >
      {p.label}
      {p.opens ? <PhoneIcon name="chevron" size={16} style={{ transform: 'rotate(90deg)' }} /> : null}
    </button>
  )
}

/** Shown while a page's data comes in. */
export function Loading(): JSX.Element {
  return <div className={css.loading} aria-label={t('loading')} />
}

/** A quiet line in the middle of an empty page ("Nothing found for …"). */
export function Empty(p: { text: string; icon?: SymName; phoneIcon?: keyof typeof PHONE_ICONS }): JSX.Element {
  return (
    <>
      {p.icon || p.phoneIcon ? (
        <span className={css.emptyIcon}>
          {p.icon ? <Icon sym={p.icon} size={44} /> : <PhoneIcon name={p.phoneIcon!} size={44} />}
        </span>
      ) : null}
      <p className={css.empty}>{p.text}</p>
    </>
  )
}

/** The round ✕ before the chips while one is chosen: back to everything (as Netflix's phone app). */
export function ClearChip(p: { onTap: () => void; label?: string }): JSX.Element {
  return (
    <button className={css.clearChip} onClick={p.onTap} aria-label={p.label ?? t('everything')}>
      <PhoneIcon name="close" size={18} />
    </button>
  )
}

interface SheetProps {
  title: string
  /** What it is about, up to the edges of the sheet, with the title over its foot: a film's picture, a sport's design. */
  picture?: ReactNode
  /** In place of the title: both clubs on their own colours (ClubsTop). */
  head?: ReactNode
  /** How far what it is about is, 0 to 1 and in words. */
  progress?: { value: number; label: string } | null
  /** Its colour; else that of the page it opens over. */
  tone?: string | null
  subtitle?: string | null
  /** A word beside the title that does something: back to "any year". */
  action?: { label: string; onTap: () => void } | null
  /** Stays in sight at the bottom while the lines scroll: the button that closes it. */
  foot?: ReactNode
  onClose: () => void
  children: ReactNode
  testId?: string
}

/**
 * A sheet from the bottom of the screen over everything (a tile's menu, which channel): its title, a line
 * under it, and its lines. A tap beside it, or the phone's Back, closes it.
 */
export function Sheet(p: SheetProps): JSX.Element {
  useBack(p.onClose)
  // Over everything on the page, the bar at the bottom too: inside the page it would be under it.
  const over = document.querySelector('.phone-screens')
  return over ? createPortal(<SheetView {...p} />, over) : <SheetView {...p} />
}

/**
 * A sheet as it looks, without taking the phone's Back: for one whose Back is handled elsewhere (the
 * player's options: Back there is the player's own, which closes them).
 */
export function SheetView(p: SheetProps): JSX.Element {
  const el = useRef<HTMLDivElement>(null)
  useSlideOut(el)
  useEffect(() => (el.current ? dragArea(el.current) : undefined), [])
  const tone = p.tone ?? null
  useLayoutEffect(() => {
    const own = tone ?? toneUnder(el.current!)
    if (own !== null) el.current!.style.setProperty('--sheet', `color-mix(in srgb, ${own} 78%, #3a3a8c)`)
  }, [tone])
  const picture = p.picture ?? null
  return (
    <div ref={el} className={css.sheetBackdrop} onClick={p.onClose}>
      <div className={css.sheet} data-sheet role="dialog" aria-label={p.title} onClick={(e) => e.stopPropagation()} data-testid={p.testId}>
        <div className={css.sheetGrip + (picture !== null || p.head ? ' ' + css.sheetGripOver : '')} />
        {picture !== null && !p.head ? <div className={css.sheetPicture} data-testid="sheet-picture">{picture}</div> : null}
        {p.head ?? (
          <div className={picture !== null ? css.sheetOverPicture : undefined}>
            <div className={css.sheetHead}>
              <h2 className={css.sheetTitle}>{p.title}</h2>
              {p.action ? (
                <button className={css.sheetAction} onClick={p.action.onTap}>
                  {p.action.label}
                </button>
              ) : null}
            </div>
            {p.subtitle ? <p className={css.sheetSubtitle}>{p.subtitle}</p> : null}
            {p.progress ? (
              <div className={css.sheetProgress}>
                <Progress value={p.progress.value} className={css.sheetTrack} />
                <span>{p.progress.label}</span>
              </div>
            ) : null}
          </div>
        )}
        <div className={css.sheetLines}>{p.children}</div>
        {p.foot ? <div className={css.sheetFoot}>{p.foot}</div> : null}
      </div>
    </div>
  )
}

/** The colour of the page a sheet opens over: a title's own, a league's. Null for a page in the app's own colour. */
function toneUnder(sheet: HTMLElement): string | null {
  const pages = document.querySelectorAll<HTMLElement>('[data-page]')
  const at: Element | undefined = sheet.closest('.phone-player') !== null ? document.documentElement : pages[pages.length - 1]
  const own = (at as HTMLElement | undefined)?.style.getPropertyValue(at === document.documentElement ? '--phone-under' : '--phone-page').trim()
  return own && own.toLowerCase() !== Ink.Bg.toLowerCase() ? own : null
}

/** What is drawn for the TV, in its pixels (two to a dp), at the phone's size. Fills its box. */
export function FromTv(p: { children: ReactNode }): JSX.Element {
  return <div className={css.fromTv}>{p.children}</div>
}

/** The top of a sheet about a match, as the TV's panels have it: both clubs on their own colours. */
export function ClubsTop(p: { one: Team; two: Team; large: string; line: string | null }): JSX.Element {
  return (
    <div className={css.clubsTop}>
      <ClubsHeader one={p.one} two={p.two} large={p.large} line={p.line} />
    </div>
  )
}

/** The colour of a sheet or page about a match: that of the home side. */
export const clubsTone = (one: Team | null, two: Team | null): string => toneOf(SportTile.colours(one, two)[0])

/** One of [SheetButtons]; [on]: what it switches is on. Without [on] it goes somewhere. */
export interface SheetButton {
  readonly icon: SymName
  readonly label: string
  readonly on?: boolean
  readonly onTap: () => void
}

/** What is done most with something, side by side at the top of its sheet: the icon over its word. */
export function SheetButtons(p: { buttons: readonly SheetButton[]; testId?: string }): JSX.Element {
  return (
    <div className={css.sheetButtons}>
      {p.buttons.map((b) => (
        <button
          key={b.icon}
          className={css.sheetButton + (b.on ? ' ' + css.sheetButtonOn : '')}
          aria-pressed={b.on}
          onClick={(e) => {
            if (b.on !== undefined) {
              haptic('tick')
              e.currentTarget.setAttribute('data-tapped', '')
            }
            b.onTap()
          }}
          data-testid={p.testId}
        >
          <Icon sym={b.icon} size={24} filled={b.on === true} />
          <span className={css.sheetButtonLabel}>{b.label}</span>
        </button>
      ))}
    </div>
  )
}

const SHEET_OUT_MS = 220

/**
 * A sheet slides down as it closes, whoever closed it: React takes the sheet itself away at once, so a copy that
 * can't be tapped goes out in its place.
 */
function useSlideOut(ref: { readonly current: HTMLElement | null }): void {
  useLayoutEffect(() => {
    const el = ref.current
    return () => {
      const parent = el?.parentElement
      const scrolled = el?.querySelector('[data-sheet]')?.scrollTop ?? 0
      if (!el || !parent) return
      const copy = el.cloneNode(true) as HTMLElement
      const sheet = copy.querySelector('[data-sheet]')
      copy.classList.add(css.sheetOut)
      copy.setAttribute('aria-hidden', 'true')
      // No sheet any more, for the gestures and whoever looks for one.
      sheet?.removeAttribute('data-sheet')
      sheet?.removeAttribute('role')
      copy.querySelectorAll('[data-testid]').forEach((it) => it.removeAttribute('data-testid'))
      parent.appendChild(copy)
      if (sheet) sheet.scrollTop = scrolled
      setTimeout(() => copy.remove(), SHEET_OUT_MS)
    }
  }, [ref])
}

/** A heading between the lines of a sheet (Subtitles, Audio, Speed). */
export function SheetSection(p: { title: string }): JSX.Element {
  return <h3 className={css.sheetSection}>{p.title}</h3>
}

/** A line to choose, one or several: how many titles it gives, and a tick when it is on. */
export function PickLine(p: { label: string; count?: number | null; /** null: a line that never gets a tick. */ on: boolean | null; onTap: () => void; testId?: string }): JSX.Element {
  return (
    <button className={css.sheetLine + ' ' + css.pickLine + (p.on ? ' ' + css.pickOn : '')} onClick={p.onTap} aria-pressed={p.on ?? undefined} data-testid={p.testId}>
      <span className={css.sheetLabel}>{p.label}</span>
      {p.count != null ? <span className={css.pickCount}>{p.count.toLocaleString(Texts.language)}</span> : null}
      {p.on === null ? null : <span className={css.pickTick}>{p.on ? <Icon sym="Check" size={20} /> : null}</span>}
    </button>
  )
}

/** A line of a sheet: an icon and what it does; [on]: a switch that is on (a tick), null for one that goes somewhere. */
export function SheetLine(p: { icon?: SymName; /** In place of [icon]: a picture of its own. */ leading?: ReactNode; label: string; detail?: string | null; on?: boolean | null; onTap: () => void; testId?: string }): JSX.Element {
  return (
    <button className={css.sheetLine} onClick={p.onTap} aria-pressed={p.on ?? undefined} data-testid={p.testId}>
      {p.leading ?? (p.icon ? <Icon sym={p.icon} size={22} filled={p.on === true} /> : null)}
      <span className={css.sheetLabel}>
        {p.label}
        {p.detail ? <span className={css.sheetDetail}>{p.detail}</span> : null}
      </span>
      {p.on === true ? <Icon sym="Check" size={20} /> : p.on == null ? <PhoneIcon name="chevron" size={20} style={{ opacity: 0.5 }} /> : null}
    </button>
  )
}

/**
 * The phone's Back while [onBack] is there (PhoneNav.overlay): Back (the gesture, Android's button) closes a
 * sheet rather than the page under it.
 */
function useBack(onBack: () => void): void {
  const latest = useLatest(onBack)
  // While logging in there are no pages yet, only the sheet.
  const overlay = useContext(NavContext)?.overlay ?? alone
  useEffect(() => overlay(() => latest.current()), [overlay, latest])
}

/** PhoneNav.overlay without pages under it (logging in): without its own entry, Back would leave the app. */
function alone(onBack: () => void): () => void {
  const popped = () => {
    window.removeEventListener('popstate', popped)
    there = false
    onBack()
  }
  let there = true
  window.history.pushState({ phone: true }, '')
  window.addEventListener('popstate', popped)
  return () => {
    if (!there) return // Back closed it: its entry is gone already
    window.removeEventListener('popstate', popped)
    window.history.back()
  }
}

const ENDS_HOLD = ['touchend', 'touchcancel', 'pointerup', 'pointercancel', 'blur'] as const

/**
 * Holding a finger on something for half a second ([onHold]: its menu, as holding OK on the TV). The tap that
 * ends the hold does nothing else; moving the finger (scrolling) is no hold.
 */
export function useHold(onHold: () => void): {
  onPointerDown: (e: PointerEvent) => void
  onPointerMove: (e: PointerEvent) => void
  onPointerUp: () => void
  onPointerCancel: () => void
  onClickCapture: (e: MouseEvent) => void
  onContextMenu: (e: MouseEvent) => void
} {
  const latest = useLatest(onHold)
  const st = useRef<{ timer: ReturnType<typeof setTimeout> | null; x: number; y: number; held: boolean }>({ timer: null, x: 0, y: 0, held: false })
  const stop = () => {
    if (st.current.timer != null) clearTimeout(st.current.timer)
    st.current.timer = null
  }
  // The page may move or make its rows again under the finger; the tile then never hears it lift, and its menu
  // would open by itself. So the page moving, the finger lifting anywhere, or the tile going ends it too.
  const down = useRef<(() => void) | null>(null)
  useEffect(() => () => down.current?.(), [])
  const watch = (tile: Element) => {
    const top = tile.getBoundingClientRect()
    // Only the tile itself moving counts: the big picture on top goes round by itself.
    const scrolled = () => {
      const now = tile.getBoundingClientRect()
      if (Math.abs(now.top - top.top) > 10 || Math.abs(now.left - top.left) > 10) off()
    }
    const off = (e?: Event) => {
      // A button losing the focus to this one is no end; the app itself going away is.
      if (e?.type === 'blur' && e.target !== window) return
      window.removeEventListener('scroll', scrolled, true)
      stop()
      down.current = null
      for (const name of ENDS_HOLD) window.removeEventListener(name, off, true)
    }
    down.current?.()
    down.current = off
    window.addEventListener('scroll', scrolled, true)
    for (const name of ENDS_HOLD) window.addEventListener(name, off, true)
  }
  return {
    onPointerDown: (e) => {
      watch(e.currentTarget as Element)
      stop()
      st.current.held = false
      st.current.x = e.clientX
      st.current.y = e.clientY
      const tile = e.currentTarget as Element
      st.current.timer = setTimeout(() => {
        st.current.timer = null
        // Its row is being moved, however little yet.
        if (tile.closest('[data-drags]') !== null) return
        st.current.held = true
        haptic('press')
        latest.current()
      }, 500)
    },
    onPointerMove: (e) => {
      if (Math.abs(e.clientX - st.current.x) > 10 || Math.abs(e.clientY - st.current.y) > 10) stop()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onClickCapture: (e) => {
      if (st.current.held) {
        st.current.held = false
        e.preventDefault()
        e.stopPropagation()
      }
    },
    // Android's own long press (and a right click): the same menu, not the browser's.
    onContextMenu: (e) => {
      e.preventDefault()
      if (!st.current.held) {
        stop()
        st.current.held = true
        latest.current()
      }
    },
  }
}

/**
 * The top of a tab: the logo (or the tab's [title]), settings and who is watching; under it [children] (the
 * chips). Over the page's glow at first, solid once the page is [scrolled] under it.
 */
export function TabTop(p: { title?: string; scrolled: boolean; plain?: boolean; /** The notifications of Live TV, with a dot while there are new ones. */ bell?: boolean; children?: ReactNode }): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const me = useFlow(c.profiles.active)
  const unseen = useFlow(c.notices.unseen)
  return (
    <header className={css.tabTop + (p.scrolled ? ' ' + css.tabTopSolid : '')}>
      <div className={css.tabTopLine}>
        {p.title ? <h1 className={css.tabTitle}>{p.title}</h1> : <Logo size={26} />}
        {/* What the tab can narrow to (Movies, Series) as words on the same line: no row of their own. */}
        {p.children ? <div className={css.tabTopTabs} role="group">{p.children}</div> : <span className={css.tabTopSpace} />}
        {p.bell ? (
          <button className={css.tabTopButton} onClick={() => nav.open({ kind: 'notifications' })} aria-label={t('notifications')} data-testid="open-notifications">
            <Icon sym="Notifications" size={22} />
            {unseen > 0 ? <span className={css.unseen} /> : null}
          </button>
        ) : null}
        {p.plain ? null : (
          <button className={css.tabTopButton} onClick={() => nav.open({ kind: 'settings' })} aria-label={t('settings')}>
            <Icon sym="Settings" size={22} />
          </button>
        )}
        {me && !p.plain ? (
          <button className={css.tabTopButton} onClick={() => nav.open({ kind: 'profiles' })} aria-label={t('switch_profile')}>
            {/* Avatar counts in dp: 13 is 26 CSS pixels. */}
            <Avatar avatar={me.avatar} color={me.color} size={13} name={me.name} />
          </button>
        ) : null}
      </div>
    </header>
  )
}
