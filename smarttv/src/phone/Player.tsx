import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { activities, ActivityHost, type Activity } from '../kit/activity'
import { useFlow } from '../kit/hooks'
import { fitStage } from '../kit/stage'
import { LiveActivity, LivePanel } from '../player/LiveActivity'
import { PictureSize } from '../player/LiveSession'
import { clock, Playback } from '../player/Playback'
import { PlayerActivity, type TrackOption } from '../player/PlayerActivity'
import { platform } from '../platform'
import { useContainer } from '../ui/Components'
import { t, type StringKey } from '../ui/Texts'
import { useSideways } from './Hero'
import { Icon, PhoneIcon, SheetLine, SheetSection, SheetView } from './parts'
import css from './Player.module.css'

type AnyActivity = Activity<unknown>

/** Whether a player is open, and whether it is small (on top of the page) or fills the screen. */
export interface PhonePlayer {
  readonly open: boolean
  /** Small: a 16:9 box at the top, the page still under it. */
  readonly small: boolean
  readonly big: boolean
  /** The player on top (the one on screen). */
  readonly top: AnyActivity | null
  setBig(big: boolean): void
}

const NONE: PhonePlayer = { open: false, small: false, big: false, top: null, setBig: () => {} }

/** The player's state for the pages under it (PhoneApp provides it). */
export const PhonePlayerContext = createContext<PhonePlayer>(NONE)

/**
 * How a player shows on a phone, as the phone apps of the big video services do it: held upright it plays
 * small at the top, where the page's picture was, the page still under it; turned sideways (or with the full
 * screen button) it fills the screen; turned upright again it is small again.
 */
export function usePhonePlayer(): PhonePlayer {
  const stack = useFlow(activities.stack)
  const open = stack.length > 0
  const top = (open ? stack[stack.length - 1] : null) as AnyActivity | null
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
  return { open, small: open && !big, big: open && big, top, setBig }
}

/** The film player playing [key] small over its own page: the page leaves its picture out (the film is there). */
export function usePlayingHere(key: string): PlayerActivity | null {
  const p = useContext(PhonePlayerContext)
  return p.small && p.top instanceof PlayerActivity && p.top.touch.key() === key ? p.top : null
}

/**
 * The players are the TV app's (PlayerActivity, LiveActivity, TrailerActivity: Playback.ts starts them), drawn
 * on the stage, which fits a box at the top (small) or the whole screen (big). A film gets the phone's own
 * controls either way (the TV's bar is made for a remote): play and pause in the middle with a jump either
 * side, the bar to drag at the bottom, out at the top left, its options and the size at the top right. Live TV
 * keeps the TV's controls when big (its guide and channel list are there), with the size and out over them.
 */
export function PlayerLayer(): JSX.Element {
  const { open, small, big, top, setBig } = useContext(PhonePlayerContext)
  const stack = useFlow(activities.stack)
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
    // Big, the stage takes the screen's shape (turned or not) instead of leaving bars around a 16:9 picture.
    return fitStage(el, big, () => ({ w: area.clientWidth, h: area.clientHeight }))
  }, [open, big, sideways])
  // Small, a player started from the page under it takes the place of the one playing: never two, and Back
  // does not come back to the one before.
  useEffect(() => {
    if (!small || stack.length < 2) return
    for (const a of stack.slice(0, -1)) a.finish()
  }, [small, stack])
  const close = () => top?.finish()
  let controls: ReactNode = null
  if (top instanceof PlayerActivity) controls = <VodControls key={keyOf(top)} activity={top} big={big} setBig={setBig} onClose={close} />
  else if (top instanceof LiveActivity) controls = <LiveControls key={keyOf(top)} activity={top} big={big} setBig={setBig} onClose={close} />
  else if (top != null) controls = <Overlay shown big={big} left={<CloseButton big={big} onClose={close} />} right={<SizeButton big={big} setBig={setBig} />} />
  // Big on a phone held upright (an iPhone's browser cannot turn the screen itself): the film and its controls
  // a quarter turn, as if the screen had turned, so turning the phone is all that is left to do.
  const turned = big && !sideways
  return (
    <div className={'phone-player' + (small ? ' phone-player-small' : ' phone-player-big') + (turned ? ' phone-player-turned' : '')} hidden={!open}>
      <div className="phone-player-turn">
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
function Overlay(p: { shown: boolean; big: boolean; left: ReactNode; right: ReactNode; center?: ReactNode; bottom?: ReactNode }): JSX.Element {
  return (
    <div className={css.overlay + (p.big ? ' ' + css.big : '') + (p.shown ? ' ' + css.shown : '')} data-testid="phone-controls">
      <div className={css.scrim} />
      <div className={css.top}>
        {p.left}
        <span className={css.space} />
        {p.right}
      </div>
      {p.center ? (
        <div className={css.center}>
          <div className={css.row}>{p.center}</div>
        </div>
      ) : null}
      {p.bottom ? <div className={css.bottom}>{p.bottom}</div> : null}
    </div>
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

function VodControls(p: { activity: PlayerActivity; big: boolean; setBig: (big: boolean) => void; onClose: () => void }): JSX.Element {
  const { ui, touch } = p.activity
  const visible = useFlow(ui.visible)
  const playing = useFlow(ui.playing)
  const buffering = useFlow(ui.buffering)
  const position = useFlow(ui.position)
  const duration = useFlow(ui.duration)
  const scrubTo = useFlow(ui.scrubTo)
  const stillWatching = useFlow(ui.stillWatching)
  const options = useFlow(ui.tracksOpen)
  const speedOpen = useFlow(ui.speedOpen)
  const setBig = p.setBig
  // "Still watching?" asks for an answer the small player has no room for: the whole screen.
  useEffect(() => {
    if (stillWatching) setBig(true)
  }, [stillWatching, setBig])
  // The TV's speed panel is not drawn on a phone: speed is in the options.
  useEffect(() => {
    if (speedOpen) {
      ui.speedOpen.value = false
      ui.tracksOpen.value = true
    }
  }, [speedOpen, ui])
  const [drag, setDrag] = useState<number | null>(null)
  const at = drag ?? scrubTo ?? position
  const seek = () => {
    if (drag != null) touch.seekTo(drag)
    setDrag(null)
  }
  const shown = (visible || drag != null) && !stillWatching && !options
  return (
    <>
      <Overlay
        shown={shown}
        big={p.big}
        left={<CloseButton big={p.big} onClose={p.onClose} />}
        right={
          <>
            <button className={css.corner} onClick={() => (ui.tracksOpen.value = true)} aria-label={t('settings')} data-testid="phone-options">
              <Icon sym="Settings" size={p.big ? 30 : 24} />
            </button>
            <SizeButton big={p.big} setBig={setBig} />
          </>
        }
        center={
          <>
            <button className={css.skip} onClick={() => touch.skip(false)} aria-label="-10">
              <PhoneIcon name="rewind" size={p.big ? 46 : 30} />
            </button>
            <button className={css.play} onClick={() => touch.toggle()} aria-label={t(playing ? 'pause' : 'play')} data-testid="phone-play">
              {buffering && !playing ? <span className={css.spinner} /> : <PhoneIcon name={playing ? 'pause' : 'play'} size={p.big ? 58 : 38} />}
            </button>
            <button className={css.skip} onClick={() => touch.skip(true)} aria-label="+10">
              <PhoneIcon name="forward" size={p.big ? 46 : 30} />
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
            </>
          ) : null
        }
      />
      {options ? <VodOptions activity={p.activity} /> : null}
    </>
  )
}

/**
 * The film's options as a sheet from the bottom, the lines of the TV's side panel: its versions, subtitles
 * (with the ones other versions have and OpenSubtitles'), audio and speed. A choice closes it; so does the
 * phone's Back (the player's own Back closes its panel).
 */
function VodOptions(p: { activity: PlayerActivity }): JSX.Element {
  const { ui, touch } = p.activity
  const versions = useFlow(ui.versions)
  const text = useFlow(ui.text)
  const audio = useFlow(ui.audio)
  const useRegular = useFlow(ui.useRegular)
  const otherSubs = useFlow(ui.otherSubs)
  const searchOnline = useFlow(ui.searchOnline)
  const results = useFlow(ui.onlineResults)
  const searching = useFlow(ui.onlineSearching)
  const speed = useFlow(ui.speed)
  const [allText, setAllText] = useState(false)
  const [allAudio, setAllAudio] = useState(false)
  const close = () => {
    ui.tracksOpen.value = false
  }
  const pick = (o: TrackOption) => () => {
    o.select()
    close()
  }
  const section = (title: StringKey, all: readonly TrackOption[], open: boolean, onOpen: () => void, testId: string): ReactNode => {
    if (all.length === 0) return null
    const shown = all.filter((it) => open || !it.folded || it.selected)
    const hidden = all.length - shown.length
    return (
      <>
        <SheetSection title={t(title)} />
        {shown.map((o, i) => (
          <SheetLine key={i + '/' + o.label} label={o.label} detail={o.detail} on={o.selected} onTap={pick(o)} testId={testId} />
        ))}
        {hidden > 0 ? <SheetLine label={t('more_languages', hidden)} on={null} onTap={onOpen} /> : null}
      </>
    )
  }
  const speeds = Playback.SPEEDS.filter((s) => touch.speeds().indexOf(s) >= 0)
  return (
    <SheetView title={t('settings')} onClose={close} testId="phone-options-sheet">
      {versions.length > 1 ? section('version', versions, true, () => {}, 'option-version') : null}
      {section('subtitles', text, allText, () => setAllText(true), 'option-subtitles')}
      {useRegular !== null ? <SheetLine label={useRegular.label} on={false} onTap={pick(useRegular)} /> : null}
      {section('in_other_versions', otherSubs, true, () => {}, 'option-other')}
      {searchOnline !== null ? (
        results === null ? (
          <SheetLine label={t('search_online')} on={null} onTap={searchOnline} />
        ) : (
          <>
            <SheetSection title={t('opensubtitles')} />
            {searching ? <SheetLine label={t('searching_online')} on={false} onTap={() => {}} /> : null}
            {!searching && results.length === 0 ? <SheetLine label={t('online_none_found')} on={false} onTap={() => {}} /> : null}
            {!searching ? results.map((o, i) => <SheetLine key={'os/' + i} label={o.label} detail={o.detail} on={false} onTap={pick(o)} />) : null}
          </>
        )
      ) : null}
      {section('audio', audio.length > 1 ? audio : [], allAudio, () => setAllAudio(true), 'option-audio')}
      {speeds.length > 1 ? (
        <>
          <SheetSection title={t('speed')} />
          {speeds.map((s) => (
            <SheetLine
              key={s}
              label={s === 1 ? t('speed_normal') : Playback.speedLabel(s)}
              on={s === speed}
              onTap={() => {
                touch.setSpeed(s)
                close()
              }}
            />
          ))}
        </>
      ) : null}
    </SheetView>
  )
}

/**
 * Live TV, small and big: the phone's own controls, as the film's: play and pause in the middle with 30 seconds
 * back and ahead (the TV's pause and rewind of live), LIVE or Back to live with what is on under it, the
 * options as a sheet. The TV's bar and settings panel are not drawn on a phone (phone.css); its other panels
 * (the guide, the channel list, a programme's info) still are, full screen, with a cross to close them.
 */
function LiveControls(p: { activity: LiveActivity; big: boolean; setBig: (big: boolean) => void; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const session = c.liveSession
  const ui = p.activity.ui
  const panel = useFlow(ui.panel)
  const bar = useFlow(ui.bar)
  const banner = useFlow(ui.banner)
  const current = useFlow(session.state.current)
  const programmes = useFlow(session.state.programmes)
  const paused = useFlow(session.state.paused)
  const behind = useFlow(session.state.behind)
  const replay = useFlow(session.state.replay)
  const buffering = useFlow(session.state.buffering)
  const setBig = p.setBig
  // Every panel but the settings (the phone's sheet) is the TV's own: the guide, the channel list, the
  // programme's info, a match, search. They need the whole screen, and a cross to close them.
  const tvPanel = panel !== LivePanel.NONE && panel !== LivePanel.SETTINGS
  useEffect(() => {
    if (tvPanel) setBig(true)
  }, [tvPanel, setBig])
  const now = Date.now()
  const on = replay ?? programmes.find((it) => it.start <= now && it.stop > now) ?? null
  const press = (action: () => void) => () => {
    action()
    p.activity.showBar()
  }
  const live = !behind && replay === null
  return (
    <>
      <Overlay
        shown={(bar || banner || paused) && panel === LivePanel.NONE}
        big={p.big}
        left={<CloseButton big={p.big} onClose={p.onClose} />}
        right={
          <>
            <button className={css.corner} onClick={() => p.activity.open(LivePanel.SETTINGS)} aria-label={t('settings')} data-testid="phone-options">
              <Icon sym="Settings" size={p.big ? 30 : 24} />
            </button>
            <SizeButton big={p.big} setBig={setBig} />
          </>
        }
        center={
          <>
            <button className={css.skip} onClick={press(() => session.skip(-30_000))} aria-label={t('back_30')}>
              <PhoneIcon name="rewind" size={p.big ? 46 : 30} />
            </button>
            <button className={css.play} onClick={press(() => session.togglePause())} aria-label={t(paused ? 'play' : 'pause')} data-testid="phone-play">
              {buffering && !paused ? <span className={css.spinner} /> : <PhoneIcon name={paused ? 'play' : 'pause'} size={p.big ? 58 : 38} />}
            </button>
            {/* Ahead only when behind: there is nothing after the live moment. */}
            <button className={css.skip + (live ? ' ' + css.off : '')} onClick={press(() => session.skip(30_000))} aria-label={t('forward_30')} disabled={live}>
              <PhoneIcon name="forward" size={p.big ? 46 : 30} />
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
            <span className={css.liveName}>{[current?.name ?? null, on?.title ?? null].filter((x): x is string => x != null).join(' · ')}</span>
          </span>
        }
      />
      {panel === LivePanel.SETTINGS ? <LiveOptions activity={p.activity} /> : null}
      {tvPanel ? (
        <button className={css.panelClose} onClick={() => p.activity.close()} aria-label={t('back')} data-testid="phone-panel-close">
          <PhoneIcon name="close" size={28} />
        </button>
      ) : null}
    </>
  )
}

/**
 * Live TV's options as a sheet, the lines of the TV's settings panel: the channel's versions, sound,
 * subtitles and picture size. A choice closes it; so does the phone's Back (the TV player closes its panel).
 */
function LiveOptions(p: { activity: LiveActivity }): JSX.Element {
  const c = useContainer()
  const session = c.liveSession
  const versions = useFlow(session.state.versions)
  const version = useFlow(session.state.version)
  const audio = useFlow(session.state.audio)
  const text = useFlow(session.state.text)
  const size = useFlow(session.state.size)
  const close = () => p.activity.close()
  const tracks = (title: StringKey, list: readonly TrackOption[], testId: string): ReactNode =>
    list.length === 0 ? null : (
      <>
        <SheetSection title={t(title)} />
        {list.map((o, i) => (
          <SheetLine
            key={i + '/' + o.label}
            label={o.label}
            detail={o.detail}
            on={o.selected}
            testId={testId}
            onTap={() => {
              o.select()
              close()
            }}
          />
        ))}
      </>
    )
  return (
    <SheetView title={t('settings')} onClose={close} testId="phone-options-sheet">
      {versions.length > 1 ? (
        <>
          <SheetSection title={t('version')} />
          {versions.map((v, i) => (
            <SheetLine
              key={i + '/' + v.label}
              label={v.label}
              on={v === version}
              testId="option-version"
              onTap={() => {
                session.chooseVersion(v)
                close()
              }}
            />
          ))}
        </>
      ) : null}
      {tracks('sound', audio.length > 1 ? audio : [], 'option-audio')}
      {tracks('subtitles', text, 'option-subtitles')}
      <SheetSection title={t('picture')} />
      {PictureSize.entries.map((it) => (
        <SheetLine
          key={it.name}
          label={t(it.label)}
          detail={it.detail ? t(it.detail) : undefined}
          on={it === size}
          onTap={() => {
            session.setSize(it)
            close()
          }}
        />
      ))}
    </SheetView>
  )
}
