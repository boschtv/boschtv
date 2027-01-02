/** ui/WeekendPanel.kt: a Grand Prix weekend behind its one tile. */
import { useState, type ReactNode } from 'react'
import type { CameraSet } from '../core/Cameras'
import type { LiveChannel } from '../data/LiveChannels'
import { EventState } from '../data/sport/Model'
import type { LiveSport } from '../data/sport/LiveSport'
import type { RaceBoard } from '../data/sport/RaceBoard'
import { sortedBy } from '../kit/collections'
import { useLaunched, useProduce } from '../kit/hooks'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { LazyColumn } from '../kit/lazy/LazyList'
import { orNull } from '../kit/scope'
import { dayTime, hm } from '../player/TimelineClock'
import { CamerasPanel } from './Cameras'
import { ChoiceRow, floatingPanel, floatingPanelFocus, PanelSection, solidPanel } from './components/Basics'
import { useContainer } from './Components'
import { languageName } from './LiveHome'
import { PanelOver } from './Notifications'
import { RaceHeader, RacePanel } from './RacePanel'
import { t } from './Texts'
import css from './WeekendPanel.module.css'

type WeekendPage = 'WEEKEND' | 'CAMERAS' | 'STANDINGS'

/**
 * A Grand Prix weekend, behind its one tile: the channels of the session that is on or next, the cameras once it
 * is on, the sessions before it to watch again, and what is still to come. The results have a line of their own:
 * who still wants to watch qualifying back does not see here who was fastest.
 */
export function WeekendPanel(p: {
  m: LiveSport.Match
  onDone: () => void
  onWatch: (version: LiveSport.Version) => void
  onCamera: (channel: LiveChannel) => void
  onReplay: (version: LiveSport.Version) => void
}): JSX.Element {
  const c = useContainer()
  const { m } = p
  const [page, setPage] = useState<WeekendPage>('WEEKEND')
  const board = useProduce<RaceBoard | null>(null, () => c.sport.race(), [])
  // Only while it is on: before the start the cameras show nothing, or the last race.
  const cameras = useProduce<CameraSet<LiveChannel> | null>(
    null,
    async () => {
      if (!m.onAir()) return null
      const set = await orNull(() => c.live.cameras(m.best.channel, true, null, m.versions.map((it) => it.channel)))
      return set !== null && (set.drivers.length > 0 || set.extras.length > 0) ? set : null
    },
    [],
  )
  return (
    <PanelOver onDone={() => (page === 'WEEKEND' ? p.onDone() : setPage('WEEKEND'))}>
      {page === 'CAMERAS' && cameras !== null ? (
        <CamerasPanel set={cameras} board={board} current={null} onPick={p.onCamera} onDone={p.onDone} solid />
      ) : page === 'STANDINGS' && board !== null ? (
        <RacePanel first={board} drivers={cameras?.drivers ?? []} solid />
      ) : (
        <Weekend m={m} board={board} cameras={cameras} onPage={setPage} onWatch={p.onWatch} onReplay={p.onReplay} />
      )}
    </PanelOver>
  )
}

function Weekend(p: {
  m: LiveSport.Match
  board: RaceBoard | null
  cameras: CameraSet<LiveChannel> | null
  onPage: (page: WeekendPage) => void
  onWatch: (version: LiveSport.Version) => void
  onReplay: (version: LiveSport.Version) => void
}): JSX.Element {
  const { m, board, cameras } = p
  const first = useFocusRequester()
  useLaunched(async (s) => {
    await s.delay(80)
    first.requestFocus()
  }, [])
  const e = m.event
  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add = (key: string, size: number, node: ReactNode) => items.push({ key, size, node })
  add(
    'head',
    100,
    <div className={css.head}>
      <RaceHeader e={e} />
    </div>,
  )
  // A session that is over is watched from its start, on the channel that still has it.
  const versions = m.over ? (m.again !== null ? [m.again] : []) : m.versions
  versions.forEach((v, i) => {
    add(
      'v/' + v.channel.family,
      56,
      <ChoiceRow
        text={m.over ? t('watch_from_start') : v.name}
        selected={false}
        onClick={() => (m.over ? p.onReplay(v) : p.onWatch(v))}
        focus={i === 0 ? { requester: first } : undefined}
        icon={m.over ? 'Replay' : 'PlayArrow'}
        opens
        detail={[m.over ? v.name : null, languageName(v.language)?.replace(/^[()]+|[()]+$/g, '') ?? null, `${hm(v.start)} – ${hm(v.stop)}`]
          .filter((x) => x !== null)
          .join(' · ')}
      />,
    )
  })
  if (cameras !== null) {
    add(
      'cameras',
      56,
      <ChoiceRow
        text={t('cameras')}
        selected={false}
        onClick={() => p.onPage('CAMERAS')}
        icon="Videocam"
        opens
        detail={cameras.drivers.length > 0 ? t('cameras_detail', cameras.drivers.length) : undefined}
      />,
    )
  }
  if (board !== null && (board.weekend.length > 0 || board.standings !== null)) {
    add(
      'standings',
      56,
      <ChoiceRow
        text={t('race_standings')}
        selected={false}
        onClick={() => p.onPage('STANDINGS')}
        focus={versions.length === 0 ? { requester: first } : undefined}
        icon="Leaderboard"
        opens
        detail={t('weekend_standings')}
      />,
    )
  }
  if (m.earlier.length > 0) {
    add('againTitle', 20, <PanelSection text={t('watch_again')} />)
    for (const s of m.earlier) {
      const v = s.again
      if (v === null) continue
      add(
        'e/' + s.event.id,
        56,
        <ChoiceRow text={s.event.f1?.name ?? s.event.title} selected={false} onClick={() => p.onReplay(v)} icon="Replay" opens detail={`${dayTime(s.event.start)} · ${v.name}`} />,
      )
    }
  }
  const ahead = sortedBy(
    (board?.weekend ?? []).filter((it) => it.state === EventState.PRE && it.start > e.start),
    (it) => it.start,
  )
  if (ahead.length > 0) {
    add('aheadTitle', 20, <PanelSection text={t('tournament_ahead')} />)
    ahead.forEach((s) =>
      add(
        'a/' + s.id,
        24,
        <div className={css.line}>
          <span className={'text-bodyMedium ' + css.what}>{s.f1?.name ?? s.title}</span>
          <span className={'text-bodyMedium ' + css.when}>{dayTime(s.start)}</span>
        </div>,
      ),
    )
  }
  return (
    <FocusGroup className={floatingPanel + ' ' + solidPanel + ' ' + css.panel} focus={floatingPanelFocus} data-testid="weekend-panel">
      <LazyColumn
        count={items.length}
        itemKey={(i) => items[i].key}
        itemSize={(i) => items[i].size}
        spacing={5}
        contentPadding={{ start: 24, end: 24, top: 22, bottom: 22 }}
        className={css.list}
      >
        {(i) => items[i].node}
      </LazyColumn>
    </FocusGroup>
  )
}
