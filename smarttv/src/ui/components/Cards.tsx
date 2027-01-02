/**
 * ui/Components.kt, the tiles: PosterCard (with the wide look), the wide picture (KeyArt), the Top 10
 * numeral, WideCard (Continue watching) and ServiceCard.
 *
 * A tile renders once. Being selected changes only attributes: CSS makes the selected poster wide and
 * shows its wide picture, which the row fetched ahead and put in place without React ([warmWide]).
 */
import { memo, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { MutableStateFlow } from '../../kit/flow'
import { useFlowEntry, useLaunched } from '../../kit/hooks'
import type { FocusProps, FocusRequester } from '../../kit/focus/engine'
import { useFocusRequester } from '../../kit/focus/react'
import { Lines } from '../../kit/Lines'
import { DP } from '../../kit/stage'
import { Ahead, hurryPicture, queuePicture } from '../../kit/pictureQueue'
import { soonWord, today } from '../../data/EpisodeDates'
import { CardMenu } from '../CardMenu'
import { EpisodePanel } from '../EpisodePanel'
import { SymIcon } from '../Sym'
import { t } from '../Texts'
import { argb } from '../Theme'
import css from '../Components.module.css'
import own from './Cards.module.css'
import type { AppContainer } from '../../App'
import { Art, CORNER, sized, Tile, TileEdge, useContainer } from './Basics'
import type { Card, Service } from './types'

export const POSTER_W = 118
export const POSTER_H = 177
/** The selected tile in a poster row with the wide look: 16:9 at the posters' height. */
export const FOCUS_WIDE_W = 315

/** Counts tile renders, for the Gallery's test of "a step re-renders nothing" (window.__tileRenders). */
export const RenderCount = { renders: 0, rerenders: 0 }

function useRenderCount(): void {
  const seen = useMemo(() => ({ once: false }), [])
  RenderCount.renders++
  if (seen.once) RenderCount.rerenders++
  seen.once = true
}

/** Requesters for a tile: its own (for the card menu to give focus back) and the ones the row hands it. */
function withRequester(focus: FocusProps | undefined, me: FocusRequester): FocusProps {
  const r = focus?.requester
  const list: Array<FocusRequester | null | undefined> = [me]
  if (r) {
    if (Array.isArray(r)) list.push(...r)
    else list.push(r as FocusRequester)
  }
  return { ...focus, requester: list }
}

export interface PosterCardProps {
  card: Card
  onClick: () => void
  onFocus?: () => void
  badge?: boolean
  /** In a row the row draws one fixed ring ([framed]); in a grid the tile carries its own. */
  framed?: boolean
  /** The wide look: selected, the tile grows to [FOCUS_WIDE_W] and shows its key art instead of the poster. */
  wideOnFocus?: boolean
  /** Holding OK: this, or else the film/series menu ([CardMenu]), told the row it is in ([menuRow]). */
  onLongClick?: () => void
  menuRow?: string | null
  focus?: FocusProps
  /** In a grid with a ring host: the host draws the ring, the tile none. */
  hostedRing?: boolean
  /** Smaller than usual: on the search page (104 x 156 dp) five stand beside the filters; 'stats': 92 x 138 dp. */
  small?: boolean | 'stats'
  /** Said on the tile in place of that it is new: the language it is in. */
  word?: string | null
}

export const PosterCard = memo(function PosterCard(p: PosterCardProps): JSX.Element {
  return p.card.poster == null || p.card.poster.trim() === '' ? <PosterFound {...p} /> : <PosterTile {...p} poster={p.card.poster} />
})

/**
 * No poster from the provider and none from TMDB yet: asked for now, shown as soon as it comes in. Only
 * these tiles listen to the posters that arrive, so the others do not draw again for them.
 */
const NO_POSTERS = new MutableStateFlow<ReadonlyMap<string, string>>(new Map())

function PosterFound(p: PosterCardProps): JSX.Element {
  // The gallery and component tests draw tiles without an app behind them: no one to ask, nothing comes in.
  const prefetch = (useContainer() as AppContainer | undefined)?.prefetch
  const key = p.card.key
  useLaunched(() => prefetch?.needPosters([key]), [prefetch, key])
  const found = useFlowEntry(prefetch ? prefetch.posters : NO_POSTERS, key)
  return <PosterTile {...p} poster={found ?? null} />
}

const PosterTile = memo(function PosterTile(p: PosterCardProps & { poster: string | null }): JSX.Element {
  useRenderCount()
  const me = useFocusRequester()
  const card = p.card
  const poster = p.poster
  const wide = p.wideOnFocus === true
  const urls = wide ? wideArtUrls(card) : null
  const focus = useMemo(() => withRequester(p.focus, me), [p.focus, me])
  const ownRing = !p.framed && !p.hostedRing
  return (
    <Tile
      onClick={p.onClick}
      onFocus={p.onFocus}
      scale={1}
      ring={false}
      focusRing={ownRing ? CORNER : null}
      onLongClick={p.onLongClick ?? (() => CardMenu.open(card, p.menuRow ?? null, me))}
      focus={focus}
      className={css.poster + ' ' + own.poster + (wide ? ' ' + css.widens : '') + (p.small === 'stats' ? ' ' + css.statsPoster : p.small ? ' ' + css.smallPoster : '')}
      data={{ 'data-wide': urls ? '' : undefined, 'data-key': card.key }}
    >
      <Art url={poster} title={card.title} className={css.posterArt} />
      {wide ? <FilledWideArt card={card} /> : null}
      <TileEdge />
      {p.word ? <NewBadge word={p.word} /> : p.badge !== false && card.newBadge ? <NewBadge word={card.newBadge} /> : null}
    </Tile>
  )
})

function NewBadge(p: { word: string }): JSX.Element {
  return <span className={'text-labelSmall ' + css.newBadge}>{p.word}</span>
}

/**
 * The picture a wide tile shows: TMDB's key art (its backdrop with the title in it) when there is one;
 * otherwise a backdrop without text (another one than the big picture above the rows, when TMDB has two),
 * with the title logo laid on it. Null when the title has no wide picture at all.
 */
export function wideArtUrls(c: Card): [string, string | null] | null {
  if (c.keyArt && c.keyArt.trim() !== '') return [sized(c.keyArt, 'w780')!, null]
  // Not known yet, or TMDB has no key art (or does not know the title at all): another wide picture of it,
  // TMDB's or the provider's own, so a tile is never left empty.
  const pic = [c.altBackdrop, c.backdrop, c.wideImage].find((x) => x != null && x.trim() !== '')
  if (!pic) return null
  return [sized(pic, 'w780')!, c.logo && c.logo.trim() !== '' ? sized(c.logo, 'w300') : null]
}

const NO_FILLED = new MutableStateFlow<ReadonlyMap<string, Card>>(new Map())

/** The title as TMDB filled it in since its row was built (Kotlin's rememberFilled). */
function useFilled(card: Card): Card {
  const prefetch = (useContainer() as AppContainer | undefined)?.prefetch
  const f = useFlowEntry(prefetch ? prefetch.filled : NO_FILLED, card.key)
  const c = f ? (f.poster == null || f.poster.trim() === '' ? f.copy({ poster: card.poster }) : f) : card
  // Not known yet: asked at TMDB once (Prefetch), and shown here when it comes in.
  const unknown = c.keyArt == null
  useLaunched(() => {
    if (unknown) prefetch?.needArt(card.key, true)
  }, [prefetch, card.key, unknown])
  return c
}

/**
 * The wide picture of a poster tile with the wide look, from the title as TMDB filled it in (rememberWideArt
 * reads `wideArtUrls(rememberFilled(card))`). Key art that comes in for a tile that already shows a picture
 * is put in place as soon as it is in memory; the old picture stays until then ([warmWide]).
 */
function FilledWideArt(p: { card: Card }): JSX.Element | null {
  const urls = wideArtUrls(useFilled(p.card))
  const box = useRef<HTMLDivElement | null>(null)
  const pic = urls ? urls[0] : null
  useEffect(() => {
    const el = box.current
    const img = el ? el.querySelector('img[data-wide-src]') : null
    if (el && img && img.getAttribute('src')) warmWide(el)
  }, [pic])
  if (!urls) return null
  return <WideArt pic={urls[0]} logo={urls[1]} title={p.card.title} box={box} />
}

/**
 * The wide picture, waiting in the tile without a source: the row gives it one when the ring comes near
 * ([warmWide]), so only the tiles around the ring hold a decoded wide picture. Shown over the tile while
 * it is selected; fades in over 180 ms unless it was ready before.
 */
function WideArt(p: { pic: string; logo: string | null; title: string; box?: { current: HTMLDivElement | null } }): JSX.Element {
  return (
    <div className={css.wideArt} ref={p.box}>
      <img className={css.widePic} data-wide-src={p.pic} alt={p.title} decoding="async" draggable={false} />
      {p.logo ? (
        <div className={css.wideRest}>
          <div className={css.wideShadeDown} />
          <div className={css.wideShadeAcross} />
          <img className={css.wideLogo} data-wide-src={p.logo} alt="" decoding="async" draggable={false} />
        </div>
      ) : null}
    </div>
  )
}

/**
 * Gives the wide pictures in [tile] their source, so they are decoded before the ring arrives: Kotlin's
 * `rememberWideArt`, which draws what [WideWarm] has in memory. TMDB's key art found while the tile shows
 * another wide picture of the title (the title was filled in since): that one stays until the new one is in,
 * instead of the tile going empty in between.
 */
export function warmWide(tile: Element): void {
  const imgs = tile.querySelectorAll('img[data-wide-src]')
  for (let k = 0; k < imgs.length; k++) {
    const img = imgs[k] as HTMLImageElement
    const want = img.getAttribute('data-wide-src')!
    const now = img.getAttribute('src')
    if (now === want) continue
    if (now) {
      WideWarm.warm(want)
      WideWarm.whenIn(want, () => {
        if (img.getAttribute('data-wide-src') !== want) return
        img.setAttribute('data-instant', '')
        img.src = want
      })
      continue
    }
    img.onload = () => {
      img.setAttribute('data-loaded', '')
      rememberPicture(img.src)
    }
    img.src = want
    if (img.complete && img.naturalWidth > 0) {
      img.setAttribute('data-instant', '')
      img.setAttribute('data-loaded', '')
    }
  }
}

/**
 * What stands in for Coil's memory cache as `cachedBitmap(ctx, url)` reads it: the pictures fetched ahead (or
 * by a wide tile) that came in, the most recent [IN_MEMORY]. One of these is not asked for again. (A picture
 * an ordinary tile showed is in the browser's own list of pictures of the page: asked for again, the browser
 * answers from there without going to the server.)
 */
const inMemory = new Map<string, true>()
const IN_MEMORY = 600

function rememberPicture(url: string): void {
  inMemory.delete(url)
  inMemory.set(url, true)
  if (inMemory.size > IN_MEMORY) inMemory.delete(inMemory.keys().next().value as string)
}

/** `cachedBitmap(ctx, url) != null`. */
export function cachedPicture(url: string): boolean {
  return inMemory.has(url)
}

/** Fetches [url] into the browser (Coil's `imageLoader.enqueue`): [done] gets the picture, or null when it failed. */
function fetchPicture(url: string, ahead: Ahead, done: (img: HTMLImageElement | null) => void): void {
  if (typeof window === 'undefined' || typeof window.Image === 'undefined') return
  queuePicture(url, ahead, (ended) => {
    const img = new window.Image()
    img.decoding = 'async'
    img.onload = () => {
      ended()
      rememberPicture(url)
      done(img)
    }
    img.onerror = () => {
      ended()
      done(null)
    }
    img.src = url
  })
}

/**
 * Gets wide pictures decoded into memory ahead of the ring, each once at a time. A row holds on to the ones
 * its ring is on or about to reach: the image cache is shared with every poster and big picture, and drops
 * what was not used for a while, which is exactly the tile of the row below you have not been to yet.
 * (Here a held picture is an image element the row keeps, so the browser keeps the picture too.)
 */
export const WideWarm = {
  busy: new Set<string>(),
  wanted: new Map<object, Set<string>>(),
  held: new Map<object, Map<string, HTMLImageElement>>(),
  /** Not in Kotlin, where the tile asks again with `tick`: who waits for a picture on its way. */
  waiting: new Map<string, Array<() => void>>(),

  /** The decoded picture at [url]: one a row holds, or one still in the image cache. */
  get(url: string): HTMLImageElement | null {
    for (const m of Array.from(this.held.values())) {
      const b = m.get(url)
      if (b) return b
    }
    if (!cachedPicture(url) || typeof window === 'undefined' || typeof window.Image === 'undefined') return null
    const img = new window.Image()
    img.src = url
    return img
  },

  /**
   * [owner] (a row) needs [urls] the moment its ring lands on them: fetched if need be, the first [now] of
   * them before anything else, and kept until it says otherwise.
   */
  hold(owner: object, urls: readonly string[], now: number = 0): void {
    const set = new Set(urls)
    this.wanted.set(owner, set)
    let mine = this.held.get(owner)
    if (!mine) {
      mine = new Map()
      this.held.set(owner, mine)
    }
    for (const u of Array.from(mine.keys())) if (!set.has(u)) mine.delete(u)
    for (const u of Array.from(set)) {
      if (mine.has(u)) continue
      const b = this.get(u)
      if (b) mine.set(u, b)
      else this.warm(u, urls.indexOf(u) < now ? Ahead.Now : Ahead.Wide)
    }
  },

  /** [owner] is gone from the screen: its pictures are the image cache's to keep or drop again. */
  release(owner: object): void {
    this.wanted.delete(owner)
    this.held.delete(owner)
  },

  warm(url: string, ahead: Ahead = Ahead.Now): void {
    if (cachedPicture(url)) return
    if (this.busy.has(url)) return hurryPicture(url, ahead)
    this.busy.add(url)
    fetchPicture(url, ahead, (b) => {
      this.busy.delete(url)
      const waiting = this.waiting.get(url)
      this.waiting.delete(url)
      if (!b) return
      this.wanted.forEach((s, o) => {
        if (!s.has(url)) return
        let m = this.held.get(o)
        if (!m) {
          m = new Map()
          this.held.set(o, m)
        }
        m.set(url, b)
      })
      if (waiting) waiting.forEach((f) => f())
    })
  },

  /** Runs [f] when [url] is in memory: now, or when it comes in (not when it fails). */
  whenIn(url: string, f: () => void): void {
    if (cachedPicture(url)) return f()
    if (!this.busy.has(url)) return
    const list = this.waiting.get(url)
    if (list) list.push(f)
    else this.waiting.set(url, [f])
  },
}

/** Gets tile pictures into memory before their tiles come on screen: each asked for once while it is on its way. */
export const Warm = {
  busy: new Set<string>(),
  /** [onError]: Coil's error listener. The browser does not say why a picture failed (see GuideImages.notThere). */
  picture(url: string | null | undefined, onError?: (() => void) | null, ahead: Ahead = Ahead.Near): void {
    if (url == null || url.trim() === '' || cachedPicture(url)) return
    if (this.busy.has(url)) return hurryPicture(url, ahead)
    this.busy.add(url)
    fetchPicture(url, ahead, (b) => {
      this.busy.delete(url)
      if (!b && onError) onError()
    })
  },
}

/**
 * The wide picture of a title in a tile that is always wide: the poster when it has no wide picture,
 * else the wide picture fading in over the dark tile.
 */
export function KeyArt(p: { card: Card }): JSX.Element {
  const urls = wideArtUrls(useFilled(p.card))
  if (!urls) return <Art url={p.card.poster} title={p.card.title} />
  return (
    <div className={css.keyArt} ref={(el) => el && warmWide(el)}>
      <WideArt pic={urls[0]} logo={urls[1]} title={p.card.title} />
    </div>
  )
}

/** A Top 10 tile: the numeral takes this much room left of its poster, which covers the numeral's right edge. */
export const RANK_INSET = 64
export const RANK_W = POSTER_W + RANK_INSET

/**
 * The place in a Top 10: a very large numeral standing behind the left edge of its poster, bright at the
 * top and running out towards the bottom, as the big streaming services show their charts.
 */
export function RankNumeral(p: { rank: number }): JSX.Element {
  const two = p.rank >= 10
  return (
    <span className={css.rank + (two ? ' ' + css.rankTwo : '')} aria-hidden="true">
      {String(p.rank)}
    </span>
  )
}

export const WIDE_W = 236
export const WIDE_H = 133

/**
 * How far something is ([f], 0 to 1), along the bottom edge of its tile. The tile's round corner cuts off the
 * start of the bar, so what has only just begun is drawn a little further than it is, or nothing of it would show.
 */
export function TileProgress(p: { f: number }): JSX.Element {
  return (
    <div className={css.progressTrack}>
      <div className={css.progressFill} style={{ width: Math.min(1, Math.max(0, p.f)) * 100 + '%' }} />
    </div>
  )
}

export interface WideCardProps {
  card: Card
  onClick: () => void
  onFocus?: () => void
  onLongClick?: () => void
  description?: string | null
  framed?: boolean
  isNew?: boolean
  /** Seen before: keeps the tick while it is being watched again, next to the bar. */
  seen?: boolean
  menuRow?: string | null
  focus?: FocusProps
  /** Its picture did not load; the title's own is shown. */
  onMissing?: () => void
}

export const WideCard = memo(function WideCard(p: WideCardProps): JSX.Element {
  useRenderCount()
  const me = useFocusRequester()
  const card = p.card
  const focus = useMemo(() => withRequester(p.focus, me), [p.focus, me])
  const progress = card.progress
  let overlay: ReactNode = null
  if (progress != null) {
    const done = progress >= 0.999
    overlay = (
      <>
        {/* Seen to the end: the picture steps back a little, so what is still to watch stands out,
            and a solid tick in the corner says it at a glance on any image. */}
        {done ? <div className={css.dim} /> : null}
        {done || p.seen ? (
          <div className={css.doneTick}>
            <SymIcon sym="Check" size={19} />
          </div>
        ) : null}
        {/* How far you are. Not started yet (the next episode), or the length is unknown: no bar, rather than a stub. */}
        {!done && progress > 0 ? <TileProgress f={progress} /> : null}
      </>
    )
  }
  const menuRow = p.menuRow
  const soon = card.soon
  return (
    <div className={css.wideCard}>
      <Tile
        // An episode that is not here yet: nothing to open, so OK says when it comes.
        onClick={soon ? () => EpisodePanel.open(card, soon, me, p.onClick) : p.onClick}
        onFocus={p.onFocus}
        scale={1}
        ring={false}
        focusRing={p.framed ? null : CORNER}
        onLongClick={p.onLongClick ?? (menuRow != null ? () => CardMenu.open(card, menuRow, me) : undefined)}
        focus={focus}
        className={css.wideTile}
        data={{ 'data-key': card.key }}
      >
        <Art url={card.wideImage ?? card.backdrop ?? card.poster} title={card.title} size="w500" instead={card.backdrop ?? card.poster} onMissing={p.onMissing} />
        {/* Not to be watched yet: the picture steps back, and says when it comes. */}
        {soon ? <div className={css.soonShade} /> : null}
        {soon ? <span className={'text-labelLarge ' + css.soonWord}>{soonWord(soon, today())}</span> : null}
        <TileEdge />
        {overlay}
      </Tile>
      <div className={'text-titleMedium wrap ' + css.wideTitle + ' ' + css.oneLine}>{card.title}</div>
      {p.isNew || card.label != null ? (
        <div className={'text-bodyMedium wrap ' + css.wideLabel + ' ' + css.oneLine}>
          {p.isNew ? <span className={css.newWord}>{t('new_word')}</span> : null}
          {p.isNew && card.label != null ? ' · ' : null}
          {card.label}
        </div>
      ) : null}
      {/* An episode: what it is about, in a few lines. */}
      {p.description && p.description.trim() !== '' ? <Lines max={3} className={'text-bodyMedium wrap ' + css.wideDescription}>{p.description}</Lines> : null}
    </div>
  )
})

/**
 * A streaming service as its own app icon, so the row looks like a shelf of apps. Without a logo: the
 * name on the service's brand colour. [logo] is `serviceLogo(service)` of the Kotlin code (the logos
 * come from Trends, which is ported with the data layer).
 */
export const ServiceCard = memo(function ServiceCard(p: { service: Service; logo?: string | null; onClick: () => void; onFocus?: () => void; focus?: FocusProps }): JSX.Element {
  useRenderCount()
  const s = p.service
  // The same ring outside the picture as a poster gets; it does not grow either.
  return (
    <Tile
      onClick={p.onClick}
      onFocus={p.onFocus}
      scale={1}
      ring={false}
      shape={27}
      focusRing={27}
      color={argb(s.color)}
      focusedColor={argb(s.color)}
      focus={p.focus}
      className={css.serviceCard}
    >
      <div className={css.serviceInner}>
        {/* Text(label, titleMedium, White, Center, maxLines = 2, padding(8.dp)). Kotlin clips a third line
            (no ellipsis); a service's name never takes more than two. Not css.serviceName: that still has
            -webkit-line-clamp (Components.module.css, a wish to its owner). */}
        <Lines max={2} className="text-titleMedium" style={SERVICE_NAME}>{s.label}</Lines>
        {p.logo ? <Art url={p.logo} title={s.label} className={css.serviceLogo} /> : null}
      </div>
      <TileEdge />
    </Tile>
  )
})

const SERVICE_NAME = { padding: 8 * DP + 'px', color: '#ffffff', textAlign: 'center' } as const

/** For tests and the Gallery: how wide a tile is in stage pixels. */
export const tilePx = (dp: number) => dp * DP
