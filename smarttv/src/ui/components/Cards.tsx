/**
 * ui/Components.kt, the tiles: PosterCard (with the wide look), the wide picture (KeyArt), the Top 10
 * numeral, WideCard (Continue watching) and ServiceCard.
 *
 * A tile renders once. Being selected changes only attributes: CSS makes the selected poster wide and
 * shows its wide picture, which the row fetched ahead and put in place without React ([warmWide]).
 */
import { memo, useMemo, type ReactNode } from 'react'
import { MutableStateFlow } from '../../kit/flow'
import { useLaunched, useFlow } from '../../kit/hooks'
import type { FocusProps, FocusRequester } from '../../kit/focus/engine'
import { useFocusRequester } from '../../kit/focus/react'
import { preload } from '../../kit/Image'
import { DP } from '../../kit/stage'
import { CardMenu } from '../CardMenu'
import { SymIcon } from '../Sym'
import { t } from '../Texts'
import { argb } from '../Theme'
import css from '../Components.module.css'
import type { AppContainer } from '../../App'
import { Art, CORNER, sized, Tile, useContainer } from './Basics'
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
  const found = useFlow(prefetch ? prefetch.posters : NO_POSTERS)
  return <PosterTile {...p} poster={found.get(key) ?? null} />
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
      className={css.poster + (wide ? ' ' + css.widens : '')}
      data={{ 'data-wide': urls ? '' : undefined, 'data-key': card.key }}
    >
      <Art url={poster} title={card.title} className={css.posterArt} />
      {urls ? <WideArt pic={urls[0]} logo={urls[1]} title={card.title} /> : null}
      {p.badge !== false && card.newBadge ? <NewBadge word={card.newBadge} /> : null}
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

/**
 * The wide picture, waiting in the tile without a source: the row gives it one when the ring comes near
 * ([warmWide]), so only the tiles around the ring hold a decoded wide picture. Shown over the tile while
 * it is selected; fades in over 180 ms unless it was ready before.
 */
function WideArt(p: { pic: string; logo: string | null; title: string }): JSX.Element {
  return (
    <div className={css.wideArt}>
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

/** Gives the wide pictures in [tile] their source (once), so they are decoded before the ring arrives. */
export function warmWide(tile: Element): void {
  const imgs = tile.querySelectorAll('img[data-wide-src]')
  for (let k = 0; k < imgs.length; k++) {
    const img = imgs[k] as HTMLImageElement
    if (img.getAttribute('src')) continue
    img.onload = () => img.setAttribute('data-loaded', '')
    img.src = img.getAttribute('data-wide-src')!
    if (img.complete && img.naturalWidth > 0) {
      img.setAttribute('data-instant', '')
      img.setAttribute('data-loaded', '')
    }
  }
}

/** Gets a wide picture into the cache ahead of the ring, once at a time. */
export const WideWarm = {
  busy: new Set<string>(),
  done: new Set<string>(),
  warm(url: string): void {
    if (this.done.has(url) || this.busy.has(url)) return
    this.busy.add(url)
    preload(url, () => {
      this.busy.delete(url)
      this.done.add(url)
      if (this.done.size > 300) this.done.delete(this.done.values().next().value as string)
    })
  },
}

/**
 * The wide picture of a title in a tile that is always wide: the poster when it has no wide picture,
 * else the wide picture fading in over the dark tile.
 */
export function KeyArt(p: { card: Card }): JSX.Element {
  const urls = wideArtUrls(p.card)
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

export interface WideCardProps {
  card: Card
  onClick: () => void
  onFocus?: () => void
  onLongClick?: () => void
  description?: string | null
  framed?: boolean
  isNew?: boolean
  menuRow?: string | null
  focus?: FocusProps
}

export const WideCard = memo(function WideCard(p: WideCardProps): JSX.Element {
  useRenderCount()
  const me = useFocusRequester()
  const card = p.card
  const focus = useMemo(() => withRequester(p.focus, me), [p.focus, me])
  const progress = card.progress
  let overlay: ReactNode = null
  if (progress != null) {
    if (progress >= 0.999) {
      // Seen to the end: the picture steps back a little, so what is still to watch stands out,
      // and a solid tick in the corner says it at a glance on any image.
      overlay = (
        <>
          <div className={css.dim} />
          <div className={css.doneTick}>
            <SymIcon sym="Check" size={19} />
          </div>
        </>
      )
    } else if (progress > 0) {
      // How far you are: a rounded bar that floats inside the picture, on a shade so it reads on any image.
      // Not started yet (the next episode), or the length is unknown: no bar, rather than a stub.
      overlay = (
        <>
          <div className={css.progressShade} />
          <div className={css.progressTrack}>
            <div className={css.progressFill} style={{ width: Math.min(1, Math.max(0.03, progress)) * 100 + '%' }} />
          </div>
        </>
      )
    }
  }
  const menuRow = p.menuRow
  return (
    <div className={css.wideCard}>
      <Tile
        onClick={p.onClick}
        onFocus={p.onFocus}
        scale={1}
        ring={false}
        focusRing={p.framed ? null : CORNER}
        onLongClick={p.onLongClick ?? (menuRow != null ? () => CardMenu.open(card, menuRow, me) : undefined)}
        focus={focus}
        className={css.wideTile}
        data={{ 'data-key': card.key }}
      >
        <Art url={card.wideImage ?? card.backdrop ?? card.poster} title={card.title} size="w500" />
        {overlay}
      </Tile>
      <div className={'text-titleMedium ' + css.wideTitle + ' ' + css.oneLine}>{card.title}</div>
      {p.isNew || card.label != null ? (
        <div className={'text-bodyMedium ' + css.wideLabel + ' ' + css.oneLine}>
          {p.isNew ? <span className={css.newWord}>{t('new_word')}</span> : null}
          {p.isNew && card.label != null ? ' · ' : null}
          {card.label}
        </div>
      ) : null}
      {/* An episode: what it is about, in a few lines. */}
      {p.description && p.description.trim() !== '' ? <div className={'text-bodyMedium ' + css.wideDescription + ' ' + css.clamp3}>{p.description}</div> : null}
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
        <span className={'text-titleMedium ' + css.serviceName}>{s.label}</span>
        {p.logo ? <Art url={p.logo} title={s.label} className={css.serviceLogo} /> : null}
      </div>
    </Tile>
  )
})

/** For tests and the Gallery: how wide a tile is in stage pixels. */
export const tilePx = (dp: number) => dp * DP
