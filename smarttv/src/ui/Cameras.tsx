/**
 * ui/Cameras.kt: the cameras of the race on this channel, to go from car to car.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { CameraKind, Cameras, VoiceKind, type CameraOn, type CameraSet, type RaceCamera, type RaceTeam, type Voice } from '../core/Cameras'
import type { LiveChannel } from '../data/LiveChannels'
import { Circuits, type Circuit } from '../data/sport/Circuits'
import { EventState, type SportEvent } from '../data/sport/Model'
import { RaceBoard, type RaceSpot } from '../data/sport/RaceBoard'
import { chunked } from '../kit/collections'
import type { FocusProps } from '../kit/focus/engine'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { useLaunched } from '../kit/hooks'
import { Image } from '../kit/Image'
import { VerticalScroll } from '../kit/scroll'
import { DP, px } from '../kit/stage'
import { substringBefore } from '../kit/strings'
import { dayTime } from '../player/TimelineClock'
import { PanelHeader, PanelSection, floatingPanel, floatingPanelFocus, solidPanel } from './components/Basics'
import { languageName } from './LiveHome'
import { SymIcon, type Sym } from './Sym'
import { t } from './Texts'
import css from './Cameras.module.css'

/** What a camera is called: its driver, or what it shows. */
export function cameraTitle(camera: RaceCamera): string {
  switch (camera.kind) {
    case CameraKind.DRIVER:
      return camera.driver
    case CameraKind.MAP:
      return t('camera_map')
    case CameraKind.DATA:
      return t('camera_data')
    case CameraKind.ONBOARDS:
      return t('camera_onboards')
    default:
      return t('camera_broadcast')
  }
}

export function cameraIcon(kind: CameraKind): Sym {
  return kind === CameraKind.MAP ? 'Map' : kind === CameraKind.DATA ? 'Timer' : kind === CameraKind.MAIN ? 'LiveTv' : 'Videocam'
}

/** `Ink.Muted`, for what mixes it with other colours. */
const MUTED = '#9098b8'

/** How long the panel stays after a camera was picked and no key follows: long enough to pick another one. */
const STAY_MS = 5_000

/** The commentary of a broadcast, in the viewer's own words: "Nederlands", "International", "Olav Mol". */
export function voiceTitle(voice: Voice): string {
  switch (voice.kind) {
    case VoiceKind.LANGUAGE:
      return (languageName(voice.said) ?? voice.said).replace(/[()]/g, '')
    case VoiceKind.INTERNATIONAL:
      return t('voice_international')
    case VoiceKind.NONE:
      return t('voice_none')
    default:
      return voice.said
  }
}

/** "P3 · 421 pts": where a driver is, in the session and in the championship. */
export function spotLine(board: RaceBoard | null, spot: RaceSpot | null): string | null {
  if (spot === null) return null
  const parts = [
    board !== null && board.running && spot.position !== null ? 'P' + spot.position : null,
    spot.points !== null ? t('points_short', spot.points) : null,
  ].filter((it) => it !== null)
  return parts.length > 0 ? parts.join(' · ') : null
}

/** "Race · Lap 34", "Qualifying · Sun 15:00", "Race · Finished". */
export function sessionLine(e: SportEvent): string {
  const lap = e.f1?.lap ?? null
  const when = e.state === EventState.LIVE ? (lap !== null ? t('race_lap', lap) : t('live_badge')) : e.state === EventState.PRE ? dayTime(e.start) : t('race_done')
  return [e.f1?.name ?? e.leagueName, when].join(' · ')
}

/**
 * The cameras of the race on this channel: the broadcasts to choose from on top (other commentary, other
 * stations), the track map and the times, then the drivers with their photo on a starting grid, in the order
 * they drive in. OK switches at once and the panel stays, to go from car to car; it leaves by itself when
 * nothing more is picked, and OK on the camera that is on closes it. One picture at a time: the camera takes
 * the place of the broadcast ([current]: the family of the channel on now).
 */
export function CamerasPanel(p: {
  set: CameraSet<LiveChannel>
  board: RaceBoard | null
  current: string | null
  onPick: (ch: LiveChannel) => void
  onDone: () => void
  solid?: boolean
}): JSX.Element {
  const { set, board, current } = p
  const on = useFocusRequester()
  const [picked, setPicked] = useState(false)
  /** Counts picks and moves: each one gives the panel its full time again. */
  const [touched, setTouched] = useState(0)
  useLaunched(async (s) => {
    await s.delay(80)
    on.requestFocus()
  }, [])
  useLaunched(async (s) => {
    if (!picked) return
    await s.delay(STAY_MS)
    p.onDone()
  }, [picked, touched])
  // Where everyone stands is settled when the panel opens: a card that moves under the remote is picked by mistake.
  const families = set.drivers.map((it) => it.channel.family).join()
  const settled = useMemo(
    () => ({
      grid: board !== null ? board.grid(set.drivers) : set.drivers.map((it): [CameraOn<LiveChannel>, RaceSpot | null] => [it, null]),
      running: board !== null && board.running,
    }),
    [families, board !== null],
  )
  const { grid, running } = settled
  // Where the remote starts: on the camera that is on, else on the first there is.
  const every = set.feeds.concat(set.all)
  const start = every.find((it) => it.family === current) ?? every[0]
  const at = (ch: LiveChannel): FocusProps => ({
    requester: ch.family === start?.family ? on : undefined,
    onFocusChanged: (st) => {
      if (st.isFocused) setTouched((n) => n + 1)
    },
  })
  const pick = (ch: LiveChannel) => () => {
    if (ch.family === current) {
      p.onDone()
      return
    }
    setPicked(true)
    setTouched((n) => n + 1)
    p.onPick(ch)
  }
  const shown = board?.shown ?? null
  const f1 = shown?.f1 ?? null
  const circuit = f1 !== null ? Circuits.of(f1.circuit, f1.grandPrix) : null
  const many = set.feeds.length > 1
  return (
    <FocusGroup className={floatingPanel + ' ' + css.panel + (p.solid === true ? ' ' + solidPanel : '')} focus={floatingPanelFocus} data-testid="cameras-panel">
      <div className={css.head}>
        <div className={css.headText}>
          <PanelHeader
            title={f1?.grandPrix ?? t('cameras')}
            subtitle={shown !== null ? sessionLine(shown) : set.drivers.length === 0 ? set.broadcast?.name : t('cameras_detail', set.drivers.length)}
            line={false}
          />
        </div>
        {circuit !== null ? <CircuitLine circuit={circuit} width={76} height={44} className={css.circuit} /> : null}
      </div>
      <VerticalScroll className={css.scroll} margin={16}>
        <div className={css.lines}>
          {many ? (
            <div className={css.feedsTitle}>
              <PanelSection text={t('camera_feeds')} />
            </div>
          ) : null}
          {chunked(set.feeds, many ? 2 : 1).map((pair) => (
            <div key={pair[0]!.family} className={css.row}>
              {pair.map((ch) => {
                const voice = Cameras.voice(ch.name)
                return (
                  <CameraTile key={ch.family} on={ch.family === current} onClick={pick(ch)} focus={at(ch)} height={42} tick testId={'feed-' + ch.number}>
                    <span className={css.logo}>{ch.logo && ch.logo.trim() !== '' ? <Image src={ch.logo} scale="fit" className={css.logoImage} /> : <SymIcon sym="LiveTv" size={18} />}</span>
                    <CameraWords
                      title={voice !== null ? voiceTitle(voice) : many ? ch.name : t('camera_broadcast')}
                      detail={voice !== null ? substringBefore(ch.name, ' · ') : many ? null : ch.name}
                      on={ch.family === current}
                    />
                  </CameraTile>
                )
              })}
              {pair.length === 1 && many ? <div className={css.empty} /> : null}
            </div>
          ))}
          {set.extras.length > 0 ? (
            <div className={css.row + (many ? ' ' + css.extras : '')}>
              {set.extras.map((e) => (
                <CameraTile key={e.channel.family} on={e.channel.family === current} onClick={pick(e.channel)} focus={at(e.channel)} tick={set.extras.length < 3} testId={'camera-' + e.camera.kind.name}>
                  <SymIcon sym={cameraIcon(e.camera.kind)} size={16} className={css.icon} />
                  <CameraWords title={cameraTitle(e.camera)} on={e.channel.family === current} />
                </CameraTile>
              ))}
            </div>
          ) : null}
          {grid.length > 0 ? (
            <PanelSection
              text={[t('camera_drivers'), board === null || grid.every((it) => it[1] === null) ? null : running ? t('race_order') : t('championship')].filter((it) => it !== null).join(' · ')}
            />
          ) : null}
          {/* Two by two with the right one half a place back, as they line up for the start. */}
          {grid.length > 0 ? (
            <div className={css.row}>
              {[0, 1].map((side) => (
                <div key={side} className={css.tile + ' ' + css.side + (side === 1 ? ' ' + css.back : '')}>
                  {grid.map(([d, spot], i) =>
                    i % 2 !== side ? null : (
                      <DriverCard
                        key={d.channel.family}
                        camera={d.camera}
                        spot={spot}
                        place={(running ? spot?.position : spot?.rank) ?? null}
                        on={d.channel.family === current}
                        onClick={pick(d.channel)}
                        focus={at(d.channel)}
                      />
                    ),
                  )}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </VerticalScroll>
    </FocusGroup>
  )
}

/** A driver on the grid: the place, the code as on the timing tower, name and points, and the driver in front of the team's colour. */
function DriverCard(p: { camera: RaceCamera; spot: RaceSpot | null; place: number | null; on: boolean; onClick: () => void; focus: FocusProps }): JSX.Element {
  const { camera, spot } = p
  const team = teamColour(camera.team)
  return (
    <Focusable className={css.card + (p.on ? ' ' + css.on : '')} focus={p.focus} onClick={p.onClick} data-testid={'camera-' + camera.code}>
      <span className={css.glow} style={{ background: `linear-gradient(90deg, ${clear(camera.team)}, ${team})` }} />
      <DriverPhoto url={spot?.photo ?? null} className={css.photo} />
      <span className={css.place}>{p.place ?? ''}</span>
      <span className={css.cardText}>
        <span className={css.codeRow}>
          <span className={css.code}>{camera.code}</span>
          {p.on ? <SymIcon sym="Check" size={14} className={css.cardTick} /> : null}
        </span>
        <span className={css.driver}>{camera.driver}</span>
        {spot !== null && spot.points !== null ? <span className={css.points}>{t('points_short', spot.points)}</span> : null}
      </span>
    </Focusable>
  )
}

/** A driver, cut out: head and shoulders, on nothing. Nothing at all when there is no picture. */
export function DriverPhoto(p: { url: string | null; className: string }): JSX.Element | null {
  return p.url !== null ? <Image src={p.url} scale="crop" position="center top" className={p.className} /> : null
}

/** The outline of a circuit, as one thin line. [width] and [height] in dp, [line] too. */
export function CircuitLine(p: { circuit: Circuit; width: number; height: number; line?: number; colour?: string; className?: string }): JSX.Element {
  const line = p.line ?? 1.75
  const { circuit } = p
  const scale = Math.min((p.width - line) / circuit.width, (p.height - line) / circuit.height)
  const left = (p.width - circuit.width * scale) / 2
  const top = (p.height - circuit.height * scale) / 2
  return (
    <svg className={p.className} viewBox={`0 0 ${p.width} ${p.height}`} width={px(p.width)} height={px(p.height)} aria-hidden="true" focusable="false" style={{ display: 'block', flexShrink: 0 }} data-testid="circuit">
      <polygon
        points={circuit.points.map(([x, y]) => `${(left + x * scale).toFixed(2)},${(top + y * scale).toFixed(2)}`).join(' ')}
        fill="none"
        stroke={p.colour ?? 'var(--ink-soft)'}
        strokeWidth={line}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** A team's colour for CSS; without a team the grey of what matters less. */
export function teamColour(team: RaceTeam | null): string {
  return team === null ? MUTED : '#' + ('00000' + (team.colour % 0x1000000).toString(16)).slice(-6)
}

/** The same colour, seen through completely: to fade from. */
function clear(team: RaceTeam | null): string {
  return faded(teamColour(team), 0)
}

/** [colour] (#rrggbb) at [alpha]: Kotlin's `Color.copy(alpha = …)`. */
export function faded(colour: string, alpha: number): string {
  const n = parseInt(colour.slice(1), 16)
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** A driver in a line of text: the face, small and round, on the colour of the team. */
export function DriverDot(p: { name: string; team: string; className: string }): JSX.Element {
  return (
    <span className={css.dot + ' ' + p.className}>
      <span className={css.dotTeam} style={{ background: p.team }} />
      <DriverPhoto url={RaceBoard.photo(p.name)} className={css.dotPhoto} />
    </span>
  )
}

function CameraWords(p: { title: string; detail?: string | null; on: boolean }): JSX.Element {
  return (
    <span className={css.words}>
      <span className={css.name + (p.on ? ' ' + css.nameOn : '')}>{p.title}</span>
      {p.detail && p.detail.trim() !== '' ? <span className={css.detail}>{p.detail}</span> : null}
    </span>
  )
}

/** One camera: a [ChoiceRow] small enough for two on a line; the one that is on has the tick. */
function CameraTile(p: { on: boolean; onClick: () => void; focus: FocusProps; height?: number; tick: boolean; testId: string; children: ReactNode }): JSX.Element {
  return (
    <Focusable className={css.tile + ' ' + css.camera + (p.on ? ' ' + css.on : '')} style={{ height: (p.height ?? 37) * DP + 'px' }} focus={p.focus} onClick={p.onClick} data-testid={p.testId}>
      {p.children}
      {p.on && p.tick ? <SymIcon sym="Check" size={16} className={css.tick} /> : null}
    </Focusable>
  )
}
