/**
 * ui/Cameras.kt: the cameras of the race on this channel, to go from car to car.
 */
import { useState, type ReactNode } from 'react'
import { CameraKind, type CameraSet, type RaceCamera } from '../core/Cameras'
import type { LiveChannel } from '../data/LiveChannels'
import type { FocusProps } from '../kit/focus/engine'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { useLaunched } from '../kit/hooks'
import { Image } from '../kit/Image'
import { VerticalScroll } from '../kit/scroll'
import { DP } from '../kit/stage'
import { PanelHeader, PanelSection, floatingPanel, floatingPanelFocus } from './components/Basics'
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

/** How long the panel stays after a camera was picked and no key follows: long enough to pick another one. */
const STAY_MS = 5_000

/**
 * The cameras of the race on this channel: the main broadcast on top, the track map and the times, then the
 * drivers, a team on a line. OK switches at once and the panel stays, to go from car to car; it leaves by
 * itself when nothing more is picked, and OK on the camera that is on closes it. One picture at a time: the
 * camera takes the place of the broadcast ([current]: the family of the channel on now).
 */
export function CamerasPanel(p: {
  set: CameraSet<LiveChannel>
  current: string | null
  onPick: (ch: LiveChannel) => void
  onDone: () => void
}): JSX.Element {
  const { set, current } = p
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
  // Where the remote starts: on the camera that is on, else on the first there is.
  const all = set.all
  const start = all.find((it) => it.family === current) ?? all[0]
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
  const main = set.broadcast
  const rows: ReactNode[] = []
  set.teams.forEach((team) => {
    for (let i = 0; i < team.length; i += 2) {
      const pair = team.slice(i, i + 2)
      rows.push(
        <div key={pair[0].channel.family} className={css.row}>
          {pair.map((d) => (
            <CameraTile key={d.channel.family} on={d.channel.family === current} onClick={pick(d.channel)} focus={at(d.channel)} tick testId={'camera-' + d.camera.code}>
              <TeamBar camera={d.camera} height={24} width={3} />
              {/* The code as on the timing tower: it is what you look for. */}
              <span className={css.code}>{d.camera.code}</span>
              <CameraWords title={d.camera.driver} detail={d.camera.team?.title} on={d.channel.family === current} />
            </CameraTile>
          ))}
          {/* A driver without a team mate in the list keeps to the left column. */}
          {pair.length === 1 ? <div className={css.tile} /> : null}
        </div>,
      )
    }
  })
  return (
    <FocusGroup className={floatingPanel + ' ' + css.panel} focus={floatingPanelFocus} data-testid="cameras-panel">
      <PanelHeader title={t('cameras')} subtitle={set.drivers.length === 0 ? main?.name : t('cameras_detail', set.drivers.length)} line={false} />
      <VerticalScroll className={css.scroll} margin={16}>
        <div className={css.lines}>
          {main !== null ? (
            <div className={css.row}>
              <CameraTile on={main.family === current} onClick={pick(main)} focus={at(main)} height={44} tick testId="camera-main">
                <span className={css.logo}>{main.logo && main.logo.trim() !== '' ? <Image src={main.logo} scale="fit" className={css.logoImage} /> : <SymIcon sym="LiveTv" size={20} />}</span>
                <CameraWords title={t('camera_broadcast')} detail={main.name} on={main.family === current} />
              </CameraTile>
            </div>
          ) : null}
          {set.extras.length > 0 ? (
            <div className={css.row}>
              {set.extras.map((e) => (
                <CameraTile key={e.channel.family} on={e.channel.family === current} onClick={pick(e.channel)} focus={at(e.channel)} tick={set.extras.length < 3} testId={'camera-' + e.camera.kind.name}>
                  <SymIcon sym={cameraIcon(e.camera.kind)} size={16} className={css.icon} />
                  <CameraWords title={cameraTitle(e.camera)} on={e.channel.family === current} />
                </CameraTile>
              ))}
            </div>
          ) : null}
          {set.drivers.length > 0 ? <PanelSection text={t('camera_drivers')} /> : null}
          {rows}
        </div>
      </VerticalScroll>
    </FocusGroup>
  )
}

/** The team's colour, as a thin upright line. */
export function TeamBar(p: { camera: RaceCamera; height: number; width: number }): JSX.Element {
  const colour = p.camera.team?.colour
  return (
    <span
      className={css.bar}
      style={{ width: p.width * DP + 'px', height: p.height * DP + 'px', background: colour === undefined ? undefined : '#' + ('00000' + (colour % 0x1000000).toString(16)).slice(-6) }}
    />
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
