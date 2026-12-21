import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { activities, ActivityHost, type Activity } from '../kit/activity'
import { useFlow } from '../kit/hooks'
import { fitStage } from '../kit/stage'
import { LiveActivity, LivePanel } from '../player/LiveActivity'
import { clock } from '../player/Playback'
import { PlayerActivity } from '../player/PlayerActivity'
import { platform } from '../platform'
import { useContainer } from '../ui/Components'
import { t } from '../ui/Texts'
import { useSideways } from './Featured'
import { PhoneIcon } from './parts'
import css from './Player.module.css'

type AnyActivity = Activity<unknown>

/** Whether a player is open, and whether it is small (on top of the page) or fills the screen. */
export interface PhonePlayer {
  readonly open: boolean
  /** Small: a 16:9 box at the top, the page still under it. */
  readonly small: boolean
  readonly big: boolean
  setBig(big: boolean): void
}

/**
 * How a player shows on a phone, as the phone apps of the big video services do it: held upright it plays
 * small at the top, with the page it was started from still under it; turned sideways (or with the full
 * screen button) it fills the screen with the TV's own controls; turned upright again it is small again.
 */
export function usePhonePlayer(): PhonePlayer {
  const open = useFlow(activities.stack).length > 0
  const sideways = useSideways()
  const [big, setBig] = useState(sideways)
  // A player that opens: small on a phone held upright, the whole screen on one held sideways.
  const wasOpen = useRef(open)
  useLayoutEffect(() => {
    if (open && !wasOpen.current) setBig(sideways)
    wasOpen.current = open
  }, [open, sideways])
  // Turning the phone: sideways is the whole screen, upright small again.
  useEffect(() => setBig(sideways), [sideways])
  return { open, small: open && !big, big: open && big, setBig }
}

/**
 * The players are the TV app's (PlayerActivity, LiveActivity, TrailerActivity: Playback.ts starts them), drawn
 * on the stage. Small, the stage fits a box at the top and the phone's own touch controls lie over it (the
 * TV's are far too small there); big, it fills the screen, held sideways where the phone can
 * (Platform.holdSideways), with the TV's controls and a way back to small and out.
 */
export function PlayerLayer(p: { player: PhonePlayer }): JSX.Element {
  const { open, small, big, setBig } = p.player
  const stack = useFlow(activities.stack)
  const top = (stack.length > 0 ? stack[stack.length - 1] : null) as AnyActivity | null
  const sideways = useSideways()
  const box = useRef<HTMLDivElement | null>(null)
  const stage = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!big) return
    platform.holdSideways?.(true)
    return () => platform.holdSideways?.(false)
  }, [big])
  useLayoutEffect(() => {
    const el = stage.current
    const area = box.current
    if (!open || !el || !area) return
    return fitStage(el, big && sideways, () => ({ w: area.clientWidth, h: area.clientHeight }))
  }, [open, big, sideways])
  // Small, a player started from the page under it takes the place of the one playing: never two, and Back
  // does not come back to the one before.
  useEffect(() => {
    if (!small || stack.length < 2) return
    for (const a of stack.slice(0, -1)) a.finish()
  }, [small, stack])
  const close = () => top?.finish()
  return (
    <div className={'phone-player' + (small ? ' phone-player-small' : '')} hidden={!open}>
      <div className="phone-player-box" ref={box}>
        <div id="stage" ref={stage}>
          <ActivityHost />
        </div>
      </div>
      {top != null && small ? <SmallControls key={keyOf(top)} activity={top} onBig={() => setBig(true)} onClose={close} /> : null}
      {top != null && big ? <BigButtons activity={top} onSmall={() => setBig(false)} onClose={close} /> : null}
    </div>
  )
}

/** A number of its own for each player that opens: its controls start afresh. */
const keys = new WeakMap<object, number>()
let lastKey = 0
function keyOf(a: object): number {
  let k = keys.get(a)
  if (k === undefined) keys.set(a, (k = ++lastKey))
  return k
}

/** The controls over the small player: what the activity is decides what they offer. */
function SmallControls(p: { activity: AnyActivity; onBig: () => void; onClose: () => void }): JSX.Element {
  const a = p.activity
  if (a instanceof PlayerActivity) return <VodControls activity={a} onBig={p.onBig} onClose={p.onClose} />
  if (a instanceof LiveActivity) return <LiveControls activity={a} onBig={p.onBig} onClose={p.onClose} />
  return <Overlay onBig={p.onBig} onClose={p.onClose} playing />
}

/**
 * The phone's own controls over a small player: a tap shows them, a tap beside the buttons puts them away,
 * and they go by themselves a few seconds after the last tap while it plays. Close at the top left, full
 * screen at the top right, [center] and [bottom] for the kind of player.
 */
function Overlay(p: { onBig: () => void; onClose: () => void; playing: boolean; center?: ReactNode; bottom?: ReactNode }): JSX.Element {
  const [shown, setShown] = useState(true)
  const [touched, setTouched] = useState(0)
  useEffect(() => {
    if (!shown || !p.playing) return
    const timer = setTimeout(() => setShown(false), 3500)
    return () => clearTimeout(timer)
  }, [shown, p.playing, touched])
  // A tap on a button is the button's: it keeps the controls a little longer.
  const keep = (f: () => void) => (e: MouseEvent) => {
    e.stopPropagation()
    setTouched((n) => n + 1)
    f()
  }
  return (
    <div className={css.overlay + (shown ? ' ' + css.shown : '')} onClick={() => setShown((s) => !s)} data-testid="phone-controls">
      <div className={css.scrim} />
      <button className={css.corner + ' ' + css.left} onClick={keep(p.onClose)} aria-label={t('back')} data-testid="phone-close">
        <PhoneIcon name="down" size={30} />
      </button>
      <button className={css.corner + ' ' + css.right} onClick={keep(p.onBig)} aria-label={t('picture_size')} data-testid="phone-big">
        <PhoneIcon name="fullscreen" size={26} />
      </button>
      {p.center ? <div className={css.center} onClick={(e) => e.stopPropagation()}>{wrapButtons(p.center, () => setTouched((n) => n + 1))}</div> : null}
      {p.bottom ? <div className={css.bottom} onClick={(e) => e.stopPropagation()}>{p.bottom}</div> : null}
    </div>
  )
}

/** Taps in the middle row count as use: the controls stay a little longer. */
function wrapButtons(children: ReactNode, touched: () => void): ReactNode {
  return <div className={css.row} onClickCapture={touched}>{children}</div>
}

function VodControls(p: { activity: PlayerActivity; onBig: () => void; onClose: () => void }): JSX.Element {
  const { ui, touch } = p.activity
  const playing = useFlow(ui.playing)
  const buffering = useFlow(ui.buffering)
  const position = useFlow(ui.position)
  const duration = useFlow(ui.duration)
  const scrubTo = useFlow(ui.scrubTo)
  const stillWatching = useFlow(ui.stillWatching)
  const onBig = p.onBig
  // "Still watching?" asks for an answer the small player has no room for: the whole screen.
  useEffect(() => {
    if (stillWatching) onBig()
  }, [stillWatching, onBig])
  const [drag, setDrag] = useState<number | null>(null)
  const at = drag ?? scrubTo ?? position
  return (
    <Overlay
      onBig={p.onBig}
      onClose={p.onClose}
      playing={playing && drag == null}
      center={
        <>
          <button className={css.skip} onClick={() => touch.skip(false)} aria-label="-10">
            <PhoneIcon name="rewind" size={30} />
          </button>
          <button className={css.play} onClick={() => touch.toggle()} aria-label={t(playing ? 'pause' : 'play')} data-testid="phone-play">
            {buffering && !playing ? <span className={css.spinner} /> : <PhoneIcon name={playing ? 'pause' : 'play'} size={38} />}
          </button>
          <button className={css.skip} onClick={() => touch.skip(true)} aria-label="+10">
            <PhoneIcon name="forward" size={30} />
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
              onChange={(e) => setDrag(Number(e.target.value))}
              onPointerUp={() => {
                if (drag != null) touch.seekTo(drag)
                setDrag(null)
              }}
              onTouchEnd={() => {
                if (drag != null) touch.seekTo(drag)
                setDrag(null)
              }}
              data-testid="phone-seek"
            />
            <span className={css.time}>{clock(duration)}</span>
          </>
        ) : null
      }
    />
  )
}

function LiveControls(p: { activity: LiveActivity; onBig: () => void; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const panel = useFlow(p.activity.ui.panel)
  const current = useFlow(c.liveSession.state.current)
  const programmes = useFlow(c.liveSession.state.programmes)
  const onBig = p.onBig
  // The guide, the channel list, settings: the TV's panels need the whole screen.
  useEffect(() => {
    if (panel !== LivePanel.NONE) onBig()
  }, [panel, onBig])
  const now = Date.now()
  const on = programmes.find((it) => it.start <= now && it.stop > now) ?? null
  return (
    <Overlay
      onBig={p.onBig}
      onClose={p.onClose}
      playing
      bottom={
        <span className={css.liveLine}>
          <span className={css.live}>{t('live_badge')}</span>
          <span className={css.liveName}>{[current?.name ?? null, on?.title ?? null].filter((x): x is string => x != null).join(' · ')}</span>
        </span>
      }
    />
  )
}

/**
 * Over the full-screen player, with the TV's controls: back to small at the top right, and out at the top
 * left. They show while the TV's controls do (a tap brings those).
 */
function BigButtons(p: { activity: AnyActivity; onSmall: () => void; onClose: () => void }): JSX.Element {
  const a = p.activity
  if (a instanceof PlayerActivity) return <VodBig a={a} onSmall={p.onSmall} onClose={p.onClose} />
  if (a instanceof LiveActivity) return <LiveBig a={a} onSmall={p.onSmall} onClose={p.onClose} />
  return <BigCorners shown onSmall={p.onSmall} onClose={p.onClose} />
}

function VodBig(p: { a: PlayerActivity; onSmall: () => void; onClose: () => void }): JSX.Element {
  const visible = useFlow(p.a.ui.visible)
  return <BigCorners shown={visible} onSmall={p.onSmall} onClose={p.onClose} />
}

function LiveBig(p: { a: LiveActivity; onSmall: () => void; onClose: () => void }): JSX.Element {
  const bar = useFlow(p.a.ui.bar)
  const banner = useFlow(p.a.ui.banner)
  return <BigCorners shown={bar || banner} onSmall={p.onSmall} onClose={p.onClose} />
}

function BigCorners(p: { shown: boolean; onSmall: () => void; onClose: () => void }): JSX.Element {
  return (
    <div className={css.big + (p.shown ? ' ' + css.shown : '')}>
      <button className={css.corner + ' ' + css.left + ' ' + css.bigButton} onClick={p.onClose} aria-label={t('back')} data-testid="phone-close">
        <PhoneIcon name="back" size={28} />
      </button>
      <button className={css.corner + ' ' + css.right + ' ' + css.bigButton} onClick={p.onSmall} aria-label={t('picture_size')} data-testid="phone-small">
        <PhoneIcon name="fullscreenExit" size={28} />
      </button>
    </div>
  )
}
