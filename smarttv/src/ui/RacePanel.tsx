/**
 * ui/RacePanel.kt: the race on the channel you are watching, as a panel: the circuit, the podium, the result,
 * the weekend and both championships.
 */
import { useState, type ReactNode } from 'react'
import { RaceTeam, type CameraOn } from '../core/Cameras'
import type { LiveChannel } from '../data/LiveChannels'
import { Circuits } from '../data/sport/Circuits'
import type { RaceFinish } from '../data/sport/F1Api'
import { Follows } from '../data/sport/Follows'
import { EventState, type SportEvent, type Standing } from '../data/sport/Model'
import { RaceBoard } from '../data/sport/RaceBoard'
import { coerceIn, sortedBy } from '../kit/collections'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useLaunched } from '../kit/hooks'
import { Key, type KeyEvent } from '../kit/keys'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { Lines } from '../kit/Lines'
import { DP, px } from '../kit/stage'
import { substringAfterLast } from '../kit/strings'
import { LiveBadge } from '../player/LiveActivity'
import { dayTime } from '../player/TimelineClock'
import { CircuitLine, DriverDot, DriverPhoto, faded, sessionLine, teamColour } from './Cameras'
import { floatingPanel, floatingPanelFocus, PanelSection, solidPanel } from './components/Basics'
import { useContainer } from './Components'
import { SymIcon } from './Sym'
import { plural, t } from './Texts'
import css from './RacePanel.module.css'

const surname = (name: string): string => substringAfterLast(name, ' ')

/**
 * The race on the channel you are watching: the circuit, the podium and the order behind it, the sessions of the
 * weekend and both championships. Kept up to date while it is open. [drivers]: their cameras, which say who
 * drives for which team; without them it is the season's list that does.
 */
export function RacePanel(p: { first: RaceBoard; drivers: ReadonlyArray<CameraOn<LiveChannel>>; solid?: boolean }): JSX.Element {
  const c = useContainer()
  const [board, setBoard] = useState(p.first)
  useLaunched(async (s) => {
    for (;;) {
      await s.delay(30_000)
      const fresh = await s.guard(c.sport.race())
      if (fresh.weekend.length > 0) setBoard(fresh)
    }
  }, [])
  const focus = useFocusRequester()
  useLaunched(async (s) => {
    await s.delay(80)
    focus.requestFocus()
  }, [])
  const list = useConst(() => new LazyListState())
  const teams = new Map<string, RaceTeam | null>()
  p.drivers.forEach((d) => {
    const spot = board.spot(d.camera.driver)
    if (spot !== null) teams.set(spot.name, d.camera.team)
  })
  const colour = (name: string): string => teamColour(teams.get(board.spot(name)?.name ?? '') ?? board.team(name))
  // Once a race is over: every gap to the winner, or to the car ahead.
  const [interval, setInterval] = useState(false)
  const timed = raceTimed(board)
  // Nothing to select here: Up and Down scroll, so all of it can be read, and OK switches the gaps.
  const onPreviewKey = (k: KeyEvent): boolean => {
    if (timed && k.key === Key.DPAD_CENTER) {
      if (k.action === 'down' && k.repeatCount === 0) setInterval(!interval)
      return true
    }
    const dir = k.key === Key.DPAD_DOWN ? 1 : k.key === Key.DPAD_UP ? -1 : 0
    if (dir === 0) return false
    if (k.action === 'down') list.animateScrollToItem(0, (list.scroll + dir * 320) / DP)
    return true
  }
  const items: RaceLine[] = []
  const add: AddLine = (key, size, node) => items.push({ key, size, node })
  raceLines(add, board, colour, interval, setInterval)
  const drivers = board.standings?.drivers ?? []
  if (drivers.length > 0) {
    add('driversTitle', 32, <PanelSection text={t('championship_drivers')} />)
    driverLines(add, board, drivers.slice(0, 10), colour)
  }
  const constructors = board.standings?.constructors ?? []
  if (constructors.length > 0) {
    add('teamsTitle', 32, <PanelSection text={t('championship_teams')} />)
    teamLines(add, constructors)
  }
  sourceLine(add, board)
  return (
    <FocusGroup className={floatingPanel + ' ' + css.panel + (p.solid === true ? ' ' + solidPanel : '')} focus={{ ...floatingPanelFocus, onPreviewKey }} data-testid="race-panel">
      <Focusable className={css.frame} focus={{ requester: focus }} />
      <LazyColumn
        state={list}
        count={items.length}
        itemKey={(i) => items[i]!.key}
        keyless
        itemSize={(i) => items[i]!.size}
        spacing={5}
        contentPadding={{ start: 24, end: 24, top: 22, bottom: 22 }}
        className={css.lines}
      >
        {(i) => items[i]!.node}
      </LazyColumn>
    </FocusGroup>
  )
}

export interface RaceLine {
  key: string
  size: number
  node: ReactNode
}

type AddLine = (key: string, size: number, node: ReactNode) => void

/** Whether the gaps of a race are known: from the winner, and from the car ahead. */
export function raceTimed(board: RaceBoard): boolean {
  const second = board.shown?.f1?.order[1]
  return second !== undefined && board.interval(second.name) !== null
}

/** The session: the podium, what stood out, the order behind it and the weekend around it. */
export function raceLines(add: AddLine, board: RaceBoard, colour: (name: string) => string, interval: boolean, onInterval: (interval: boolean) => void): void {
  const e = board.shown
  const order = e?.f1?.order ?? []
  const timed = raceTimed(board)
  // The results give the surname alone; the photo is found by the full name.
  const full = (name: string): string => board.spot(name)?.name ?? name
  const said = (name: string): string | null => (interval ? board.interval(name) : null) ?? behind(board.finish(name))
  if (e !== null) add('head', 84, <RaceHeader e={e} />)
  // Second, first, third: as they stand on the steps.
  if (order.length >= 3) {
    add(
      'podium',
      206,
      <div className={css.podium} data-testid="race-podium">
        {[1, 0, 2].map((i) => (
          <PodiumStep key={i} place={i + 1} name={order[i]!.name} team={colour(order[i]!.name)} said={said(order[i]!.name)} height={i === 0 ? 58 : i === 1 ? 44 : 34} />
        ))}
      </div>,
    )
  }
  const fastest = board.fastest
  const climber = board.climber
  if (fastest !== null || climber !== null) {
    add(
      'highlights',
      66,
      <div className={css.highlights}>
        {fastest !== null ? <Highlight what={t('race_fastest')} who={full(fastest.name)} said={fastest.lap ?? ''} team={colour(fastest.name)} /> : null}
        {climber !== null ? <Highlight what={t('race_climber')} who={full(climber[0].name)} said={'+' + climber[1]} team={colour(climber[0].name)} /> : null}
      </div>,
    )
  }
  const rest = order.slice(order.length >= 3 ? 3 : 0)
  if (rest.length > 0) {
    add(
      'orderTitle',
      32,
      <div className={css.orderTitle}>
        <PanelSection text={t(e !== null && e.state === EventState.LIVE ? 'race_order' : 'race_result')} />
        {timed ? <GapSwitch interval={interval} onPick={onInterval} /> : null}
      </div>,
    )
    // Down the left column, then down the right one.
    const half = Math.floor((rest.length + 1) / 2)
    for (let row = 0; row < half; row++) {
      add(
        'o' + row,
        24,
        <div className={css.pair}>
          {[rest[row], rest[row + half]].map((d, side) => (
            <div key={side} className={css.half}>
              {d !== undefined ? <TableLine place={d.position} team={colour(d.name)} name={surname(d.name)} said={said(d.name)} driver={d.name} /> : null}
            </div>
          ))}
        </div>,
      )
    }
  }
  if (board.weekend.length > 1) {
    add('weekendTitle', 32, <PanelSection text={t('race_weekend')} />)
    sortedBy(board.weekend, (it) => it.start).forEach((s) => {
      const winner = s.state === EventState.DONE ? (s.f1?.order[0] ?? null) : null
      add(
        'w' + s.id,
        24,
        <div className={css.sessionRow}>
          <span className={'text-bodyMedium ' + css.sessionName} style={{ color: s.id === e?.id ? 'var(--ink-text)' : 'var(--ink-soft)' }}>{s.f1?.name ?? s.title}</span>
          <span className={'text-bodyMedium ' + css.nowrap} style={{ color: winner !== null ? 'var(--ink-text)' : 'var(--ink-muted)' }}>
            {winner !== null ? winner.shortName : s.state === EventState.LIVE ? t('live_badge') : dayTime(s.start)}
          </span>
        </div>,
      )
    })
  }
}

/** The championship of the [drivers]. */
export function driverLines(add: AddLine, board: RaceBoard, drivers: ReadonlyArray<Standing>, colour: (name: string) => string): void {
  drivers.forEach((d) => {
    const wins = board.wins(d.name)
    add('d' + d.rank + d.name, 24, <TableLine place={d.rank} team={colour(d.name)} name={d.name} points={d.points} top={drivers[0]!.points} said={wins > 0 ? plural('n_wins', wins) : null} driver={d.name} />)
  })
}

/** The championship of the [teams]. */
export function teamLines(add: AddLine, teams: ReadonlyArray<Standing>): void {
  teams.forEach((it) => add('t' + it.rank + it.name, 24, <TableLine place={it.rank} team={teamColour(RaceTeam.of(it.name))} name={it.name} points={it.points} top={teams[0]!.points} />))
}

export function sourceLine(add: AddLine, board: RaceBoard): void {
  add('source', 30, <div className={'text-labelMedium ' + css.source}>{t('stats_source') + (board.fastest !== null ? ' · f1api.dev' : '')}</div>)
}

/** The session and the Grand Prix, with the circuit drawn beside it. */
export function RaceHeader({ e }: { e: SportEvent }): JSX.Element {
  const f1 = e.f1
  const circuit = f1 !== null ? Circuits.of(f1.circuit, f1.grandPrix) : null
  return (
    <div className={css.head}>
      <div className={css.headText}>
        <div className={css.session}>
          {e.state === EventState.LIVE ? <LiveBadge className={css.badge} /> : null}
          <span className={'text-labelLarge ' + css.sessionText} data-testid="race-session">{sessionLine(e).toUpperCase()}</span>
        </div>
        <Lines max={2} className={'text-headlineMedium ' + css.title}>{f1?.grandPrix ?? e.title}</Lines>
        {f1 !== null && f1.circuit !== null ? <div className={'text-bodyMedium ' + css.circuitName}>{f1.circuit}</div> : null}
      </div>
      {circuit !== null ? <CircuitLine circuit={circuit} width={130} height={84} line={2.5} className={css.circuit} /> : null}
    </div>
  )
}

/** How far behind the winner someone finished ("+1.672", "+1 lap", "DNF"), and the winner's own time; null when that isn't known. */
export function behind(f: RaceFinish | null): string | null {
  if (f === null) return null
  if (f.out) return 'DNF'
  return f.lapsDown > 0 ? plural('n_laps_down', f.lapsDown) : f.time
}

/** What the times say: how far from the leader, or from the car ahead ([interval]). OK changes it, wherever the panel is. */
function GapSwitch(p: { interval: boolean; onPick: (interval: boolean) => void }): JSX.Element {
  return (
    <div className={css.gaps} data-testid="race-gaps">
      <span className={'text-labelMedium ' + css.gapKey}>OK</span>
      <div className={css.gapPill}>
        {[false, true].map((it) => (
          <span key={String(it)} className={'text-labelMedium ' + css.gap + (it === p.interval ? ' ' + css.gapOn : '')} data-on={it === p.interval ? 'true' : undefined} onClick={() => p.onPick(it)}>
            {t(it ? 'race_interval' : 'race_to_leader')}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Something that stood out in the race: [what], and who did it. */
function Highlight(p: { what: string; who: string; said: string; team: string }): JSX.Element {
  return (
    <div className={css.highlight}>
      <div className={'text-labelMedium ' + css.what}>{p.what}</div>
      <div className={css.whoRow}>
        <DriverDot name={p.who} team={p.team} className={css.whoDot} />
        <span className={'text-titleSmall ' + css.who}>{surname(p.who)}</span>
        <span className={'text-bodyMedium ' + css.nowrap} style={{ color: 'var(--ink-soft)' }}>{p.said}</span>
      </div>
    </div>
  )
}

/** One of the first three: the driver standing on the step, in the colour of the team, with their time or gap ([said]). */
function PodiumStep(p: { place: number; name: string; team: string; said: string | null; height: number }): JSX.Element {
  return (
    <div className={css.step}>
      <div className={css.standing}>
        <DriverPhoto url={RaceBoard.photo(p.name, 3)} className={css.photo} />
      </div>
      <div className={css.block} style={{ height: px(p.height), background: `linear-gradient(180deg, ${faded(p.team, 0.5)}, ${faded(p.team, 0.08)})` }}>
        <span className={css.place + (p.place === 1 ? ' ' + css.first : '')}>{p.place}</span>
      </div>
      <div className={'text-titleSmall ' + css.stepName}>{surname(p.name)}</div>
      {p.said !== null ? <div className={'text-bodySmall ' + css.said}>{p.said}</div> : null}
    </div>
  )
}

/** A line of a table: the place, the [driver]'s face, the name, what is [said] of them, and the points with a bar against the leader's ([top]). */
function TableLine(p: { place: number; team: string; name: string; points?: number; top?: number; said?: string | null; driver?: string }): JSX.Element {
  const points = p.points
  const top = p.top ?? 0
  const follows = useFlow(useContainer().follows.mine)
  const driver = p.driver
  const starred = driver !== undefined && follows.some((it) => it.key === Follows.driverKey(driver))
  return (
    <div className={css.line + (points !== undefined ? ' ' + css.scored : '')}>
      <span className={'text-bodyMedium ' + css.rank}>{p.place}</span>
      {p.driver !== undefined ? <DriverDot name={p.driver} team={p.team} className={css.lineDot} /> : <span className={css.noDot} />}
      <span className={css.nameRow}>
        <span className={'text-bodyMedium ' + css.name}>{p.name}</span>
        {starred ? <SymIcon sym="Star" filled size={13} className={css.star} /> : null}
      </span>
      {p.said ? <span className={'text-bodySmall ' + css.said + ' ' + css.lineSaid}>{p.said}</span> : null}
      {points !== undefined ? (
        <>
          <span className={css.track}>
            <span className={css.fill} style={{ width: (top > 0 ? coerceIn(points / top, 0, 1) : 0) * 100 + '%', background: p.team }} />
          </span>
          <span className={'text-bodyMedium ' + css.points}>{points}</span>
        </>
      ) : null}
    </div>
  )
}
