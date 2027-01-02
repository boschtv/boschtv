import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { activities, ActivityHost, type Activity } from '../kit/activity'
import { backdrop } from '../data/Catalog'
import { MutableStateFlow } from '../kit/flow'
import { useFlow, useLaunched } from '../kit/hooks'
import { fitStage } from '../kit/stage'
import { ClipActivity } from '../player/ClipActivity'
import { LiveActivity, LivePanel } from '../player/LiveActivity'
import { PictureSize } from '../player/LiveSession'
import { clock, Playback } from '../player/Playback'
import { PlayerActivity, type TrackOption } from '../player/PlayerActivity'
import { platform } from '../platform'
import type { Engine, SmallWindow } from '../player/engine/Engine'
import { FILM_MOVES } from '../player/engine/NativeEngine'
import { useContainer } from '../ui/Components'
import { t, type StringKey } from '../ui/Texts'
import { dragArea, PINCHED, SKIPPED } from './gestures'
import { useSideways } from './Hero'
import { FILM_MOVES_TO, followFilm } from './underFilm'
import { firstPicture, Icon, PhoneIcon, SheetLine, SheetSection, SheetView, TopPicture } from './parts'
import { LiveChannelsPanel, LiveGuidePanel, LiveMenu, LiveTracksPanel, LiveVersionsPanel, PicturePanel, type LivePanelName, LiveCamerasPanel, LiveMomentsPanel, LiveOthersPanel, LiveSportPanel, useSport } from './LivePanels'
import { ElsewhereSheet, EpisodesPanel, SpeedPanel, TracksPanel, VersionsPanel, VodMenu, type VodPanel } from './PlayerPanels'
import css from './Player.module.css'

type AnyActivity = Activity<unknown>

/** Whether a player is open, and whether it is small (on top of the page) or fills the screen. */
export interface PhonePlayer {
  readonly open: boolean
  /** Small: a 16:9 box at the top, the page still under it. */
  readonly small: boolean
  readonly big: boolean
  /** Whether the phone is held sideways: always told together with [big]. */
  readonly sideways: boolean
  /** The player on top (the one on screen). */
  readonly top: AnyActivity | null
  setBig(big: boolean): void
}

const NONE: PhonePlayer = { open: false, small: false, big: false, sideways: false, top: null, setBig: () => {} }

/** The player's state for the pages under it (PhoneApp provides it). */
export const PhonePlayerContext = createContext<PhonePlayer>(NONE)

/**
 * How a player shows on a phone, as the phone apps of the big video services do it: a film or episode fills the
 * screen at once. Made small (its button, pulled down, or the phone turned upright again) it plays at the top, where
 * the page's picture was, the page still under it. Live TV and trailers start small on a phone held upright.
 */
export function usePhonePlayer(): PhonePlayer {
  const stack = useFlow(activities.stack)
  const open = stack.length > 0
  const top = (open ? stack[stack.length - 1] : null) as AnyActivity | null
  const sideways = useSideways()
  const [big, setBigNow] = useState(sideways)
  const waiting = useRef(0)
  // A player that opens: a film has the whole screen, also one started while another plays small; the others on a
  // phone held sideways. In the same render, so it is never small first.
  const [shown, setShown] = useState<AnyActivity | null>(null)
  if (shown !== top) {
    setShown(top)
    if (top instanceof PlayerActivity) setBigNow(true)
    else if (shown === null) setBigNow(sideways)
  }
  const isSideways = useRef(sideways)
  isSideways.current = sideways
  useEffect(() => {
    clearTimeout(waiting.current)
    if (top instanceof PlayerActivity && !isSideways.current) platform.turnScreen?.('wide')
  }, [top])
  // Turning the phone: sideways is the whole screen, upright small again. In the same render, so the player is never
  // big or small the old way on a screen that has turned (it would grow from the one to the other).
  const [turned, setTurned] = useState(sideways)
  if (turned !== sideways) {
    setTurned(sideways)
    setBigNow(sideways)
  }
  // The full screen button. The app turns the screen itself where it can, also with the phone's turning locked, so
  // that what the phone draws over the film (the volume) stands as the film does; the player follows the screen.
  useEffect(() => () => clearTimeout(waiting.current), [sideways, open])
  const setBig = useCallback((on: boolean) => {
    clearTimeout(waiting.current)
    if (on === sideways) {
      if (!on) platform.turnScreen?.('free')
      return setBigNow(on)
    }
    if (platform.turnScreen?.(on ? 'wide' : 'upright') !== true) return setBigNow(on)
    // It did not turn: then only the player does.
    waiting.current = window.setTimeout(() => setBigNow(on), TURN_WAIT_MS)
  }, [sideways])
  // Without a player the phone is held as it is.
  useEffect(() => (open ? () => void platform.turnScreen?.('free') : undefined), [open])
  return { open, small: open && !big, big: open && big, sideways, top, setBig }
}

/** The film player playing [key] small over its own page: the page leaves its picture out (the film is there). */
export function usePlayingHere(key: string): PlayerActivity | null {
  const p = useContext(PhonePlayerContext)
  return p.small && p.top instanceof PlayerActivity && p.top.touch.key() === key ? p.top : null
}

/**
 * The picture of the film that plays small, in its place at the top: seen when the film is pulled down, and just
 * where its page has it once the film is gone. Part of the pages, so it keeps clear of the film as they do (underFilm.ts).
 */
export function UnderFilm(): JSX.Element | null {
  const { top } = useContext(PhonePlayerContext)
  const c = useContainer()
  const key = top instanceof PlayerActivity ? top.touch.key() : null
  const [found, setFound] = useState<{ key: string; picture: string | null } | null>(null)
  useLaunched(async (s) => {
    if (key === null) return
    const title = await s.guard(c.catalog.title(key))
    setFound({ key, picture: title === null ? null : firstPicture(backdrop(title), title.poster) })
  }, [key])
  const picture = found !== null && found.key === key ? found.picture : null
  if (picture === null) return null
  return (
    <div className="phone-under-film" data-testid="under-film" aria-hidden>
      <TopPicture src={picture} />
    </div>
  )
}

/**
 * The players are the TV app's (PlayerActivity, LiveActivity, TrailerActivity: Playback.ts starts them), drawn
 * on the stage, which fits a box at the top (small) or the whole screen (big). A film gets the phone's own
 * controls either way (the TV's bar is made for a remote): play and pause in the middle with a jump either
 * side, the bar to drag at the bottom, out at the top left, its options and the size at the top right. Live TV
 * keeps the TV's controls when big (its guide and channel list are there), with the size and out over them.
 */
export function PlayerLayer(): JSX.Element {
  const { open, small, big, sideways, top, setBig } = useContext(PhonePlayerContext)
  const stack = useFlow(activities.stack)
  const box = useRef<HTMLDivElement | null>(null)
  const stage = useRef<HTMLDivElement | null>(null)
  const session = useContainer().liveSession
  const wasFilled = useRef(false)
  const [zoomed, setZoomed] = useState(false)
  useEffect(() => {
    if (!big) return
    platform.holdSideways?.(true)
    return () => platform.holdSideways?.(false)
  }, [big])
  useLayoutEffect(() => {
    const el = stage.current
    const area = box.current
    if (!open || !el || !area) return
    // Big, the stage takes the screen's shape (turned or not) instead of leaving bars around a 16:9 picture.
    const fit = () => fitStage(el, big, () => ({ w: area.clientWidth, h: area.clientHeight }))
    let stop = fit()
    // An iPhone that turns says so before its page has the new width: the stage follows its box.
    const watch = new ResizeObserver(() => {
      stop()
      stop = fit()
    })
    watch.observe(area)
    return () => {
      watch.disconnect()
      stop()
    }
  }, [open, big, sideways, big && zoomed])
  // Between small and big the film and its controls grow and turn from the one place to the other. A turned
  // phone turns the screen itself, with a movement of its own.
  const player = useRef<HTMLDivElement | null>(null)
  const turn = useRef<HTMLDivElement | null>(null)
  useEffect(() => (player.current ? dragArea(player.current) : undefined), [])
  const was = useRef<{ place: FilmPlace; big: boolean; sideways: boolean } | null>(null)
  const moved = useRef(false)
  if (!open) moved.current = false
  useLayoutEffect(() => {
    const area = box.current
    const el = turn.current
    if (!open || !area || !el || !player.current) {
      was.current = null
      return
    }
    const before = was.current
    const dragged = new DOMMatrix(getComputedStyle(player.current).transform)
    const place = filmPlace(el, area, big && !sideways)
    was.current = { place, big, sideways }
    if (before === null || before.big === big || before.sideways !== sideways) return
    // Where a finger left it is where it starts.
    player.current.style.transition = ''
    player.current.style.transform = ''
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    window.dispatchEvent(new CustomEvent<number>(FILM_MOVES, { detail: MOVE_MS }))
    const from = { ...before.place, x: before.place.x + dragged.e, y: before.place.y + dragged.f }
    const at = (p: FilmPlace) => `translate(${p.x}px, ${p.y}px) rotate(${p.angle}deg) scale(${p.width / place.width}) translate(${-place.boxX}px, ${-place.boxY}px)`
    const run = el.animate([{ transformOrigin: '0 0', transform: at(from) }, { transformOrigin: '0 0', transform: at(place) }], { duration: MOVE_MS, easing: 'cubic-bezier(0.3, 0, 0.1, 1)' })
    // Going small, the page is behind it all the way; going big, the pages are gone at once (phone.css).
    document.body.setAttribute(FILM_MOVES_TO, big ? 'big' : 'small')
    followFilm()
    const done = () => document.body.removeAttribute(FILM_MOVES_TO)
    run.onfinish = done
    return () => {
      run.cancel()
      done()
    }
  }, [open, big, sideways])
  if (big) moved.current = true
  // A player started from the page under it (or an episode from the player's list) takes the place of the one
  // playing: never two, and Back does not come back to the one before.
  // (A match's clip opens over live TV and goes back to it: that one stays.)
  useEffect(() => {
    if (stack.length < 2 || stack[stack.length - 1] instanceof ClipActivity) return
    for (const a of stack.slice(0, -1)) a.finish()
  }, [stack])
  // Pinched out, the film fills the screen to its edges, cutting off what sticks out; the next film too.
  useEffect(() => {
    const pinched = (e: Event) => setZoomed((e as CustomEvent<boolean>).detail)
    window.addEventListener(PINCHED, pinched)
    return () => window.removeEventListener(PINCHED, pinched)
  }, [])
  const filled = big && zoomed
  useEffect(() => {
    if (top instanceof PlayerActivity) top.touch.fill(filled)
    else if (top instanceof LiveActivity && filled !== (session.state.size.value === PictureSize.ZOOM)) {
      // Only what the pinch did is taken back: another size chosen in the menu stays.
      if (filled || wasFilled.current) session.setSize(filled ? PictureSize.ZOOM : PictureSize.ORIGINAL)
    }
    wasFilled.current = filled
  }, [top, filled, session])
  const close = () => top?.finish()
  let controls: ReactNode = null
  if (top instanceof PlayerActivity) controls = <VodControls key={keyOf(top)} activity={top} big={big} setBig={setBig} onClose={close} />
  else if (top instanceof LiveActivity) controls = <LiveControls key={keyOf(top)} activity={top} big={big} setBig={setBig} onClose={close} />
  else if (top != null) controls = <Overlay shown big={big} left={<CloseButton big={big} onClose={close} />} right={big ? <SizeButton big={big} setBig={setBig} /> : null} bottom={big ? undefined : <SizeAtEnd setBig={setBig} />} />
  // Big on a phone held upright (an iPhone's browser cannot turn the screen itself): the film and its controls
  // a quarter turn, as if the screen had turned, so turning the phone is all that is left to do.
  const turned = big && !sideways
  return (
    <div className={'phone-player' + (small ? ' phone-player-small' : ' phone-player-big') + (turned ? ' phone-player-turned' : '') + (filled ? ' phone-player-zoomed' : '') + (moved.current ? ' phone-player-moved' : '')} hidden={!open} ref={player}>
      <div className="phone-player-turn" ref={turn}>
        <div className="phone-player-box" ref={box}>
          <div id="stage" ref={stage}>
            <ActivityHost />
          </div>
        </div>
        {controls}
      </div>
    </div>
  )
}

/** By then the phone has turned its screen, or it is not going to. */
const TURN_WAIT_MS = 900

/** How long the film takes from small to big and back. */
const MOVE_MS = 380

/** Where the film is on the screen (its middle, how wide, how far turned), and its box' middle inside what turns. */
interface FilmPlace {
  x: number
  y: number
  width: number
  angle: number
  boxX: number
  boxY: number
}

function filmPlace(turn: HTMLElement, box: HTMLElement, turned: boolean): FilmPlace {
  const w = box.clientWidth
  const h = box.clientHeight
  const boxX = box.offsetLeft + w / 2
  const boxY = box.offsetTop + h / 2
  // A quarter turn clockwise (phone.css): what was up is right.
  return { x: turned ? turn.offsetHeight - boxY : boxX, y: turned ? boxX : boxY, width: Math.max(1, Math.min(w, (h * 16) / 9)), angle: turned ? 90 : 0, boxX, boxY }
}

/** A number of its own for each player that opens: its controls start afresh. */
const keys = new WeakMap<object, number>()
let lastKey = 0
function keyOf(a: object): number {
  let k = keys.get(a)
  if (k === undefined) keys.set(a, (k = ++lastKey))
  return k
}

/**
 * The phone's controls over a player. They do not take taps themselves: a tap on the picture goes to the
 * player, which shows or hides its controls as on the TV (and keeps them while paused), and [shown] follows
 * that. Only the buttons and the bar take taps, while they show.
 */
function Overlay(p: { shown: boolean; busy?: boolean; big: boolean; left: ReactNode; right: ReactNode; title?: ReactNode; center?: ReactNode; bottom?: ReactNode; actions?: ReactNode }): JSX.Element {
  return (
    <div className={css.overlay + (p.big ? ' ' + css.big : '') + (p.shown ? ' ' + css.shown : '')} data-testid="phone-controls">
      <div className={css.scrim} />
      {p.busy ? (
        <div className={css.busy} data-testid="phone-busy">
          <span className={css.spinner} />
        </div>
      ) : null}
      <div className={css.top}>
        {p.left}
        {p.title ? <span className={css.heading}>{p.title}</span> : <span className={css.space} />}
        {p.right}
      </div>
      {p.center ? (
        <div className={css.center}>
          <div className={css.row}>{p.center}</div>
        </div>
      ) : null}
      {p.bottom || p.actions ? (
        <div className={css.foot}>
          {p.bottom ? <div className={css.bottom}>{p.bottom}</div> : null}
          {p.actions ? <div className={css.actions}>{p.actions}</div> : null}
        </div>
      ) : null}
    </div>
  )
}

/** One of the labelled buttons under a big player (subtitles and audio, speed, episodes...). */
function Action(p: { icon: ReactNode; label: string; onTap: () => void; testId?: string }): JSX.Element {
  return (
    <button className={css.action} onClick={p.onTap} data-testid={p.testId}>
      {p.icon}
      <span>{p.label}</span>
    </button>
  )
}

/** What plays, at the top of a big player: the name, and for an episode its season, number and title. */
function Heading(p: { title: string; subtitle: string | null }): JSX.Element {
  return (
    <>
      <span className={css.headingTitle}>{p.title}</span>
      {p.subtitle ? <span className={css.headingSub}>{p.subtitle}</span> : null}
    </>
  )
}

function CloseButton(p: { big: boolean; onClose: () => void }): JSX.Element {
  return (
    <button className={css.corner} onClick={p.onClose} aria-label={t('back')} data-testid="phone-close">
      <PhoneIcon name={p.big ? 'back' : 'down'} size={p.big ? 32 : 30} />
    </button>
  )
}

function SizeButton(p: { big: boolean; setBig: (big: boolean) => void }): JSX.Element {
  return (
    <button className={css.corner} onClick={() => p.setBig(!p.big)} aria-label={t('picture_size')} data-testid={p.big ? 'phone-small' : 'phone-big'}>
      <PhoneIcon name={p.big ? 'fullscreenExit' : 'fullscreen'} size={p.big ? 32 : 26} />
    </button>
  )
}

const NO_WINDOW = new MutableStateFlow<SmallWindow>('no')

/** The film in a small window, which stays over the app's other screens and other apps; again: back in its place. */
function WindowButton(p: { engine: Engine; big: boolean }): JSX.Element | null {
  const is = useFlow(p.engine.smallWindow ?? NO_WINDOW)
  if (is === 'no') return null
  return (
    <button className={css.corner} onClick={() => p.engine.showSmallWindow?.(is !== 'on')} aria-label={t('small_window')} aria-pressed={is === 'on'} data-testid="phone-window">
      <PhoneIcon name="smallWindow" size={p.big ? 28 : 24} />
    </button>
  )
}

/** A double tap at a side of the picture skips ([skip]); the side says how far, adding up while the taps go on. */
function SkipTaps(p: { seconds: number; big: boolean; skip: (forward: boolean) => void }): JSX.Element | null {
  const skip = useRef(p.skip)
  skip.current = p.skip
  const [shown, setShown] = useState<{ forward: boolean; times: number } | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const skipped = (e: Event) => {
      const { forward } = (e as CustomEvent<{ forward: boolean }>).detail
      skip.current(forward)
      setShown((s) => ({ forward, times: s?.forward === forward ? s.times + 1 : 1 }))
      clearTimeout(timer)
      timer = setTimeout(() => setShown(null), 750)
    }
    window.addEventListener(SKIPPED, skipped)
    return () => {
      clearTimeout(timer)
      window.removeEventListener(SKIPPED, skipped)
    }
  }, [])
  if (shown === null) return null
  return (
    <div className={css.skipped + (p.big ? ' ' + css.skippedBig : '') + (shown.forward ? ' ' + css.skippedOn : '')} data-testid="phone-skipped">
      <span key={shown.times} className={css.skippedMark}>
        <PhoneIcon name={shown.forward ? 'forward' : 'rewind'} size={p.big ? 40 : 28} />
        <span>{(shown.forward ? '+' : '−') + shown.times * p.seconds + ' s'}</span>
      </span>
    </div>
  )
}

/** Small, the full screen button is at the bottom right, as in the phone apps of the big video services. */
function SizeAtEnd(p: { setBig: (big: boolean) => void }): JSX.Element {
  return (
    <>
      <span className={css.space} />
      <SizeButton big={false} setBig={p.setBig} />
    </>
  )
}

function VodControls(p: { activity: PlayerActivity; big: boolean; setBig: (big: boolean) => void; onClose: () => void }): JSX.Element {
  const { ui, touch } = p.activity
  const big = p.big
  const visible = useFlow(ui.visible)
  const playing = useFlow(ui.playing)
  const buffering = useFlow(ui.buffering)
  const error = useFlow(ui.error)
  const busy = buffering && error === null
  const position = useFlow(ui.position)
  const duration = useFlow(ui.duration)
  const scrubTo = useFlow(ui.scrubTo)
  const stillWatching = useFlow(ui.stillWatching)
  const elsewhere = useFlow(ui.elsewhere)
  const open = useFlow(ui.tracksOpen)
  const speedOpen = useFlow(ui.speedOpen)
  const title = useFlow(ui.title)
  const subtitle = useFlow(ui.subtitle)
  const versions = useFlow(ui.allVersions)
  const episodes = useFlow(ui.episodes)
  const next = useFlow(ui.next)
  const speed = useFlow(ui.speed)
  const setBig = p.setBig
  // Which subject is open. The TV player's own "panel open" (tracksOpen) is the flag, so that the phone's Back
  // closes it as the remote's Back closes the TV's panel.
  const [panel, setPanel] = useState<VodPanel | null>(null)
  const show = (which: VodPanel) => {
    setPanel(which)
    ui.tracksOpen.value = true
  }
  const closePanel = () => {
    ui.tracksOpen.value = false
  }
  useEffect(() => {
    if (!open) setPanel(null)
    else setPanel((was) => was ?? 'tracks')
  }, [open])
  // "Still watching?" asks for an answer the small player has no room for: the whole screen.
  useEffect(() => {
    if (stillWatching && elsewhere === null) setBig(true)
  }, [stillWatching, elsewhere, setBig])
  // The TV's speed panel is not drawn on a phone: speed is one of the phone's own subjects.
  useEffect(() => {
    if (speedOpen) {
      ui.speedOpen.value = false
      setPanel('speed')
      ui.tracksOpen.value = true
    }
  }, [speedOpen, ui])
  // Turning the phone with the list of subjects open: full screen has the row of buttons instead.
  useEffect(() => {
    if (big && panel === 'menu') closePanel()
  })
  const [drag, setDrag] = useState<number | null>(null)
  const at = drag ?? scrubTo ?? position
  const seek = () => {
    if (drag != null) touch.seekTo(drag)
    setDrag(null)
  }
  const shown = (visible || drag != null) && !stillWatching && !open
  const speeds = Playback.SPEEDS.filter((it) => touch.speeds().indexOf(it) >= 0)
  return (
    <>
      <SkipTaps seconds={10} big={big} skip={(forward) => touch.skip(forward)} />
      <Overlay
        shown={shown}
        busy={busy}
        big={big}
        left={<CloseButton big={big} onClose={p.onClose} />}
        title={big ? <Heading title={title} subtitle={subtitle} /> : undefined}
        right={
          <>
            {/* Small, the choices are behind one button; big, they are the row of buttons at the bottom. */}
            {big ? null : (
              <button className={css.corner} onClick={() => show('menu')} aria-label={t('settings')} data-testid="phone-options">
                <Icon sym="Settings" size={24} />
              </button>
            )}
            <WindowButton engine={touch.engine()} big={big} />
            {big ? <SizeButton big={big} setBig={setBig} /> : null}
          </>
        }
        center={
          <>
            <button className={css.skip} onClick={() => touch.skip(false)} aria-label="-10">
              <PhoneIcon name="rewind" size={big ? 46 : 30} />
            </button>
            <button className={css.play} onClick={() => touch.toggle()} aria-label={t(playing ? 'pause' : 'play')} data-testid="phone-play">
              {busy ? null : <PhoneIcon name={playing ? 'pause' : 'play'} size={big ? 58 : 38} />}
            </button>
            <button className={css.skip} onClick={() => touch.skip(true)} aria-label="+10">
              <PhoneIcon name="forward" size={big ? 46 : 30} />
            </button>
          </>
        }
        bottom={
          duration > 0 ? (
            <>
              <span className={css.time}>{clock(at)}</span>
              <input
                className={css.seek}
                type="range"
                min={0}
                max={duration}
                step={1000}
                value={Math.min(at, duration)}
                style={{ '--done': (Math.min(at, duration) / duration) * 100 + '%' } as CSSProperties}
                onChange={(e) => {
                  setDrag(Number(e.target.value))
                  touch.keep()
                }}
                onPointerUp={seek}
                onTouchEnd={seek}
                data-testid="phone-seek"
              />
              <span className={css.time}>{clock(duration)}</span>
              {big ? null : <SizeButton big={big} setBig={setBig} />}
            </>
          ) : big ? null : (
            <SizeAtEnd setBig={setBig} />
          )
        }
        actions={
          big ? (
            <>
              <Action icon={<Icon sym="Subtitles" size={24} />} label={t('subs_audio')} onTap={() => show('tracks')} testId="action-tracks" />
              {speeds.length > 1 ? <Action icon={<span className={css.speedMark}>{Playback.speedLabel(speed)}</span>} label={t('speed')} onTap={() => show('speed')} testId="action-speed" /> : null}
              {versions.length > 1 ? <Action icon={<Icon sym="Hd" size={24} />} label={t('version')} onTap={() => show('versions')} testId="action-versions" /> : null}
              {episodes ? <Action icon={<Icon sym="List" size={24} />} label={t('episodes')} onTap={() => show('episodes')} testId="action-episodes" /> : null}
              {next !== null ? <Action icon={<Icon sym="SkipNext" size={24} />} label={t('next_episode')} onTap={() => touch.next()} testId="action-next" /> : null}
            </>
          ) : null
        }
      />
      {panel === 'menu' ? <VodMenu activity={p.activity} show={show} onClose={closePanel} /> : null}
      {panel === 'tracks' ? <TracksPanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {panel === 'speed' ? <SpeedPanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {panel === 'versions' ? <VersionsPanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {panel === 'episodes' ? <EpisodesPanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {elsewhere !== null && !big ? <ElsewhereSheet shown={elsewhere} onHere={() => p.activity.watchHere()} onStop={p.onClose} /> : null}
    </>
  )
}

/** The TV's panels the phone has its own of. */
const OWN_PANELS: readonly LivePanel[] = [LivePanel.GUIDE, LivePanel.CHANNELS, LivePanel.MATCH, LivePanel.CAMERAS, LivePanel.OTHERS, LivePanel.MOMENTS]

/**
 * Live TV, small and big: the phone's own controls, as the film's: play and pause in the middle with 30 seconds
 * back and ahead (the TV's pause and rewind of live), LIVE or Back to live with what is on, and the choices:
 * big a row of buttons (the guide, the channel list, subtitles and sound, the picture, the versions), small
 * behind one button. The TV's bar and settings panel are not drawn on a phone (phone.css); its other panels
 * (a match, its moments, search, opened by the TV's own ways) still are, full screen, with a cross to close them.
 */
function LiveControls(p: { activity: LiveActivity; big: boolean; setBig: (big: boolean) => void; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const session = c.liveSession
  const ui = p.activity.ui
  const big = p.big
  const tvPanel = useFlow(ui.panel)
  const bar = useFlow(ui.bar)
  const banner = useFlow(ui.banner)
  const current = useFlow(session.state.current)
  const programmes = useFlow(session.state.programmes)
  const paused = useFlow(session.state.paused)
  const behind = useFlow(session.state.behind)
  const passed = useFlow(session.state.passed)
  const replay = useFlow(session.state.replay)
  const buffering = useFlow(session.state.buffering)
  const started = useFlow(session.state.started)
  const elsewhere = useFlow(session.state.elsewhere)
  const sport = useSport(p.activity)
  const problem = useFlow(session.state.problem)
  const busy = (buffering || !started) && problem === null && !paused && elsewhere === null
  const versions = useFlow(session.state.versions)
  const setBig = p.setBig
  // Which of the phone's subjects is open. The TV player's settings panel is the flag, so that the phone's
  // Back closes it as the remote's Back closes the TV's panel.
  const [panel, setPanel] = useState<LivePanelName | null>(null)
  const show = (which: LivePanelName) => {
    setPanel(which)
    if (ui.panel.value !== LivePanel.SETTINGS) p.activity.open(LivePanel.SETTINGS)
  }
  const closePanel = () => p.activity.close()
  const settings = tvPanel === LivePanel.SETTINGS
  useEffect(() => {
    if (!settings) setPanel(null)
    else setPanel((was) => was ?? (big ? 'tracks' : 'menu'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings])
  // The TV's own panels (opened from the Live TV page's tiles, or a note): the phone's instead.
  useEffect(() => {
    if (tvPanel === LivePanel.GUIDE) show('guide')
    else if (tvPanel === LivePanel.CHANNELS) show('channels')
    else if (tvPanel === LivePanel.MATCH) show('sport')
    else if (tvPanel === LivePanel.CAMERAS) show('cameras')
    else if (tvPanel === LivePanel.OTHERS) show('others')
    else if (tvPanel === LivePanel.MOMENTS) show('moments')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tvPanel])
  // Turning the phone with the list of subjects open: full screen has the row of buttons instead.
  useEffect(() => {
    if (big && panel === 'menu') closePanel()
  })
  // The TV's remaining panels (its notices, search) need the whole screen, and a cross.
  const otherPanel = tvPanel !== LivePanel.NONE && !settings && !OWN_PANELS.includes(tvPanel)
  useEffect(() => {
    if (otherPanel) setBig(true)
  }, [otherPanel, setBig])
  // The programme on screen: behind live that may be one that is over on TV.
  const now = behind ? session.position() : Date.now()
  const on = replay ?? programmes.concat(passed ?? []).find((it) => it.start <= now && it.stop > now) ?? null
  const press = (action: () => void) => () => {
    action()
    p.activity.showBar()
  }
  const live = !behind && replay === null
  const what = [current?.name ?? null, on?.title ?? null].filter((x): x is string => x != null)
  return (
    <>
      <SkipTaps seconds={30} big={big} skip={(forward) => { if (!forward || !live) session.skip(forward ? 30_000 : -30_000) }} />
      <Overlay
        busy={busy}
        shown={(bar || banner || paused) && tvPanel === LivePanel.NONE && elsewhere === null}
        big={big}
        left={<CloseButton big={big} onClose={p.onClose} />}
        title={big ? <Heading title={current?.name ?? ''} subtitle={on?.title ?? null} /> : undefined}
        right={
          <>
            {big ? null : (
              <button className={css.corner} onClick={() => show('menu')} aria-label={t('settings')} data-testid="phone-options">
                <Icon sym="Settings" size={24} />
              </button>
            )}
            <WindowButton engine={session.player} big={big} />
            {big ? <SizeButton big={big} setBig={setBig} /> : null}
          </>
        }
        center={
          <>
            <button className={css.skip} onClick={press(() => session.skip(-30_000))} aria-label={t('back_30')}>
              <PhoneIcon name="rewind" size={big ? 46 : 30} />
            </button>
            <button className={css.play} onClick={press(() => session.togglePause())} aria-label={t(paused ? 'play' : 'pause')} data-testid="phone-play">
              {busy ? null : <PhoneIcon name={paused ? 'play' : 'pause'} size={big ? 58 : 38} />}
            </button>
            {/* Ahead only when behind: there is nothing after the live moment. */}
            <button className={css.skip + (live ? ' ' + css.off : '')} onClick={press(() => session.skip(30_000))} aria-label={t('forward_30')} disabled={live}>
              <PhoneIcon name="forward" size={big ? 46 : 30} />
            </button>
          </>
        }
        bottom={
          <span className={css.liveLine}>
            {live ? (
              <span className={css.live}>{t('live_badge')}</span>
            ) : (
              <button className={css.toLive} onClick={press(() => session.goLive())} data-testid="phone-to-live">
                {t('to_live')}
              </button>
            )}
            {big ? null : <span className={css.liveName}>{what.join(' · ')}</span>}
            {big ? null : <SizeAtEnd setBig={setBig} />}
          </span>
        }
        actions={
          big ? (
            <>
              {sport.label !== null ? <Action icon={<Icon sym="Leaderboard" size={24} />} label={sport.label} onTap={() => show('sport')} testId="action-sport" /> : null}
              {sport.cameras !== null ? <Action icon={<Icon sym="Videocam" size={24} />} label={t('cameras')} onTap={() => show('cameras')} testId="action-cameras" /> : null}
              {sport.others.length > 0 || sport.commentary.length > 0 ? <Action icon={<Icon sym="SwapHoriz" size={24} />} label={t('others_button')} onTap={() => show('others')} testId="action-others" /> : null}
              {sport.moments.length > 0 ? <Action icon={<Icon sym="History" size={24} />} label={t('moments')} onTap={() => show('moments')} testId="action-moments" /> : null}
              <Action icon={<Icon sym="Calendar" size={24} />} label={t('tv_guide')} onTap={() => show('guide')} testId="action-guide" />
              <Action icon={<Icon sym="List" size={24} />} label={t('all_channels')} onTap={() => show('channels')} testId="action-channels" />
              <Action icon={<Icon sym="Subtitles" size={24} />} label={t('subs_audio')} onTap={() => show('tracks')} testId="action-tracks" />
              <Action icon={<Icon sym="AspectRatio" size={24} />} label={t('picture')} onTap={() => show('picture')} testId="action-picture" />
              {versions.length > 1 ? <Action icon={<Icon sym="Hd" size={24} />} label={t('version')} onTap={() => show('versions')} testId="action-versions" /> : null}
            </>
          ) : null
        }
      />
      {panel === 'menu' ? <LiveMenu activity={p.activity} show={show} onClose={closePanel} /> : null}
      {panel === 'guide' ? <LiveGuidePanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {panel === 'channels' ? <LiveChannelsPanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {panel === 'tracks' ? <LiveTracksPanel big={big} onClose={closePanel} /> : null}
      {panel === 'sport' ? <LiveSportPanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {panel === 'cameras' ? <LiveCamerasPanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {panel === 'others' ? <LiveOthersPanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {panel === 'moments' ? <LiveMomentsPanel activity={p.activity} big={big} onClose={closePanel} /> : null}
      {panel === 'picture' ? <PicturePanel big={big} onClose={closePanel} /> : null}
      {panel === 'versions' ? <LiveVersionsPanel big={big} onClose={closePanel} /> : null}
      {elsewhere !== null && !big ? <ElsewhereSheet shown={elsewhere} onHere={() => p.activity.watchHere()} onStop={p.onClose} /> : null}
      {otherPanel ? (
        <button className={css.panelClose} onClick={() => p.activity.close()} aria-label={t('back')} data-testid="phone-panel-close">
          <PhoneIcon name="close" size={28} />
        </button>
      ) : null}
    </>
  )
}
