/**
 * ui/Components.kt, first part: the constants, the scroll rule of rows, buttons, panel lines and small
 * pieces. Rows and tiles are in Rows.tsx and Cards.tsx; Components.tsx exports them all under the Kotlin names.
 *
 * Focus is styled in CSS (`[data-focused]`), so a step of the remote re-renders none of these.
 */
import { withEmoji } from '../../kit/Emoji'
import { createContext, useContext, type CSSProperties, type ReactNode, useState } from 'react'
import { App, type AppContainer } from '../../App'
import { Cancel, FocusRequester, type FocusProps } from '../../kit/focus/engine'
import { FocusGroup, Focusable } from '../../kit/focus/react'
import { Image, type ContentScale } from '../../kit/Image'
import { Key, now, type KeyEvent } from '../../kit/keys'
import { LinearOutSlowInEasing, type BringIntoViewSpec } from '../../kit/lazy/layout'
import { LocalBringIntoViewSpec } from '../../kit/lazy/LazyList'
import { LazyListState } from '../../kit/lazy/LazyListState'
import { useConst } from '../../kit/hooks'
import { DP, stageHeight, stageWidth } from '../../kit/stage'
import { fontSize, useTextBox } from '../../kit/text'
import { Lines } from '../../kit/Lines'
import { SymIcon, type Sym } from '../Sym'
import { t } from '../Texts'
import type { Card } from '../../data/Catalog'
import css from '../Components.module.css'

/** A container of its own for a test or the gallery, instead of the app's. */
export const LocalContainer = createContext<AppContainer | null>(null)

/** `rememberContainer()`: one of everything the app knows (src/App.ts). Every screen gets its data here. */
export function useContainer(): AppContainer {
  const given = useContext(LocalContainer)
  return given !== null ? given : App.container
}

/** Corner of tiles and buttons: rounder than it was, closer to how current TV apps look. */
export const CORNER = 14

/** One step of a list on a press: how long the slide to the next tile or row takes. */
export const SCROLL_MS = 180
/** The same step while an arrow button is held: quicker, so the list still comes to rest on every tile. */
export const HOLD_SCROLL_MS = 120
/**
 * A held arrow button: the time between steps, sideways and up/down. A little longer than a held step
 * takes, so the list stops on every tile for a moment; far quicker than pressing by hand.
 */
export const HOLD_STEP_MS = 150
export const HOLD_ROW_MS = 220

/** Whether an arrow button is being held right now (set where the keys come in, in MainActivity). */
export const Holding = { active: false }

/** A held button whose repeats stop coming without a release (another app took the keys) counts as let go. */
const HOLD_LOST_MS = 250

/**
 * MainActivity's key pacing, as one piece the shell calls from its `onPreviewKey` (and the Gallery from
 * its own): a held arrow button moves the list tile by tile at a steady pace, quicker than pressing
 * yourself, instead of racing past in a blur. Returns true when the key is to be dropped. Also sets [Holding].
 *
 * Android drops the repeats that come too soon, which is steady because it repeats about every 50 ms. TVs
 * repeat at a pace of their own: with one repeat per 100 ms, a step due after 150 ms would wait until 200 and
 * the list would stand still in between. So here the repeats only say that the button is still held, and a
 * clock takes the steps. [step] puts a step in where the remote's keys come in, so it passes here again.
 */
export class HoldPacer {
  private lastStep = -Infinity
  private lastRepeat = 0
  private held: KeyEvent | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private stepping = false

  constructor(private readonly step: (e: KeyEvent) => void) {}

  onPreviewKey(e: KeyEvent): boolean {
    // The clock's own step.
    if (this.stepping) return false
    // While an arrow is held, each step slides quicker (see PivotSpec); a press or a release ends that.
    Holding.active = e.action === 'down' && e.repeatCount > 0
    const gap = Holding.active ? gapOf(e.key) : 0
    if (gap === 0) {
      this.stop()
      return false
    }
    this.lastRepeat = e.eventTime
    const running = this.held !== null && this.held.key === e.key
    this.held = e
    if (running) return true
    const wait = this.lastStep + gap - e.eventTime
    if (wait <= 0) this.lastStep = e.eventTime
    this.plan(wait <= 0 ? gap : wait)
    return wait > 0
  }

  /** Nothing is held any more, or the screen goes away. */
  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.held = null
  }

  private plan(ms: number): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(this.tick, ms)
  }

  private readonly tick = (): void => {
    this.timer = null
    const e = this.held
    if (e === null) return
    const at = now()
    if (at - this.lastRepeat > HOLD_LOST_MS) {
      this.stop()
      return
    }
    const gap = gapOf(e.key)
    // From when this step was due, so a timer that fires a little late does not slow the pace down. After a
    // real delay it starts anew: never two steps close together to catch up.
    const due = this.lastStep + gap
    this.lastStep = at - due < gap / 4 ? due : at
    this.plan(Math.max(0, this.lastStep + gap - at))
    this.stepping = true
    try {
      this.step({ ...e, eventTime: at })
    } finally {
      this.stepping = false
    }
  }
}

/** The time between two steps of a held button; 0: not one that is paced. */
function gapOf(key: Key): number {
  switch (key) {
    case Key.DPAD_LEFT:
    case Key.DPAD_RIGHT:
      return HOLD_STEP_MS
    case Key.DPAD_UP:
    case Key.DPAD_DOWN:
      return HOLD_ROW_MS
    default:
      return 0
  }
}

export const EDGE = 48

/**
 * `rememberAheadListState(ahead, behind)`: a list state that builds the tiles (or rows) just outside the
 * screen while nothing moves, and keeps the ones that just left, so a step only has to slide them in:
 * building a tile is the bulk of the work of a step, and done at the moment of the step it is what makes
 * a list stutter. dp.
 */
export function rememberAheadListState(ahead: number, behind: number = ahead, index = 0): LazyListState {
  return useConst(() => new LazyListState(index, ahead, behind))
}

/**
 * Keeps the focused item at a fixed spot, so lists glide under a stationary selection like on a real TV app.
 * Each step starts at full speed and settles within a fifth of a second: crisp, with no long drift at the end.
 * A held button steps at a steady pace (see [HOLD_STEP_MS]), so every tile is seen for a moment.
 */
export class PivotSpec implements BringIntoViewSpec {
  constructor(private readonly pivotPx: number) {}

  get scrollAnimation() {
    return { durationMs: Holding.active ? HOLD_SCROLL_MS : SCROLL_MS, easing: LinearOutSlowInEasing }
  }

  calculateScrollDistance(offset: number, _size: number, _containerSize: number): number {
    const d = offset - this.pivotPx
    return Math.abs(d) < 1 ? 0 : d
  }
}

const pivots = new Map<number, PivotSpec>()

/** `WithPivot(pivot) { … }`: the lists inside keep their focused item [pivot] dp from their start. */
export function WithPivot(props: { pivot: number; children?: ReactNode }): JSX.Element {
  let spec = pivots.get(props.pivot)
  if (!spec) {
    spec = new PivotSpec(props.pivot * DP)
    pivots.set(props.pivot, spec)
  }
  return <LocalBringIntoViewSpec.Provider value={spec}>{props.children}</LocalBringIntoViewSpec.Provider>
}

/** First and last tile of a rail: left/right stays put instead of jumping to whatever else is on screen. */
export function railEdge(index: number, count: number, focus: FocusProps = {}): FocusProps {
  if (index !== 0 && index !== count - 1) return focus
  return { ...focus, left: index === 0 ? Cancel : focus.left, right: index === count - 1 ? Cancel : focus.right }
}

// ---- tiles and buttons -------------------------------------------------------------------------

/** CSS for a corner of [dp] dp. */
const corner = (dp: number) => dp * DP + 'px'

export interface TileProps {
  onClick: () => void
  onLongClick?: () => void
  onFocus?: () => void
  /** Corner radius, dp. */
  shape?: number
  /** Focused scale (Surface's focusedScale). */
  scale?: number
  color?: string
  focusedColor?: string
  ring?: boolean
  focusedContent?: string
  /** The ring outside the tile ([focusRing]) with this corner (dp); null: none. */
  focusRing?: number | null
  focus?: FocusProps
  className?: string
  style?: CSSProperties
  data?: Record<string, string | undefined>
  testId?: string
  children?: ReactNode
}

/** Any focusable tile: grows slightly and gets a white ring when the remote lands on it. */
export function Tile(p: TileProps): JSX.Element {
  const scale = p.scale ?? 1.07
  const style: CSSProperties & Record<string, string | number | undefined> = {
    '--shape': corner(p.shape ?? CORNER),
    '--scale': String(scale),
    '--color': p.color,
    '--focused-color': p.focusedColor,
    '--focused-content': p.focusedContent,
    '--ring-corner': p.focusRing != null ? corner(p.focusRing + 4.5) : undefined,
    ...p.style,
  }
  const cls = [css.tile, p.ring !== false ? css.tileBorder : '', scale !== 1 ? css.scales : '', p.focusRing != null ? css.focusRing : '', p.className ?? '']
    .filter(Boolean)
    .join(' ')
  return (
    <Focusable className={cls} style={style} focus={p.focus} onClick={p.onClick} onLongClick={p.onLongClick} onFocused={p.onFocus} data={p.data} data-testid={p.testId}>
      <div className={css.surface}>{p.children}</div>
    </Focusable>
  )
}

/**
 * The edge of a tile with a picture: a hairline of see-through white just inside it, so a dark picture stands out from
 * the page. Put over the picture, under the bar that says how far it is.
 */
export function TileEdge(): JSX.Element {
  return <div className={css.edge} />
}

/** The calm grey of a tile without a picture ([EndTile], the slim buttons of Live TV), and a little lighter under the remote. */
export const CALM_TILE = 'rgba(241, 240, 255, 0.07)'
export const CALM_TILE_HI = 'rgba(241, 240, 255, 0.14)'

/** The tile at the end of a row that leads on (See all): an icon and its name on calm grey. [turn]: the icon turned, degrees. */
export function EndTile(p: Pick<TileProps, 'onClick' | 'onFocus' | 'focus' | 'focusRing' | 'className' | 'style' | 'data'> & { icon: Sym; name: string; turn?: number }): JSX.Element {
  const { icon, name, turn, ...tile } = p
  return (
    <Tile {...tile} scale={1} ring={false} color={CALM_TILE} focusedColor={CALM_TILE_HI}>
      <div className={css.endTile}>
        <SymIcon sym={icon} size={26} style={turn ? { transform: `rotate(${turn}deg)` } : undefined} />
        <div className={'text-titleMedium ' + css.endTileText}>{name}</div>
      </div>
    </Tile>
  )
}

/** At most this many cards on a [Fan]. */
export const FAN = 3

/** Behind the posters of the episode calendar. */
export const CALENDAR_LOOK = 'linear-gradient(120deg, #2c2c38, #15151d)'

/** The titles whose posters lie on a [Fan]: the first few that have one, else the first. */
export function fanFaces(cards: readonly Card[]): Card[] {
  const faces = cards.filter((c) => c.poster != null && c.poster.trim() !== '').slice(0, FAN)
  return faces.length > 0 ? faces : cards.slice(0, 1)
}

/**
 * On the tile at the end of a row of wide tiles that leads to more of it (Episode calendar, All sports): its name, a
 * few words below it ([line]), and a small fan of what is in there. The first card lies in front. [open]: smaller cards,
 * further apart, where the sign on each one has to be seen.
 */
export function Fan(p: { name: string; line: string | null; look: string; cards: readonly ReactNode[]; open?: boolean }): JSX.Element {
  return (
    <div className={p.open === true ? css.fan + ' ' + css.fanOpen : css.fan} style={{ background: p.look }}>
      {p.cards.slice(0, FAN).map((card, i) => <div key={i} className={css.fanCard}>{card}</div>).reverse()}
      <div className={css.fanText}>
        <div className="text-titleMedium">{p.name}</div>
        {p.line !== null ? <div className={'text-bodyMedium ' + css.fanLine}>{p.line}</div> : null}
      </div>
    </div>
  )
}

/** Small button or choice (season, filter, setting): the same soft rectangle as [MainButton], white when focused. */
export function Pill(p: {
  text: string
  onClick: () => void
  selected?: boolean
  primary?: boolean
  icon?: Sym
  height?: number
  focus?: FocusProps
  className?: string
  /** An arrow in front of or behind the text: where left or right would take it, and what a click on it does. */
  back?: (() => void) | null
  forward?: (() => void) | null
}): JSX.Element {
  const h = p.height ?? 32
  const arrow = (to: () => void, name: string, turn: number): JSX.Element => (
    <span
      className={css.pillArrow}
      data-arrow={name}
      onClick={(e) => {
        e.stopPropagation()
        to()
      }}
    >
      <SymIcon sym="ExpandMore" size={18} style={{ transform: `rotate(${turn}deg)` }} />
    </span>
  )
  const cls = [css.pill, p.primary ? css.primary : p.selected ? css.selected : '', p.className ?? ''].filter(Boolean).join(' ')
  const box = useTextBox([p.text, p.primary, p.selected, p.className])
  return (
    <Focusable className={cls} style={{ height: h * DP + 'px' }} focus={p.focus} onClick={p.onClick}>
      <div className={css.pillRow} style={{ paddingLeft: (p.back ? 6 : p.text ? 14 : 8) * DP + 'px', paddingRight: (p.forward ? 6 : p.text ? 14 : 8) * DP + 'px' }}>
        {p.back ? arrow(p.back, 'back', 90) : null}
        {p.back ? <span style={{ width: 4 * DP + 'px' }} /> : null}
        {p.icon ? <IconPair sym={p.icon} size={18} /> : null}
        {p.icon && p.text ? <span style={{ width: 8 * DP + 'px' }} /> : null}
        {p.text ? <span ref={box} className={'text-labelLarge ' + css.oneLine}>{p.text}</span> : null}
        {p.forward ? <span style={{ width: 4 * DP + 'px' }} /> : null}
        {p.forward ? arrow(p.forward, 'forward', -90) : null}
      </div>
    </Focusable>
  )
}

/**
 * An icon that is outlined at rest and filled where the remote is (`icon.vector(focused)`): both are
 * drawn and CSS shows one, so the remote landing changes no React state.
 */
export function IconPair(p: { sym: Sym; size: number; on?: boolean }): JSX.Element {
  if (p.on) return <SymIcon sym={p.sym} filled size={p.size} />
  return (
    <span className={css.iconPair}>
      <SymIcon sym={p.sym} size={p.size} className={css.iconRest} />
      <SymIcon sym={p.sym} filled size={p.size} className={css.iconFocused} />
    </span>
  )
}

/** The one labelled button of a screen (Play, Skip intro): a soft rectangle, blue until the remote is on it. */
export function MainButton(p: { text: string; onClick: () => void; icon?: Sym; primary?: boolean; height?: number; focus?: FocusProps }): JSX.Element {
  const h = p.height ?? 34
  const box = useTextBox([p.text])
  return (
    <Focusable className={css.mainButton + ' ' + (p.primary === false ? css.wash : css.primary)} style={{ height: h * DP + 'px' }} focus={p.focus} onClick={p.onClick}>
      <div className={css.pillRow} style={{ paddingLeft: (p.icon ? 12 : 16) * DP + 'px', paddingRight: 16 * DP + 'px' }}>
        {p.icon ? (
          <>
            <IconPair sym={p.icon} size={19} />
            <span style={{ width: 6 * DP + 'px' }} />
          </>
        ) : null}
        <span ref={box} className={'text-labelLarge ' + css.bold + ' ' + css.oneLine}>{p.text}</span>
      </div>
    </Focusable>
  )
}

/**
 * Round icon button for everything beside the main one. It says what it does in a line underneath, only
 * while the remote is on it ([pinned]: always, for a countdown). [active] marks a choice that is on.
 */
export function IconAction(p: {
  icon: Sym
  label: string
  onClick: () => void
  /** Unset: 31 dp for a button beside the main one, 36 dp in a bar of plain ones (the player's). */
  size?: number
  active?: boolean
  pinned?: boolean
  plain?: boolean
  caption?: boolean
  glyph?: string
  focus?: FocusProps
}): JSX.Element {
  // A button on a page (no size given, not plain) gets the new look; the player's buttons keep theirs.
  const page = p.size === undefined && !p.plain
  const size = p.size ?? (p.plain ? 36 : 31)
  const iconSize = size * (p.plain ? 0.62 : page ? 0.55 : 0.5)
  const cls = [css.iconAction, page ? css.iconActionPage : css.iconActionBar, p.active ? css.active : p.plain ? css.plain : css.washFill].join(' ')
  return (
    <div className={css.iconActionColumn} style={{ width: size * DP + 'px', paddingTop: page ? 1.5 * DP + 'px' : 0 }}>
      <Focusable className={cls} style={{ width: size * DP + 'px', height: size * DP + 'px' }} focus={p.focus} onClick={p.onClick} aria-label={p.label}>
        <div className={css.center}>
          {p.glyph != null ? (
            <span className={'text-labelLarge ' + css.bold} style={p.glyph.length > 4 ? fontSize(11) : fontSize(13)}>
              {p.glyph}
            </span>
          ) : (
            <IconPair sym={p.icon} size={iconSize} on={p.active} />
          )}
        </div>
      </Focusable>
      {/* Wider than the button it belongs to, so it is laid out without pushing the neighbours aside. */}
      {p.caption !== false ? <div className={'text-labelMedium ' + css.caption + (p.pinned ? ' ' + css.pinned : '')}>{p.label}</div> : null}
    </div>
  )
}

/**
 * One line in a list or panel (a subtitle or audio track, a setting, an action). A choice that is on has
 * a blue tick, an on/off setting a switch ([toggle]), a line that opens a list of its own a chevron
 * ([opens]) with what is set now as a chip ([value]).
 */
export function ChoiceRow(p: {
  text: string
  selected: boolean
  onClick: () => void
  icon?: Sym
  /** The icon filled (a choice that is on). */
  iconOn?: boolean
  detail?: string | null
  value?: string | null
  /** How wide the value may get, in dp (150 when left out). */
  valueMax?: number
  toggle?: boolean | null
  opens?: boolean
  /** What it is in a word or two each ("5.1", "HDR"), as chips before the tick. */
  badges?: readonly string[]
  /** [value] goes up and down with right and left: an arrow on either side of it, which a mouse can click. */
  steps?: (step: number) => void
  leading?: ReactNode
  /** Another line of the list has a tick: its place stays free here, so the chips stand under each other. */
  tickRoom?: boolean
  focus?: FocusProps
  testId?: string
}): JSX.Element {
  const hasDetail = !!p.detail && p.detail.trim() !== ''
  const on = p.toggle ?? p.selected
  return (
    <Focusable
      className={css.choiceRow + (on ? ' ' + css.on : '')}
      style={{ height: (hasDetail ? 42 : 34) * DP + 'px' }}
      focus={p.focus}
      onClick={p.onClick}
      data-testid={p.testId}
    >
      {p.leading || p.icon ? (
        <>
          <div className={css.choiceIcon}>{p.leading ?? <SymIcon sym={p.icon!} filled={p.iconOn} size={16} />}</div>
          <span style={{ width: 12 * DP + 'px', flexShrink: 0 }} />
        </>
      ) : null}
      <div className={css.choiceText}>
        <div className={'text-bodyMedium ' + css.choiceLabel + ' ' + css.oneLine}>{withEmoji(p.text)}</div>
        {/* What it is underneath, smaller: "1080p · HEVC · 3.1 Mbps". */}
        {hasDetail ? <div className={'text-bodyMedium ' + css.choiceDetail + ' ' + css.oneLine}>{p.detail}</div> : null}
      </div>
      {p.steps && p.value ? (
        <>
          <StepArrow step={-1} on={p.steps} />
          <div className={'text-bodyMedium ' + css.stepValue}>{p.value}</div>
          <StepArrow step={1} on={p.steps} />
        </>
      ) : p.value && p.value.trim() !== '' ? <div className={'text-labelMedium ' + css.chip + ' ' + css.oneLine} style={p.valueMax ? { maxWidth: p.valueMax * DP + 'px' } : undefined}>{p.value}</div> : null}
      {(p.badges ?? []).map((b, i) => (
        <div key={i} className={'text-labelMedium ' + css.chip + ' ' + css.oneLine} style={i > 0 ? { marginLeft: 5 * DP + 'px' } : undefined}>
          {b}
        </div>
      ))}
      {p.toggle != null ? (
        <PanelSwitch on={p.toggle} />
      ) : p.selected ? (
        <span className={css.tick}>
          <SymIcon sym="Check" size={18} />
        </span>
      ) : p.opens ? (
        <span className={css.chevron}>
          <SymIcon sym="ExpandMore" size={20} />
        </span>
      ) : p.tickRoom ? (
        <span className={css.tickRoom} />
      ) : null}
    </Focusable>
  )
}

function StepArrow(p: { step: -1 | 1; on: (step: number) => void }): JSX.Element {
  return (
    <span
      className={css.stepArrow}
      onClick={(e) => {
        e.stopPropagation()
        e.preventDefault()
        p.on(p.step)
      }}
    >
      <SymIcon sym="ExpandMore" size={20} style={{ transform: `rotate(${p.step * -90}deg)` }} />
    </span>
  )
}

/**
 * The remote on a row of tabs: [enter] sends it to the open one when it comes in from elsewhere, [go] to a
 * certain one (left and right from the lines below). Without [going] the row would send that to the open one as well.
 */
export class TabFocus {
  readonly requesters: FocusRequester[] = []
  private going: number | null = null

  constructor(count: number) {
    for (let i = 0; i < count; i++) this.requesters.push(new FocusRequester())
  }

  enter(open: number): FocusRequester | undefined {
    return this.requesters[this.going ?? open]
  }

  go(i: number): void {
    this.going = i
    this.requesters[i]?.requestFocus()
    this.going = null
  }
}

/** One of [PanelTabs]: its name with an [icon], over what is set there now ("Subtitles", "Dutch"). Without [title]: a plain choice. */
export interface PanelTab {
  title: string | null
  value: string
  icon?: Sym
}

/**
 * Tabs at the top of a panel: one dark rail with a part for each, so it reads as a switch between them. The open
 * one lies on it as a piece of glass. [onFocus]: the remote only has to be on one for it to count (pages of a
 * panel); without it OK chooses. Coming in from elsewhere goes to the one that is [open].
 */
export function PanelTabs(p: {
  tabs: readonly PanelTab[]
  open: number
  onClick: (i: number) => void
  focus: TabFocus
  onFocus?: (i: number) => void
  testId?: string
}): JSX.Element {
  return (
    <FocusGroup className={css.panelTabs} focus={{ enter: () => p.focus.enter(p.open) }} data-testid={p.testId}>
      {p.tabs.map((tab, i) => (
        <Focusable
          key={i}
          className={css.panelTab + (i === p.open ? ' ' + css.panelTabOn : '') + (tab.title === null ? ' ' + css.panelTabPlain : '')}
          onClick={() => p.onClick(i)}
          focus={{
            requester: p.focus.requesters[i],
            onFocusChanged: (s) => {
              if (s.isFocused) p.onFocus?.(i)
            },
          }}
        >
          {tab.title !== null ? (
            <>
              <div className={css.panelTabTitle}>
                {tab.icon ? <SymIcon sym={tab.icon} filled={i === p.open} size={15} className={css.panelTabIcon} /> : null}
                <span className={css.oneLine}>{tab.title}</span>
              </div>
              <div className={css.panelTabValue + ' ' + css.oneLine}>{tab.value}</div>
            </>
          ) : (
            <div className={css.panelTabTitle}>{tab.value}</div>
          )}
        </Focusable>
      ))}
    </FocusGroup>
  )
}

/** An on/off switch at the end of a [ChoiceRow]. The knob slides with Compose's default spring (CSS). */
export function PanelSwitch(p: { on: boolean }): JSX.Element {
  return (
    <span className={css.switch + (p.on ? ' ' + css.switchOn : '')} role="switch" aria-checked={p.on}>
      <span className={css.knob} />
    </span>
  )
}

/** The top of a panel: the title, and what it is about underneath; a thin line below it. */
export function PanelHeader(p: { title: string; subtitle?: string | null; line?: boolean }): JSX.Element {
  return (
    <div className={css.panelHeader}>
      <div className={css.panelHeaderText}>
        <Lines max={2} className={css.panelTitle}>
          {p.title}
        </Lines>
        {p.subtitle && p.subtitle.trim() !== '' ? <Lines max={2} className={css.panelSubtitle}>
            {p.subtitle}
          </Lines> : null}
      </div>
      {p.line !== false ? <div className={css.panelLine} /> : null}
    </div>
  )
}

/** A small heading between the groups of a panel. */
export function PanelSection(p: { text: string }): JSX.Element {
  return <div className={'text-labelMedium ' + css.panelSection}>{p.text.toUpperCase()}</div>
}

// ---- artwork -----------------------------------------------------------------------------------

const tmdbSize = /(image\.tmdb\.org\/t\/p\/)[^/]+\//

/** Most artwork comes from TMDB, which serves any width: ask for one that fits the tile, not a full-size poster. */
export function sized(url: string | null | undefined, size: string): string | null {
  return url == null ? null : url.replace(tmdbSize, '$1' + size + '/')
}

/** A picture, or the title in text on SurfaceHi when there is none. Sized by its parent. */
export function Art(p: {
  url: string | null | undefined
  title: string
  scale?: ContentScale
  size?: string
  className?: string
  /** Shown when [url] does not load. */
  instead?: string | null
  onMissing?: () => void
}): JSX.Element {
  const [missing, setMissing] = useState<string | null>(null)
  const url = missing !== null && missing === p.url && p.instead && p.instead !== p.url ? p.instead : p.url
  if (!url || url.trim() === '') return <ArtText title={p.title} className={p.className} />
  return (
    <div className={css.art + (p.className ? ' ' + p.className : '')}>
      <Image
        src={sized(url, p.size ?? 'w342')}
        alt={p.title}
        scale={p.scale ?? 'crop'}
        fallback={<ArtText title={p.title} />}
        onError={() => {
          if (url !== p.url) return
          setMissing(url)
          p.onMissing?.()
        }}
      />
    </div>
  )
}

function ArtText(p: { title: string; className?: string }): JSX.Element {
  return (
    <div className={css.artText + (p.className ? ' ' + p.className : '')}>
      <Lines max={3} className={'text-labelLarge ' + css.artTitle}>
        {p.title}
      </Lines>
    </div>
  )
}

// ---- text --------------------------------------------------------------------------------------

export function Dot(): JSX.Element {
  return <span className={css.dot} />
}

/** "2026 • 1 u 49 min • Komedie, Romantiek" */
export function MetaLine(p: { parts: ReadonlyArray<string | null | undefined>; className?: string }): JSX.Element {
  const parts = p.parts.filter((x): x is string => !!x && x.trim() !== '')
  const out: ReactNode[] = []
  parts.forEach((part, i) => {
    if (i > 0) out.push(<Dot key={'d' + i} />)
    out.push(<MetaPart key={i} text={part} />)
  })
  return <div className={css.metaLine + (p.className ? ' ' + p.className : '')}>{out}</div>
}

/** One of the facts: a Compose Text of its own, so its box is a whole number of pixels wide (kit/text). */
function MetaPart(p: { text: string }): JSX.Element {
  const box = useTextBox([p.text])
  return (
    <span ref={box} className={'text-titleMedium ' + css.metaPart}>
      {p.text}
    </span>
  )
}

export { duration } from '../Format'

/**
 * One entry in a menu bar (the top bar, and the bar inside a streaming service). The page you are on is
 * marked with a blue underline; the white fill is reserved for where the remote is right now, so the two
 * never get confused.
 */
export function NavItem(p: {
  label: string
  selected: boolean
  icon?: Sym
  description?: string
  dot?: boolean
  onClick: () => void
  focus?: FocusProps
  testId?: string
}): JSX.Element {
  const iconOnly = p.label === ''
  const box = useTextBox([p.label, p.selected])
  return (
    <Focusable
      className={css.navItem + (p.selected ? ' ' + css.navSelected : '')}
      focus={p.focus}
      onClick={p.onClick}
      aria-label={p.description ?? p.label}
      data-testid={p.testId}
    >
      <div className={css.navInner} style={{ paddingLeft: (iconOnly ? 9 : 14) * DP + 'px', paddingRight: (iconOnly ? 9 : 14) * DP + 'px' }}>
        {p.icon ? <IconPair sym={p.icon} size={iconOnly ? 20 : 17} /> : null}
        {p.icon && !iconOnly ? <span className={css.navGap} /> : null}
        {!iconOnly ? <span ref={box} className={'text-titleMedium ' + css.oneLine + (p.selected ? ' ' + css.bold : '')}>{p.label}</span> : null}
        {/* Something new in here (a new season): a small dot, like an unread mark. */}
        {p.dot ? <span className={css.navDot} /> : null}
        {/* A short underline under the word marks the page you are on. */}
        {p.selected ? <span className={css.underline} style={{ width: (iconOnly ? 14 : 22) * DP + 'px' }} /> : null}
      </div>
    </Focusable>
  )
}

/** How far the fades reach past the picture's left and bottom edge, in stage pixels. See [pictureFades]. */
export const FADE_PAST = 2

/**
 * The fades that blend the big picture (in the top-right [width] x [height] share of the screen) into the
 * page: the place and the two gradients of the box that lies over the picture. [across] and [down] are
 * stops over the whole screen, as fractions of it.
 *
 * The box is the picture's own box (`fillMaxWidth(width)` by `fillMaxHeight(height)`, whole pixels as
 * Compose makes them) and [FADE_PAST] pixels more to the left and at the bottom. Where the stage is drawn
 * at another size than 1920 x 1080 (a 720p TV, LG's Simulator, a browser window), the picture's edge falls
 * inside a screen pixel, and a fade that ended on that same edge let a hairline of the picture through.
 * Past the picture the fade is the page colour over the page colour: nothing to see, on any screen. The
 * stops are in pixels from the picture's own edges, so the gradients lie where Kotlin's lie.
 */
export function pictureFades(width: number, height: number, across: ReadonlyArray<[number, string]>, down: ReadonlyArray<[number, string]>): CSSProperties {
  // Compose: (constraints.max * fraction).roundToInt().
  const w = Math.round(stageWidth() * width)
  const h = Math.round(stageHeight() * height)
  const at = (v: number) => Math.round(v * 1000) / 1000 + 'px'
  // Kotlin: screenW = size.width / width, left = screenW - size.width; the gradient runs over the whole
  // screen width, from -left to size.width.
  const screenW = w / width
  const left = screenW - w
  const hStops = across.map(([f, c]) => c + ' ' + at(FADE_PAST + f * screenW - left)).join(', ')
  // Down: from the top of the screen (the top of the box) over the screen height, size.height / height.
  const screenH = h / height
  const vStops = down.map(([f, c]) => c + ' ' + at(f * screenH)).join(', ')
  return {
    position: 'absolute',
    right: 0,
    top: 0,
    width: w + FADE_PAST,
    height: h + FADE_PAST,
    backgroundImage: 'linear-gradient(to right, ' + hStops + '), linear-gradient(to bottom, ' + vStops + ')',
  }
}

/** How much of the floating panels is tint; the rest is the picture behind them. */
export const PANEL_ALPHA = 0.74

/**
 * The class of every side panel and pop-up frame: a card that floats off the edge of the screen,
 * rounded, tinted glass with a faint sheen and a bright rim, no blur and no shadow. Keep the remote inside
 * with `focus={floatingPanelFocus}` on its group.
 */
export const floatingPanel = css.floatingPanel
/** Beside [floatingPanel], over a page full of words, not a picture: nothing shows through. */
export const solidPanel = css.solidPanel
/** The remote stays in the panel: Down past the last line does not land on something behind it. */
export const floatingPanelFocus: FocusProps = { exit: () => Cancel }

/** For the tiles a row hands a requester to, by position. */
export type RequesterFor = (pos: number) => FocusRequester
